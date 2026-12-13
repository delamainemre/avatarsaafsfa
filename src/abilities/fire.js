import * as THREE from 'three';
import { Kit } from './kit.js';
import { Cooldown, rand, clamp } from '../core/utils.js';
import { Combat } from '../combat/combat.js';
import { Body } from '../physics/bodies.js';
import { AimPreview } from '../fx/aimPreview.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3();
const UPV = new THREE.Vector3(0, 1, 0);

// ATEŞ — saldırgan, seri, yakıcı. Hasarı zamana yayar (yanma), alanı kavurur.
// Kural — ISI: her ateş saldırısı ısıyı artırır; ısı yükseldikçe ateş büyür ve hasar %60'a kadar artar.
//   Saldırmayı bırakırsan ısı düşer. Suyun içindeyken ateş bükülemez.
//  Sol Tık (basılı)  Ateş Yumruğu: iki elden sırayla ateş topu (yakar). Her 4. vuruş: geniş ATEŞ TEKMESİ yayı
//  F (basılı tut)    Yıldırım: doldur, bırak — anında çarpan şimşek. Islak hedefte ×2 ve zincirlenir, gölde tüm suya yayılır
//  Sağ Tık (basılı)  Alev Püskürtme: sürekli alev konisi, araziyi kavurur
//  Q                 Ateş İtişi: alevle atılma; havadaysan yukarı iter
//  E (basılı tut)    Ateş Patlaması: doldur ve bırak — büyük patlayan ateş küresi
export class FireKit extends Kit {
  constructor(game) {
    super(game, 'fire');
    this.cd = { jab: new Cooldown(0.17), jet: new Cooldown(2.2), blast: new Cooldown(5), bolt: new Cooldown(3) };
    this.heat = 0; this.combo = 0; this.comboT = 0; this.boltCharge = -1; this.bolts = [];
    this.preview = new AimPreview(game, '#ffb070');
    this.boltMat = new THREE.LineBasicMaterial({ color: '#dff0ff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.hand = 0; this.streamOn = false; this.streamTick = 0; this.charging = false; this.charge = 0; this.jetT = 0;
    this.light = new THREE.PointLight(0xff8a3a, 0, 12, 2);
    game.scene.add(this.light);
    this.ballGeo = new THREE.SphereGeometry(1, 20, 14);
    this.ball = new THREE.Mesh(this.ballGeo, game.mats.fireCore);
    this.ball.visible = false;
    game.scene.add(this.ball);
  }

  get slots() {
    return [
      { key: 'Sol Tık', name: 'Ateş Yumruğu', cd: this.cd.jab },
      { key: 'Sağ Tık', name: 'Alev Püskürtme', active: () => this.streamOn },
      { key: 'Q', name: 'Ateş İtişi', cd: this.cd.jet },
      { key: 'E', name: () => (this.charging ? `Doluyor ${Math.round((this.charge / 1.2) * 100)}%` : 'Ateş Patlaması'), cd: this.cd.blast },
      { key: 'F', name: () => (this.boltCharge >= 0 ? (this.boltCharge >= 0.9 ? 'Bırak: Şimşek!' : 'Yük toplanıyor') : 'Yıldırım'), cd: this.cd.bolt },
    ];
  }

  get notes() {
    return [
      'ISI: saldırdıkça artar, ateş büyür ve hasar %60\'a kadar yükselir',
      'Her 4. ateş yumruğu geniş bir ateş tekmesi yayı atar',
      'Yıldırım ıslak hedefe 2 kat vurur ve yakındaki ıslaklara zincirlenir',
      'Gölün içine şimşek: göldeki ve kıyıdaki herkes çarpılır',
      'Suyun içindeyken ateş bükemezsin',
    ];
  }

  get meter() { return { label: 'ISI', value: this.heat / 100, color: this.heat > 70 ? '#ff5a2a' : '#ffb347' }; }
  get heatMult() { return 1 + 0.6 * (this.heat / 100); }
  addHeat(n) { this.heat = Math.min(100, this.heat + n); this.heatIdle = 1.2; }

  tick(dt) {
    for (const b of this.bolts) this.updateBolt(b, dt);
    this.bolts = this.bolts.filter((b) => b.alive);
  }

  canBend() {
    if (!this.game.world.isInWater(this.player.pos)) return true;
    if (Math.random() < 0.2) this.game.fx.steam(this._o.copy(this.player.pos).setY(this.player.pos.y + 1.3), 3);
    return false;
  }

  onUnequip() { this.streamOn = false; this.charging = false; this.ball.visible = false; this.light.intensity = 0; this.boltCharge = -1; this.preview.hide(); }

  update(dt, input) {
    const p = this.player;
    this.light.intensity = 0;
    this.heatIdle = (this.heatIdle || 0) - dt;
    if (this.heatIdle <= 0) this.heat = Math.max(0, this.heat - 22 * dt);
    this.comboT -= dt; if (this.comboT <= 0) this.combo = 0;
    const can = this.canBend();
    if (!can && (input.mouseClicked(0) || input.mouseClicked(2) || input.wasPressed('KeyE') || input.wasPressed('KeyF') || input.wasPressed('KeyQ')))
      this.game.toast('Suyun içinde ateş sönüyor', '#ffb070', 0.8);
    if (!can) { this.streamOn = false; this.charging = false; this.ball.visible = false; this.boltCharge = -1; this.preview.hide(); return; }
    if (input.mouseHeld(0) && this.cd.jab.ready && !this.streamOn && !this.charging && this.boltCharge < 0) this.jab();
    this.streamOn = input.mouseHeld(2) && !this.charging && (this.streamOn || p.chi > 5);
    this.updateBoltCharge(dt, input);
    if (this.streamOn) this.stream(dt);
    if (input.wasPressed('KeyQ') && this.cd.jet.ready) this.jet();
    if (input.wasPressed('KeyE') && this.cd.blast.ready && !this.charging) {
      if (p.chi >= 30) { this.charging = true; this.charge = 0; } else this.game.hud.flash('chi');
    }
    if (this.charging) {
      this.charge = Math.min(1.2, this.charge + dt);
      this.chargeFx(dt);
      if (!input.isDown('KeyE')) this.releaseBlast();
    }
    if (this.charging) this.preview.update(this.ball.position, 28, 0.12, { size: 1.5 + this.charge * 2.5 });
    else this.preview.hide();
    if (this.jetT > 0) {
      this.jetT -= dt;
      _v.copy(p.pos); _v.y += 0.3;
      this.game.fx.fire(_v, 4, 0.9, _w.copy(p.vel).multiplyScalar(-0.3).setY(-1));
    }
  }

  // ---- Ateş topları ----
  jab() {
    const g = this.game, p = this.player;
    if (!p.spendChi(5)) return;
    this.cd.jab.trigger();
    this.combo++; this.comboT = 0.7;
    if (this.combo >= 4) { this.combo = 0; this.kick(); return; }
    this.addHeat(6);
    this.hand ^= 1;
    const o = p.castOrigin(this._o, this.hand ? 'L' : 'R'), dir = g.aimDir(o, this._d).clone();
    p.model.play(this.hand ? 'punchL' : 'punchR', 0.22); p.faceAim();
    const hs = 1 + this.heat / 160;
    this.fireball(o, dir.clone().multiplyScalar(40), hs, 7 * this.heatMult);
    g.fx.fire(o, 8, 0.6, dir.clone().multiplyScalar(4));
    g.fx.flash(o, '#ff9a40', 18, 0.08, 8);
    g.sfx.fireball(0.8 + this.heat / 200, o);
  }

  // Ortak ateş topu cismi
  fireball(o, vel, scale, dmg) {
    const g = this.game;
    const mesh = new THREE.Mesh(this.ballGeo, g.mats.fireCore);
    mesh.scale.setScalar(0.16 * scale);
    const body = new Body({
      kind: 'fire', element: 'fire', pos: o.clone(), vel, radius: 0.25 * Math.sqrt(scale),
      gravityScale: 0, life: 1.1, interacts: true, mesh, data: { dmg, scale },
      onUpdate: (b) => {
        const s = b.data.scale;
        g.fx.glow.emit({ pos: b.pos, vel: _w.set(rand(-1, 1), rand(-1, 1) + 1, rand(-1, 1)), life: rand(0.15, 0.3), size: 0.55 * s, sizeEnd: 0.05, color: '#ffe7a0', colorEnd: '#ff3a0a' });
        g.fx.glow.emit({ pos: b.pos, vel: _w.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)), life: 0.12, size: 0.8 * s, sizeEnd: 0.2, color: '#ff9a40', colorEnd: '#ff3a0a', alpha: 0.6 });
        if (Math.random() < 0.15) g.fx.smoke(b.pos, 1, 0.4);
      },
      onHit: (type, other, info) => {
        if (type === 'target') {
          Combat.hit(g, other, { damage: Math.round(body.data.dmg), impulse: body.vel.clone().setLength(5 * body.data.scale).setY(1.5), stun: 0.15,
            element: 'fire', burn: 3, point: info.point, hitstop: 0.025, shake: 0.06 });
          this.puff(body.pos, body.data.scale);
          return 'destroy';
        }
        if (type === 'water') { g.fx.steam(body.pos, 10); return 'destroy'; }
        this.puff(body.pos, body.data.scale);
        if (type === 'terrain') g.world.terrain.scorch(body.pos.x, body.pos.z, 0.9 * body.data.scale, 0.5);
        if (type === 'wall') other.damage(3);
        return 'destroy';
      },
    });
    g.physics.add(body);
    return body;
  }

