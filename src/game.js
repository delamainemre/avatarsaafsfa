import * as THREE from 'three';
import { Config, ELEMENTS } from './config.js';
import { Input } from './core/input.js';
import { createRenderer } from './engine/renderer.js';
import { makeMaterials } from './engine/materials.js';
import { ThirdPersonCamera } from './engine/camera.js';
import { World } from './world/world.js';
import { FX } from './fx/fx.js';
import { PhysicsWorld } from './physics/bodies.js';
import { Interactions } from './combat/interactions.js';
import { rayVsWall, rayVsCylinder } from './physics/collide.js';
import { Player } from './entities/player.js';
import { Dummy } from './entities/dummy.js';
import { AirKit } from './abilities/air.js';
import { EarthKit } from './abilities/earth.js';
import { FireKit } from './abilities/fire.js';
import { WaterKit } from './abilities/water.js';
import { HUD } from './ui/hud.js';
import { SFX } from './audio/sfx.js';
import { AvatarState } from './abilities/avatar.js';
import { Waves } from './combat/waves.js';

const DUMMIES = [
  [-4, -12, 'straw'], [0, -15, 'straw'], [4, -12, 'straw'], [-8, -21, 'straw'], [8, -21, 'straw'],
  [0, -25, 'stone'], [-12, -7, 'stone'],
  [14, -22, 'straw'], [16, -18, 'straw'], [10, -26, 'stone'],   // göl kenarı (su + buz denemeleri)
];

// Oyun: tüm sistemleri kurar ve her kare sırayla günceller.
export class Game {
  constructor(appEl, hudEl) {
    const R = createRenderer(appEl);
    Object.assign(this, R);
    this.mats = makeMaterials(this.renderer);
    this.sfx = new SFX(this);
    this.input = new Input(this.renderer.domElement);
    this.world = new World(this);
    this.fx = new FX(this);
    this.physics = new PhysicsWorld(this);
    this.interactions = new Interactions(this);
    this.cam = new ThirdPersonCamera(this.camera, this.world);
    this.player = new Player(this);
    this.dummies = DUMMIES.map(([x, z, t]) => new Dummy(this, x, z, t));
    this.kits = { air: new AirKit(this), earth: new EarthKit(this), fire: new FireKit(this), water: new WaterKit(this) };
    this.element = 'earth';
    this.mode = 'avatar';   // 'single' (tek element) | 'avatar' (dört element); başlangıç ekranında seçilir
    this.avatar = new AvatarState(this);
    this.waves = new Waves(this);
    this.hud = new HUD(hudEl, this);
    this.aim = { point: new THREE.Vector3(), type: 'none', target: null, dist: 0 };
    this.time = 0; this.hitstopT = 0; this.debug = false; this.fps = 60;
    this._fpsT = 0; this._fpsN = 0;

    this.kit.onEquip();
    this.player.model.setAccent(ELEMENTS.defs[this.element].accent);
    this.hud.setElement(this.element);
    this.hud.setMode(this.mode);
    this.input.onLockChange = (locked) => {
      this.hud.showOverlay(!locked);
      if (locked) this.sfx.unlock();
      if (locked && this.input.free) this.toast('Bu pencere fare kilidine izin vermiyor: dönmek için imleci ekranın kenarına götür', '#ffe9a8', 4);
    };
  }

  get kit() { return this.kits[this.element]; }
  toast(t, c, d) { this.hud.toast(t, c, d); }
  hitstop(t) { if (Config.feedback.hitstop) this.hitstopT = Math.max(this.hitstopT, t); }
  aimDir(from, out = new THREE.Vector3()) { return out.subVectors(this.aim.point, from).normalize(); }

  // Yerçekimini telafi eden fırlatma hızı: cisim yay çizer ama nişangâha düşer
  ballisticVel(from, speed, gravityScale, out = new THREE.Vector3()) {
    out.subVectors(this.aim.point, from);
    const t = out.length() / speed;
    out.normalize().multiplyScalar(speed);
    out.y += 0.5 * Config.physics.gravity * gravityScale * t;
    return out;
  }

  // Mod seçimi: tek element ya da Avatar (dört element)
  setMode(mode, element = this.element) {
    if (mode === 'single' && this.avatar.active) this.avatar.end();
    this.mode = mode;
    this.setElement(element, true);
    this.hud.setMode(mode);
  }

