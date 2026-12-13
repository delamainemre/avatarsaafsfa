import * as THREE from 'three';
import { Kit } from './kit.js';
import { Cooldown, rand, pick, smoothstep, easeOutCubic } from '../core/utils.js';
import { Combat } from '../combat/combat.js';
import { Body } from '../physics/bodies.js';
import { makeRockGeometry } from '../world/environment.js';
import { EarthWall, EarthPillar, Fissure } from '../world/structures.js';
import { AimPreview } from '../fx/aimPreview.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _h = new THREE.Vector3();
const UPV = new THREE.Vector3(0, 1, 0);

// Kaya geometrisine toprak renkleri (üstte çimenli kabuk, altta ıslak toprak)
function earthChunkGeometry(seed) {
  const g = makeRockGeometry(seed, 3, 0.85);
  const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  const grass = new THREE.Color('#556b2f'), dirt = new THREE.Color('#5e4430'), rock = new THREE.Color('#857d72');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    c.copy(dirt).lerp(rock, smoothstep(-0.2, 0.4, Math.sin(i * 12.9898) * 0.5 + 0.2));
    c.lerp(grass, smoothstep(0.45, 0.7, y));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// TOPRAK — ağır, köklü, yıkıcı. Araziyi gerçekten değiştirir.
// Kural: toprak bükücü yere basarak güç alır. Havadayken yerden toprak koparamaz, duvar ya da diken çıkaramaz.
//  Sol Tık (basılı)  Toprağı Kopar: nişan alınan yerden kaya kopar (çukur kalır).
//                    Basılı tutmaya devam et: kaya etraftan toprak çekip BÜYÜR (3 kademe). Bırak: fırlat.
//                    Yerdeki gevşek kayaya nişan alırsan onu kaldırır.
//  Sağ Tık           Toprak Duvarı. Kendi duvarına nişan alırsan: duvarı koç gibi İTER.
//  Q                 Toprak Sütunu: altından fırlayan sütunla yükselme
//  E                 Sarsıntı: yere vur (havadaysan çakıl)
//  F                 Diken Hattı: nişana doğru sırayla yerden fırlayan kaya dikenleri
export class EarthKit extends Kit {
  constructor(game) {
    super(game, 'earth');
    this.cd = {
      lift: new Cooldown(0.3), wall: new Cooldown(0.7), pillar: new Cooldown(3),
      slam: new Cooldown(5), fissure: new Cooldown(4),
    };
    this.geos = [1, 2, 3, 4].map(earthChunkGeometry);
    this.held = null;
    this.slamming = false;
    this.preview = new AimPreview(game);
  }

  get slots() {
    return [
      { key: 'Sol Tık', name: () => (!this.held ? 'Toprağı Kopar' : this.held.data.grow < 1 ? 'Basılı: Büyüt' : 'Bırak: Fırlat'),
        help: 'Basılı: kaya kopar + büyüt, bırak: fırlat', cd: this.cd.lift },
      { key: 'Sağ Tık', name: () => (this.pushableWall() ? 'Duvarı İt' : 'Toprak Duvarı'),
        help: 'Toprak duvarı (duvara nişanla: duvarı it)', cd: this.cd.wall },
      { key: 'Q', name: 'Toprak Sütunu', cd: this.cd.pillar },
      { key: 'E', name: 'Sarsıntı', cd: this.cd.slam },
      { key: 'F', name: 'Diken Hattı', cd: this.cd.fissure },
    ];
  }

  get notes() {
    return [
      'Toprak bükmek için yere basmalısın (havada güçsüzsün)',
      'Kayayı ne kadar uzun tutarsan o kadar büyür: daha yavaş ama çok daha yıkıcı',
      'Duvar kur, sonra duvara nişan alıp Sağ Tık: duvar ileri kayar ve yoldakileri biçer',
      'Havada uçan kayaya Hava patlaması: hızlanır',
    ];
  }

  onUnequip() { this.drop(); this.slamming = false; this.preview.hide(); }

  update(dt, input) {
    const p = this.player;
    if (input.mouseClicked(0) && !this.held && this.cd.lift.ready) this.lift();
    if (this.held) this.updateHeld(dt, input);
    this.updatePreview();
    if (input.mouseClicked(2) && this.cd.wall.ready) {
      const w = this.pushableWall();
      if (w) this.pushWall(w); else this.raiseWall();
    }
    if (input.wasPressed('KeyQ') && this.cd.pillar.ready) this.pillar();
    if (input.wasPressed('KeyE') && this.cd.slam.ready) this.slam();
    if (input.wasPressed('KeyF') && this.cd.fissure.ready) this.fissure();
    if (this.slamming) {
      p.model.hold('stomp');
      this.game.fx.dust(_v.copy(p.pos).setY(p.pos.y + 0.5), 1, 0.5);
    }
  }

  grounded(what) {
    if (this.player.onGround) return true;
    this.game.toast(`${what} için yere bas`, '#ffe9a8', 0.9);
    return false;
  }

  // ---- Kaya kaldır / büyüt / taşı / fırlat ----
  liftPoint(out) {
    const g = this.game, p = this.player;
    if ((g.aim.type === 'terrain' || g.aim.type === 'wall') && g.aim.point.distanceTo(p.pos) < 18) out.copy(g.aim.point);
    else { p.forwardFlat(out).multiplyScalar(2.8).add(p.pos); }
    out.y = g.world.terrain.getHeight(out.x, out.z);
    return out;
  }

  lift() {
    const g = this.game, p = this.player;
    const pt = this.liftPoint(new THREE.Vector3());

    // Yakında gevşek kaya varsa onu al (havadayken de olur: kaya zaten yerden kopmuş)
    const loose = g.physics.bodies.find((b) => b.alive && b.kind === 'rock' && !b.kinematic && b.vel.length() < 4 && b.pos.distanceTo(pt) < 2.8);
    if (loose) {
      if (!p.spendChi(8)) return;
      this.cd.lift.trigger();
      this.grab(loose, 'rising');
      g.fx.dust(loose.pos, 8, 0.8);
      g.sfx.crack(0.6, loose.pos);
      p.model.play('lift', 0.4); p.faceAim();
      return;
    }
    if (!this.grounded('Toprak koparmak')) return;
    if (g.world.isWaterAt(pt.x, pt.z)) { g.toast('Burada koparılacak toprak yok', '#ffe9a8', 1); return; }
    if (!p.spendChi(15)) return;
    this.cd.lift.trigger();

    g.world.terrain.deform(pt.x, pt.z, 1.9, -0.95);   // çukur
    const size = rand(0.68, 0.82);
    const mesh = new THREE.Mesh(pick(this.geos), g.mats.rockVC);
    mesh.scale.setScalar(size);
    mesh.castShadow = mesh.receiveShadow = true;
    const body = new Body({
      kind: 'rock', element: 'earth', pos: pt.clone().setY(pt.y - 0.5), radius: size * 0.85, mass: 6,
      bounce: 0.2, friction: 3, kinematic: true, interacts: true, mesh,
      spin: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)),
      onHit: (type, other, info) => this.rockHit(body, type, other, info),
      onUpdate: (b, dt) => this.rockTrail(b, dt),
    });
    body.data.baseSize = size;
    g.physics.add(body);
    this.grab(body, 'rising');

    g.fx.dust(pt, 22, 1.3);
    g.fx.debris(_v.copy(pt).setY(pt.y + 0.2), 14, '#5e4430', 6);
    g.fx.ring(_v.copy(pt).setY(pt.y + 0.08), UPV, 0.5, 3, 0.4, '#a08a6a', 0.5);
    g.cam.addShake(0.22);
    g.sfx.rumble(0.45, 1, pt); g.sfx.crack(1, pt);
    p.model.play('lift', 0.45); p.faceAim();
  }

  grab(b, state) {
    b.kinematic = true;
    b.vel.set(0, 0, 0);
    b.data.state = state; b.data.t = 0; b.data.from = b.pos.clone(); b.data.boost = 0;
    b.data.throwQueued = false;
    b.data.grow = b.data.grow || 0; b.data.stage = b.data.stage || 0;
    b.data.baseSize = b.data.baseSize || b.radius / 0.85;
    this.held = b;
  }

  holdPoint(out) {
    const p = this.player, cam = this.game.cam, k = this.held ? this.held.data.grow : 0;
    p.forwardFlat(_h);
    out.copy(p.pos).addScaledVector(_h, 0.9 - k * 0.3).addScaledVector(cam.right, 0.95 + k * 1.1);
    out.y += 2.3 + k * 1.2 + Math.sin(performance.now() / 300) * 0.08;
    return out;
  }

  // Kaya büyüdükçe etraftan toprak çeker: zemin her kademede biraz daha oyulur
  growHeld(dt) {
    const b = this.held, g = this.game, p = this.player, d = b.data;
    if (d.grow >= 1 || !p.onGround) return;
    if (!p.drainChi(14 * dt)) return;
    d.grow = Math.min(1, d.grow + dt / 1.5);
    const size = d.baseSize * (1 + 0.75 * d.grow);
    b.mesh.scale.setScalar(size); b.radius = size * 0.85; b.mass = 6 * (1 + 2 * d.grow);
    // yerden kayaya akan toprak
    if (Math.random() < 0.7) {
      const a = rand(0, Math.PI * 2), r = rand(1.5, 3.5);
      _v.set(p.pos.x + Math.cos(a) * r, 0, p.pos.z + Math.sin(a) * r);
      _v.y = g.world.terrain.getHeight(_v.x, _v.z) + 0.1;
      _w.subVectors(b.pos, _v).multiplyScalar(2.2);
      g.fx.soft.emit({ pos: _v, vel: _w, life: 0.45, size: 0.22, sizeEnd: 0.1, color: '#6e5540', drag: 0.5, alpha: 0.9 });
    }
    const stage = Math.floor(d.grow * 3 + 1e-6);
    if (stage > d.stage) {
      d.stage = stage;
      const a = rand(0, Math.PI * 2);
      _v.set(p.pos.x + Math.cos(a) * 2.6, 0, p.pos.z + Math.sin(a) * 2.6);
      g.world.terrain.deform(_v.x, _v.z, 1.3, -0.4);
      _v.y = g.world.terrain.getHeight(_v.x, _v.z) + 0.2;
      g.fx.debris(_v, 6, '#5e4430', 5); g.fx.dust(_v, 8, 1);
      g.fx.ring(_v.copy(b.pos), UPV, 0.4, 1.6 + stage * 0.4, 0.35, '#c8a878', 0.5);
      g.cam.addShake(0.12 + stage * 0.05);
      g.sfx.rumble(0.35, 0.6 + stage * 0.25, b.pos); g.sfx.crack(0.7, b.pos);
      if (stage === 3) g.toast('Dev kaya!', '#e8c890', 0.8);
    }
  }

  updateHeld(dt, input) {
    const b = this.held, g = this.game, p = this.player;
    if (!b.alive) { this.held = null; return; }
    const hold = this.holdPoint(_w);
    if (b.data.state === 'rising') {
      b.data.t += dt;
      const k = Math.min(1, b.data.t / 0.32);
      _v.copy(b.data.from); _v.y += 1.6;
      _v.lerp(hold, smoothstep(0.45, 1, k));
      b.pos.lerpVectors(b.data.from, _v, easeOutCubic(k));
      if (Math.random() < 0.6) g.fx.soft.emit({ pos: b.pos, vel: _h.set(rand(-1, 1), -2, rand(-1, 1)), life: 0.6, size: 0.15, sizeEnd: 0.05, color: '#6e5540', gravity: 12, alpha: 0.9 });
      if (k >= 1) b.data.state = 'held';
    } else {
      b.pos.lerp(hold, 1 - Math.exp(-12 * dt));
      if (input.mouseHeld(0)) this.growHeld(dt);
      if (Math.random() < 0.08) g.fx.soft.emit({ pos: b.pos, vel: _h.set(0, -1, 0), life: 0.8, size: 0.08, color: '#6e5540', gravity: 14 });
    }
    b.mesh.rotation.y += dt * 0.6;
    p.model.hold('carry');
    if (!input.mouseHeld(0)) b.data.throwQueued = true;
    if (b.data.throwQueued && b.data.state === 'held') this.throw();
  }

  throwSpeed(b) { return 34 - 9 * b.data.grow; }

  throw() {
    const b = this.held, g = this.game, p = this.player, k = b.data.grow;
    this.held = null;
    b.kinematic = false;
    b.gravityScale = 0.55;
    g.ballisticVel(b.pos, this.throwSpeed(b), b.gravityScale, b.vel);
    b.data.state = 'thrown';
    b.hitSet.clear();
    const s = 9 - k * 5;
    b.spin.set(rand(-s, s), rand(-s, s), rand(-s, s));
    p.model.play('throw', 0.35); p.faceAim();
    g.cam.addShake(0.1 + k * 0.15); g.cam.kickFov(3 + k * 3);
    g.fx.dust(b.pos, 6 + k * 10, 0.6 + k * 0.6);
    g.sfx.whoosh(1 + k * 0.6, b.pos);
  }

  drop() {
    if (!this.held) return;
    const b = this.held; this.held = null;
    if (!b.alive) return;
    b.kinematic = false; b.gravityScale = 1; b.data.state = 'loose';
  }

  updatePreview() {
    const b = this.held;
    if (!b || b.data.state !== 'held') { this.preview.hide(); return; }
    this.preview.update(b.pos, this.throwSpeed(b), 0.55, { size: 1 + b.data.grow * 1.5 });
  }

  rockTrail(b, dt) {
    if (b.kinematic) return;
    const sp = b.vel.length();
    if (b.data.boost > 0) {
      b.data.boost -= dt;
      this.game.fx.wind(b.pos, b.vel.clone().normalize().negate(), 2, 4);
    }
    if (sp > 12 && Math.random() < 0.7) {
      const k = 1 + (b.data.grow || 0);
      this.game.fx.soft.emit({ pos: b.pos, vel: _h.set(rand(-0.5, 0.5), rand(-0.5, 0.5), rand(-0.5, 0.5)), life: 0.5, size: 0.3 * k, sizeEnd: 0.9 * k, color: '#9c8a70', alpha: 0.35, drag: 2 });
    }
  }

  rockHit(b, type, other, info) {
    const g = this.game;
    const speed = b.vel.length(), k = b.data.grow || 0;
    const flying = b.data.state === 'thrown' && speed > 9;
    if (type === 'water') {
      g.fx.splash(info.point, 30 + k * 30, 1.4 + k); g.fx.ring(info.point, UPV, 0.4, 2.8 + k * 2, 0.6, '#d9f2ff', 0.6);
      g.sfx.noise({ dur: 0.5, f0: 1800, f1: 300, gain: 0.35, pos: info.point });
      b.data.state = 'loose';
      return;
    }
    if (type === 'target') {
      if (speed < 5) return;
      const boost = (b.data.boost > 0 ? 1.4 : 1) * (1 + k * 1.1);
      const imp = b.vel.clone().normalize().multiplyScalar((14 + speed * 0.3) * (1 + k * 0.6)); imp.y += 4 + k * 4;
      Combat.hit(g, other, { damage: Math.round((18 + speed * 0.9) * boost), impulse: imp, stun: 1 + k * 0.6, element: 'earth',
        point: info.point, hitstop: 0.08 + k * 0.06, shake: 0.35 + k * 0.3, sparks: 16 });
      this.shatter(b, info.point);
      return 'destroy';
    }
    if (flying) {
      if (type === 'wall') other.damage(30 * (1 + k * 2));
      if (type === 'terrain') g.world.terrain.deform(info.point.x, info.point.z, 1.4 + k * 1.4, -0.35 - k * 0.5);
      this.shatter(b, info.point);
      return 'destroy';
    }
    if (b.data.state === 'thrown') b.data.state = 'loose';
  }

  shatter(b, p) {
    const g = this.game, k = b.data.grow || 0;
    g.fx.debris(p, 16 + k * 20, '#6e5a46', 7 + k * 3, 1.1 + k * 0.5);
    g.fx.dust(p, 18 + k * 20, 1.3 + k);
    g.fx.sparks(p, null, '#e0b77a', 6);
    g.sfx.thud(1 + k * 0.7, p); g.sfx.crumble(0.8 + k * 0.5, p);
    // Büyük kaya: çarptığı yerde şok dalgası
    if (k > 0.5) {
      const r = 2.5 + k * 2;
      g.fx.ring(_v.copy(p).setY(g.world.terrain.getHeight(p.x, p.z) + 0.1), UPV, 0.5, r, 0.4, '#c8a878', 0.6);
      for (const d of Combat.inSphere(g, p, r)) {
        if (b.hitSet.has(d)) continue;
        _w.subVectors(d.pos, p).setY(0).normalize();
        Combat.hit(g, d, { damage: Math.round(12 * k), impulse: _w.clone().multiplyScalar(8 * k).setY(6 * k), stun: 0.8, element: 'earth', hitstop: 0, shake: 0 });
      }
    }
    const dist = p.distanceTo(this.player.pos);
    g.cam.addShake((0.4 + k * 0.35) * Math.max(0, 1 - dist / 35));
  }

  // ---- Duvar ----
  pushableWall() {
    const g = this.game;
    const w = g.aim.type === 'wall' ? g.aim.target : null;
    return w && (w.state === 'up' || w.state === 'rising') && g.aim.dist < 16 ? w : null;
  }

  raiseWall() {
    const g = this.game, p = this.player;
    if (!this.grounded('Duvar yükseltmek')) return;
    const pt = new THREE.Vector3();
    if (g.aim.type === 'terrain' && g.aim.point.distanceTo(p.pos) < 16) pt.copy(g.aim.point);
    else p.forwardFlat(pt).multiplyScalar(4).add(p.pos);
    if (g.world.isWaterAt(pt.x, pt.z)) { g.toast('Suyun üstüne duvar çıkmaz', '#ffe9a8', 1); return; }
    if (!p.spendChi(20)) return;
    this.cd.wall.trigger();
    const rot = Math.atan2(p.pos.x - pt.x, p.pos.z - pt.z);
    const wall = new EarthWall(g, pt.x, pt.z, rot);
    g.world.addWall(wall);
    for (let i = -4; i <= 4; i++) {
      const base = _v.set(pt.x + (i / 4) * wall.hw * wall.cos, 0, pt.z - (i / 4) * wall.hw * wall.sin);
      base.y = g.world.terrain.getHeight(base.x, base.z) + 0.1;
      g.fx.dust(base, 3, 1);
    }
    g.fx.debris(_v.copy(pt).setY(pt.y + 0.3), 12, '#6e5540', 7);
    g.cam.addShake(0.25);
    g.sfx.rumble(0.4, 1.2, pt); g.sfx.thud(0.8, pt);
    p.model.play('raise', 0.4); p.faceAim();
  }

  pushWall(w) {
    const g = this.game, p = this.player;
    if (!this.grounded('Duvarı itmek')) return;
    if (!p.spendChi(15)) return;
    this.cd.wall.trigger();
    _v.set(w.x - p.pos.x, 0, w.z - p.pos.z);
    if (_v.lengthSq() < 0.01) p.forwardFlat(_v);
    w.push(_v);
    g.cam.addShake(0.3); g.cam.kickFov(3);
    g.sfx.thud(1.1, w.mesh.position); g.sfx.rumble(0.9, 1.3, w.mesh.position);
    p.model.play('push', 0.45); p.faceAim();
  }

  // ---- Diken hattı ----
  fissure() {
    const g = this.game, p = this.player;
    if (!this.grounded('Diken hattı')) return;
    if (!p.spendChi(25)) return;
    this.cd.fissure.trigger();
    _v.set(g.aim.point.x - p.pos.x, 0, g.aim.point.z - p.pos.z);
    if (_v.lengthSq() < 1) p.forwardFlat(_v);
    g.world.addEffect(new Fissure(g, p.pos, _v));
    g.cam.addShake(0.2);
    g.sfx.thud(0.9, p.pos); g.sfx.rumble(0.8, 1, p.pos);
    p.model.play('stomp', 0.35); p.faceAim();
  }

  // ---- Sütun ----
  pillar() {
    const g = this.game, p = this.player;
    if (!this.grounded('Sütun')) return;
    if (!p.spendChi(25)) return;
    this.cd.pillar.trigger();
    g.world.addPillar(new EarthPillar(g, p.pos.x, p.pos.z));
    p.vel.y = 15.5; p.onGround = false;
    g.fx.dust(p.pos, 24, 1.4);
    g.fx.debris(p.pos, 10, '#6e5540', 6);
    g.cam.addShake(0.25);
    g.sfx.thud(1, p.pos); g.sfx.crack(0.8, p.pos);
    p.model.play('raise', 0.45);
  }

  // ---- Sarsıntı ----
  slam() {
    const p = this.player;
    if (!p.spendChi(35)) return;
    this.cd.slam.trigger();
    if (p.onGround) this.slamImpact(8, 1);
    else { this.slamming = true; p.vel.y = -32; p.vel.x *= 0.3; p.vel.z *= 0.3; this.game.sfx.whoosh(1.2, p.pos); }
  }

  onLand() {
    if (this.slamming) { this.slamming = false; this.slamImpact(10.5, 1.4); }
  }

  slamImpact(radius, power) {
    const g = this.game, p = this.player, c = p.pos.clone(), t = g.world.terrain;
    p.model.play('stomp', 0.45);
    for (const d of Combat.inSphere(g, c, radius)) {
      const dist = d.pos.distanceTo(c), f = 1 - (dist / radius) * 0.6;
      _w.subVectors(d.pos, c).setY(0).normalize();
      Combat.hit(g, d, { damage: Math.round(16 * f * power), impulse: _w.clone().multiplyScalar(7 * f * power).setY(10 * f * power),
        stun: 1.4, element: 'earth', hitstop: 0.05, shake: 0 });
    }
    for (const b of g.physics.bodies) {
      if (b.alive && b.kind === 'rock' && !b.kinematic && b.pos.distanceTo(c) < radius) {
        _w.subVectors(b.pos, c).setY(0).normalize();
        b.vel.addScaledVector(_w, 2).setY(9 + rand(0, 3)); b.resting = false;
      }
    }
    t.deform(c.x, c.z, 2.6, -0.3);
    for (let i = 0; i < 4; i++) {  // etrafta kalıcı tümsekler
      const a = rand(0, Math.PI * 2), r = rand(2.5, radius * 0.7);
      t.deform(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r, rand(0.8, 1.4), rand(0.25, 0.5));
    }
    g.fx.ring(_v.copy(c).setY(c.y + 0.12), UPV, 0.6, radius, 0.45, '#c8a878', 0.7);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2, r = rand(1, radius * 0.8);
      _v.set(c.x + Math.cos(a) * r, 0, c.z + Math.sin(a) * r); _v.y = t.getHeight(_v.x, _v.z) + 0.1;
      g.fx.dust(_v, 2, 1.1);
      if (i % 3 === 0) g.fx.debris(_v, 2, '#6e5540', 7);
    }
    g.cam.addShake(0.55 * power); g.hitstop(0.05); g.cam.kickFov(4);
    g.sfx.thud(1.3 * power, c); g.sfx.rumble(0.9, 1.3 * power, c);
  }
}