  // Ateş tekmesi: geniş yatay ateş yayı (5 top yelpaze halinde)
  kick() {
    const g = this.game, p = this.player;
    this.addHeat(14);
    p.model.play('stomp', 0.3); p.faceAim();
    const o = p.castOrigin(this._o, 'R'); o.y -= 0.4;
    const base = g.aimDir(o, this._d).clone();
    const hs = 1.3 + this.heat / 160;
    for (let i = -2; i <= 2; i++) this.fireball(o, base.clone().applyAxisAngle(UPV, i * 0.12).multiplyScalar(34), hs, 9 * this.heatMult);
    g.fx.fire(o, 30, 1.2, base.clone().multiplyScalar(8));
    g.fx.ring(o, base, 0.4, 2.8, 0.3, '#ffb070', 0.5, base.clone().multiplyScalar(14), true);
    g.cam.addShake(0.15); g.cam.kickFov(3);
    g.sfx.fireball(1.6, o); g.sfx.whoosh(1, o);
  }

  // ---- Yıldırım ----
  updateBoltCharge(dt, input) {
    const g = this.game, p = this.player;
    if (input.wasPressed('KeyF') && this.cd.bolt.ready && this.boltCharge < 0 && !this.charging) {
      if (p.chi >= 30) { this.boltCharge = 0; p.chi -= 10; } else g.hud.flash('chi');
    }
    if (this.boltCharge < 0) return;
    this.boltCharge = Math.min(1.2, this.boltCharge + dt);
    p.drainChi(8 * dt);
    p.model.hold('charge'); p.faceAim(0.3); p.speedMult = 0.5;
    // ellerin arasında kıvılcımlar
    for (const h of ['L', 'R']) {
      const o = p.castOrigin(_v, h);
      if (Math.random() < 0.7) g.fx.glow.emit({ pos: o, vel: _w.set(rand(-3, 3), rand(-3, 3), rand(-3, 3)), life: 0.12, size: 0.12, sizeEnd: 0.02, color: '#ffffff', colorEnd: '#7fb8ff' });
    }
    if (Math.random() < 0.35) { g.sfx.crackle(p.pos); this.spawnBolt(p.castOrigin(_v, 'L'), p.castOrigin(new THREE.Vector3(), 'R').add(_w.set(rand(-0.3, 0.3), rand(-0.3, 0.3), rand(-0.3, 0.3))), 0.06, 0.2); }
    this.light.position.copy(p.castOrigin(_v, 'R')); this.light.color.set('#bcd8ff'); this.light.intensity = 10 + this.boltCharge * 25;
    if (!input.isDown('KeyF')) this.releaseBolt();
  }