  setElement(id, force = false) {
    if (id === this.element && !force) return;
    if (this.mode === 'single' && !force) { this.toast('Tek element modundasın: tüm elementler için Avatar modunu seç (Esc)', '#ffe9a8', 1.4); return; }
    this.kit.onUnequip();
    this.element = id;
    this.kit.onEquip();
    const d = ELEMENTS.defs[id];
    this.player.model.setAccent(d.accent);
    this.hud.setElement(id);
    this.toast(d.name, d.color, 1);
    const c = this.player.pos.clone(); c.y += 1;
    this.fx.burst(this.fx.glow, c, 24, { spread: 3, color: d.color, colorEnd: d.accent, size: 0.15, sizeEnd: 0.02, lifeMin: 0.3, lifeMax: 0.6, drag: 3 });
  }

  // Ekran merkezinden ışın: arazi, duvar ve kuklalar arasından en yakını
  updateAim() {
    const o = this.camera.position, dir = this.cam.look;
    const minT = this.cam.dist + 0.6;
    let best = 90, type = 'none', target = null;
    const tt = this.world.terrain.raycast(o, dir, 90);
    if (tt > minT && tt < best) { best = tt; type = 'terrain'; }
    for (const w of this.world.walls) {
      if (!w.solid) continue;
      const t = rayVsWall(o, dir, w);
      if (t > minT && t < best) { best = t; type = 'wall'; target = w; }
    }
    for (const d of this.dummies) {
      if (d.dead) continue;
      const t = rayVsCylinder(o, dir, d.pos.x, d.pos.z, d.radius + 0.15, d.pos.y, d.pos.y + 1.95);
      if (t > minT && t < best) { best = t; type = 'dummy'; target = d; }
    }
    this.aim.point.copy(o).addScaledVector(dir, best);
    this.aim.type = type; this.aim.target = target; this.aim.dist = best;
  }

  reset() {
    this.waves.reset();
    this.dummies.forEach((d) => d.reset());
    this.physics.clear();
    this.world.clearStructures();
    this.kits.earth.held = null;
    for (const id in this.kits) this.kits[id].onReset?.();
    this.toast('Arena sıfırlandı (çukurlar kalır)', '#fff', 1.4);
  }

  update(dt) {
    const inp = this.input;
    ELEMENTS.order.forEach((id, i) => { if (inp.wasPressed('Digit' + (i + 1))) this.setElement(id); });
    const wheel = inp.consumeWheel();
    if (wheel) {
      const o = ELEMENTS.order, i = (o.indexOf(this.element) + Math.sign(wheel) + o.length) % o.length;
      this.setElement(o[i]);
    }
    if (inp.wasPressed('KeyG')) this.debug = !this.debug;
    if (inp.wasPressed('KeyH')) this.hud.showHelp = !this.hud.showHelp;
    if (inp.wasPressed('KeyR')) this.reset();
    if (inp.wasPressed('KeyK')) this.waves.setEnabled(!this.waves.enabled);
    if (inp.wasPressed('KeyP')) { Config.feedback.shake = !Config.feedback.shake; this.toast(`Sarsıntı ${Config.feedback.shake ? 'açık' : 'kapalı'}`, '#fff', 1); }

    const slowed = this.hitstopT > 0;
    this.hitstopT -= dt;
    const sdt = slowed ? dt * Config.feedback.hitstopScale : dt;
    this.time += sdt;

    if (inp.locked) this.cam.rotate(inp);
    this.player.update(sdt, inp);
    this.cam.update(dt, this.player);
    this.updateAim();
    for (const id in this.kits) this.kits[id].tickCooldowns(sdt * this.avatar.cdMult);
    this.avatar.update(sdt, inp);
    for (const id in this.kits) this.kits[id].tick(sdt);
    if (!this.player.dead) this.kit.update(sdt, inp);
    this.physics.update(sdt);
    for (const d of this.dummies) d.update(sdt);
    this.waves.update(sdt);
    this.world.update(sdt);
    this.fx.update(sdt);
    this.updateSun(this.player.pos);
    this.fx.setViewport(this.renderer.domElement.height, this.camera.fov);
    this.hud.update(dt);
    inp.endFrame();
  }

  render() { this.renderer.render(this.scene, this.camera); }

  start() {
    let last = performance.now();
    const frame = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this._fpsT += dt; this._fpsN++;
      if (this._fpsT > 0.5) { this.fps = this._fpsN / this._fpsT; this._fpsT = 0; this._fpsN = 0; }
      this.update(dt);
      this.render();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
}