  releaseBolt() {
    const g = this.game, p = this.player, c = this.boltCharge;
    this.boltCharge = -1; this.light.color.set(0xff8a3a);
    if (c < 0.6) { g.toast('Şimşek için daha uzun doldur', '#bcd8ff', 0.8); g.fx.sparks(p.castOrigin(_v, 'R'), null, '#bcd8ff', 8); return; }
    this.cd.bolt.trigger();
    this.addHeat(25);
    const o = p.castOrigin(new THREE.Vector3(), 'R'), to = g.aim.point.clone();
    if (to.distanceTo(o) > 45) to.sub(o).setLength(45).add(o);
    p.model.play('push', 0.35); p.faceAim();
    this.spawnBolt(o, to, 0.25, 0.22, true);
    const dmg = (18 + 16 * (c - 0.6)) * this.heatMult;
    const hitList = [];
    const t0 = g.aim.type === 'dummy' ? g.aim.target : null;
    if (t0) hitList.push(t0);
    // Göl: şimşek suya düşerse göldeki/kıyıdaki herkes çarpılır
    const inPond = g.world.isWaterAt(to.x, to.z);
    if (inPond) {
      for (const d of g.dummies) if (!d.dead && g.world.pondDistance(d.pos) < 3 && !hitList.includes(d)) hitList.push(d);
      g.fx.ring(to.clone().setY(to.y + 0.1), UPV, 0.5, 10, 0.5, '#bcd8ff', 0.7, null, true);
      g.toast('Göl elektriklendi!', '#bcd8ff', 1);
    }
    // Zincir: ıslak hedeflerden yakındaki ıslaklara sıçrar
    for (let i = 0; i < hitList.length && i < 6; i++) {
      const src = hitList[i];
      if (src.status.wet <= 0 && !inPond) continue;
      for (const d of g.dummies) {
        if (d.dead || hitList.includes(d) || d.status.wet <= 0 || d.center.distanceTo(src.center) > 8) continue;
        hitList.push(d);
        this.spawnBolt(src.center, d.center, 0.18, 0.25);
      }
    }
    for (const d of hitList) {
      const wet = d.status.wet > 0 || inPond;
      if (wet) g.hud.floatText(d.center, 'ELEKTRİK!', '#bcd8ff');
      Combat.hit(g, d, { damage: Math.round(dmg * (wet ? 2 : 1)), impulse: _w.subVectors(d.center, o).setY(0).setLength(6).setY(5), stun: 1.6,
        element: 'fire', hitstop: 0.09, shake: 0.3, sparks: 20, point: d.center.clone() });
    }
    if (g.aim.type === 'terrain') { g.world.terrain.scorch(to.x, to.z, 1.6, 0.9); g.fx.debris(to, 6, '#3a2a20', 5); g.fx.smoke(to, 6, 1); }
    if (g.aim.type === 'wall') g.aim.target.damage(25);
    g.fx.flash(to, '#bcd8ff', 220, 0.18, 30);
    g.fx.flash(o, '#bcd8ff', 120, 0.12, 14);
    g.fx.sparks(to, null, '#e6f2ff', 24);
    g.cam.addShake(0.35); g.cam.kickFov(5); g.hitstop(0.06);
    g.sfx.zap(1.2, to);
    // geri tepme
    _w.subVectors(o, to).setY(0).normalize(); p.vel.addScaledVector(_w, 6);
  }

  // Zikzaklı şimşek çizgisi (ana gövde + dallar), kısa sürede söner
  spawnBolt(a, b, life, jag, branches = false) {
    a = a.clone(); b = b.clone();
    const g = this.game, pts = [], n = Math.max(6, Math.round(a.distanceTo(b) * 1.2));
    const dir = _v.subVectors(b, a);
    const len = dir.length();
    for (let i = 0; i <= n; i++) {
      const t = i / n, q = a.clone().lerp(b, t);
      if (i > 0 && i < n) q.add(_w.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(jag * Math.min(len, 6) * 0.25));
      pts.push(q);
    }
    const make = (arr) => {
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(arr), this.boltMat.clone());
      line.frustumCulled = false; g.scene.add(line);
      this.bolts.push({ line, t: life, life, alive: true });
    };
    make(pts);
    if (branches) {
      for (let k = 0; k < 4; k++) {
        const s = pts[1 + Math.floor(Math.random() * (pts.length - 2))], br = [s.clone()];
        const d2 = _w.set(rand(-1, 1), rand(-0.6, 0.6), rand(-1, 1)).normalize();
        for (let i = 1; i < 5; i++) br.push(br[i - 1].clone().addScaledVector(d2, rand(0.5, 1.2)).add(new THREE.Vector3(rand(-0.3, 0.3), rand(-0.3, 0.3), rand(-0.3, 0.3))));
        make(br);
      }
    }
  }

  updateBolt(b, dt) {
    b.t -= dt;
    b.line.material.opacity = Math.max(0, b.t / b.life) * (0.7 + Math.random() * 0.3);
    if (b.t <= 0) { b.alive = false; b.line.removeFromParent(); b.line.geometry.dispose(); b.line.material.dispose(); }
  }

  puff(p, s = 1) {
    const g = this.game;
    g.fx.fire(p, Math.round(14 * s), 0.8 * s);
    g.fx.smoke(p, 3, 0.6 * s);
    g.fx.flash(p, '#ff8a3a', 30 * s, 0.12, 9);
  }

  // ---- Alev püskürtme ----
  stream(dt) {
    const g = this.game, p = this.player;
    if (!p.drainChi(24 * dt)) { this.streamOn = false; return; }
    this.addHeat(18 * dt);
    if (Math.random() < dt * 9) g.sfx.flame(p.pos);
    const o = p.castOrigin(this._o, 'R'), dir = g.aimDir(o, this._d);
    p.model.hold('flame'); p.faceAim(0.3); p.speedMult = 0.75;
    for (let i = 0; i < 6; i++) {
      const sp = rand(13, 17);
      _w.copy(dir).multiplyScalar(sp).add(_v.set(rand(-2, 2), rand(-2, 2), rand(-2, 2))).addScaledVector(p.vel, 0.5);
      _v.copy(o).addScaledVector(dir, rand(0.1, 0.6));
      g.fx.glow.emit({ pos: _v, vel: _w, life: rand(0.35, 0.55), size: 0.12, sizeEnd: rand(1.0, 1.5), color: '#ffc966', colorEnd: '#e8340c', drag: 1.3, gravity: -3, alpha: 0.4 });
    }
    if (Math.random() < 0.5) g.fx.smoke(_v.copy(o).addScaledVector(dir, 6), 1, 0.8);
    this.light.position.copy(o).addScaledVector(dir, 1.5);
    this.light.intensity = 40 + Math.random() * 25;

    this.streamTick -= dt;
    if (this.streamTick <= 0) {
      this.streamTick = 0.1;
      for (const d of Combat.inCone(g, o, dir, 7.5, Math.cos(0.32))) {
        Combat.hit(g, d, { damage: Math.round(3 * this.heatMult), impulse: dir.clone().multiplyScalar(2.2), stun: 0.1, element: 'fire', burn: 3, hitstop: 0, shake: 0.02, sparks: 3 });
      }
      for (const b of g.physics.bodies) {
        if (b.alive && b.kind === 'ice' && Combat.bodyInCone(b, o, dir, 7.5, Math.cos(0.32))) { g.fx.steam(b.pos, 8); g.physics.destroy(b); }
      }
      if (g.aim.type === 'terrain' && g.aim.point.distanceTo(o) < 8) g.world.terrain.scorch(g.aim.point.x, g.aim.point.z, 1.3, 0.08);
    }
  }

  // ---- Ateş itişi ----
  jet() {
    const g = this.game, p = this.player;
    if (!p.spendChi(20)) return;
    this.cd.jet.trigger();
    const dir = p.wish.lengthSq() > 0.01 ? p.wish.clone() : p.forwardFlat(new THREE.Vector3());
    if (!p.onGround) p.vel.y = Math.max(p.vel.y, 9);
    p.dash(dir, 19, 0.22, { endSpeed: 9, keepY: !p.onGround });
    this.jetT = 0.35;
    g.fx.fire(p.pos, 30, 1.2, dir.clone().multiplyScalar(-6));
    g.fx.flash(p.pos, '#ff7a2a', 60, 0.2);
    g.cam.addShake(0.12);
    this.addHeat(8); g.sfx.fireball(1.4, p.pos);
  }

  // ---- Ateş patlaması (doldur-bırak) ----
  chargeFx(dt) {
    const g = this.game, p = this.player, k = this.charge / 1.2;
    p.model.hold('charge'); p.faceAim(0.3); p.speedMult = 0.55;
    p.forwardFlat(_w);
    const c = _v.copy(p.pos).addScaledVector(_w, 0.65); c.y += 1.25;
    this.ball.visible = true;
    this.ball.position.copy(c);
    this.ball.scale.setScalar(0.12 + k * 0.38 + Math.sin(performance.now() / 40) * 0.02);
    for (let i = 0; i < 3; i++) {
      const a = rand(0, 6.28), r = 0.9 + k * 0.6;
      const pp = new THREE.Vector3(Math.cos(a) * r, rand(-0.6, 0.6), Math.sin(a) * r).add(c);
      g.fx.glow.emit({ pos: pp, vel: new THREE.Vector3().subVectors(c, pp).multiplyScalar(3), life: 0.3, size: 0.18, sizeEnd: 0.05, color: '#ffd27a', colorEnd: '#ff5a1a' });
    }
    g.fx.fire(c, 2, 0.5 + k, null);
    this.light.position.copy(c);
    this.light.intensity = 15 + k * 60;
    if (k >= 1 && Math.random() < 0.2) g.cam.addShake(0.03);
  }

  releaseBlast() {
    const g = this.game, p = this.player;
    this.charging = false; this.ball.visible = false;
    if (!p.spendChi(30)) return;
    this.cd.blast.trigger();
    const c = clamp(this.charge / 1.2, 0.15, 1) * this.heatMult;
    this.addHeat(20);
    g.sfx.whoosh(1.3, this.ball.position);
    const o = this.ball.position.clone(), vel = g.ballisticVel(o, 28, 0.12);
    p.model.play('push', 0.4);
    const mesh = new THREE.Mesh(this.ballGeo, g.mats.fireCore);
    mesh.scale.setScalar(0.2 + c * 0.35);
    const body = new Body({
      kind: 'fire', element: 'fire', pos: o, vel, radius: 0.3 + c * 0.4,
      gravityScale: 0.12, life: 2.5, interacts: false, mesh, data: { dmg: 0, scale: 1 + c, c },
      onUpdate: (b) => { g.fx.fire(b.pos, 5, 0.6 + c, null); if (Math.random() < 0.4) g.fx.smoke(b.pos, 1, 0.8); },
      onHit: (type) => {
        if (type === 'water') { g.fx.steam(body.pos, 40, 2); this.explode(body.pos, c * 0.5); return 'destroy'; }
        this.explode(body.pos, c);
        return 'destroy';
      },
      onExpire: (b) => this.explode(b.pos, c),
    });
    g.physics.add(body);
    g.fx.flash(o, '#ff7a2a', 80, 0.2);
    g.cam.addShake(0.15); g.cam.kickFov(4);
  }

  explode(pos, c) {
    const g = this.game, R = 3 + 3 * c;
    for (const d of Combat.inSphere(g, pos, R)) {
      const dist = d.center.distanceTo(pos), f = 1 - (dist / R) * 0.5;
      _w.subVectors(d.center, pos).normalize(); _w.y += 0.6;
      Combat.hit(g, d, { damage: Math.round((20 + 30 * c) * f), impulse: _w.clone().multiplyScalar((10 + 10 * c) * f), stun: 0.8,
        element: 'fire', burn: 4, hitstop: 0.07, shake: 0 });
    }
    for (const b of g.physics.bodies) {
      if (!b.alive || b.kinematic || b.pos.distanceTo(pos) > R) continue;
      if (b.kind === 'ice') { g.fx.steam(b.pos, 6); g.physics.destroy(b); continue; }
      _w.subVectors(b.pos, pos).normalize(); b.vel.addScaledVector(_w, 12).y += 4; b.resting = false;
    }
    for (const w of g.world.walls) if (w.solid && Math.hypot(w.x - pos.x, w.z - pos.z) < R + w.hw) w.damage(40 * c);
    const t = g.world.terrain;
    if (pos.y - t.getHeight(pos.x, pos.z) < 2.5) { t.scorch(pos.x, pos.z, R * 0.8, 0.9); t.deform(pos.x, pos.z, 1.6, -0.25 * c); }
    g.fx.fire(pos, Math.round(60 + 60 * c), 1.4 + c);
    g.fx.smoke(pos, Math.round(14 + 14 * c), 1.2 + c);
    g.fx.debris(pos, 8, '#3a2a20', 6);
    g.fx.ring(pos, UPV, 0.5, R * 1.3, 0.4, '#ffb070', 0.5, null, true);
    g.fx.flash(pos, '#ff8030', 140 + 120 * c, 0.35, 22);
    g.cam.addShake(0.4 + 0.3 * c); g.hitstop(0.06);
    g.sfx.boom(0.8 + c * 0.4, pos);
  }
}
