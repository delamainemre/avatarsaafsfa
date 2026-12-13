import * as THREE from 'three';
import { Kit } from './kit.js';
import { Cooldown, rand, clamp } from '../core/utils.js';
import { Combat } from '../combat/combat.js';
import { Body } from '../physics/bodies.js';
import { AimPreview } from '../fx/aimPreview.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const UPV = new THREE.Vector3(0, 1, 0);
const WHIP_N = 30;

// SU — akışkan, kontrolcü. Kaynağa bağlı: su çubuğu göl yakınında hızla dolar, uzakta çok yavaş.
// Taşıdığın su belinin çevresinde döner; kullandıkça azalır.
// Kural — KAYNAK GÜCÜ: göle yakınken (14 m) tüm su saldırıları %35 daha güçlüdür.
//  Sol Tık  Su Kırbacı: kıvrılan su akıntısı — ıslatır, ateşi söndürür. Basılı tut: DEV KIRBAÇ (daha uzun, kalın, güçlü)
//  F        Su Hapsi (basılı tut): nişandaki kuklayı su küresine hapsedip havaya kaldırır ve taşır.
//           Tutarken Sağ Tık: küreyi dondur (buz bloğu). Bırak: hedefi nişana fırlat
//  Sağ Tık  Buz Parçaları: 3 buz mermisi — ıslak hedefi DONDURUR
//  Q        Su Kayağı: dalga üstünde kayarak atılma, yoldakileri iter
//  E        Gelgit Dalgası: ilerleyen su duvarı, her şeyi süpürür
export class WaterKit extends Kit {
  constructor(game) {
    super(game, 'water');
    this.cd = { whip: new Cooldown(0.5), shards: new Cooldown(0.85), surf: new Cooldown(1.8), wave: new Cooldown(6), trap: new Cooldown(4) };
    this.whipHold = -1; this.trap = null; this.thrown = [];
    this.preview = new AimPreview(game, '#9fdcff');
    this.handBall = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), game.mats.water);
    this.handBall.visible = false; game.scene.add(this.handBall);
    this.trapMat = game.mats.water.clone(); this.trapMat.transparent = true; this.trapMat.opacity = 0.55;
    this.trapMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), this.trapMat);
    this.trapMesh.visible = false; game.scene.add(this.trapMesh);
    this.whips = []; this.waves = []; this.surfT = 0; this.surfHit = new Set();
    this.dropGeo = new THREE.SphereGeometry(1, 14, 10);
    this.orbit = new THREE.InstancedMesh(this.dropGeo, game.mats.water, 16);
    this.orbit.visible = false; this.orbit.frustumCulled = false;
    game.scene.add(this.orbit);
    this.shardGeo = new THREE.ConeGeometry(0.07, 0.6, 6).rotateX(Math.PI / 2);
    this.t = 0;
  }

  get slots() {
    return [
      { key: 'Sol Tık', name: 'Su Kırbacı (12)', cd: this.cd.whip },
      { key: 'Sağ Tık', name: 'Buz Parçaları (20)', cd: this.cd.shards },
      { key: 'Q', name: 'Su Kayağı (15)', cd: this.cd.surf },
      { key: 'E', name: 'Gelgit Dalgası (45)', cd: this.cd.wave },
      { key: 'F', name: () => (this.trap ? (this.trap.frozen ? 'Bırak: Buz Bloğu Fırlat' : 'Bırak: Fırlat · Sağ Tık: Dondur') : 'Su Hapsi (30)'), cd: this.cd.trap },
    ];
  }

  get notes() {
    return [
      'Göle yakınken su saldırıları %35 daha güçlü (KAYNAK GÜCÜ)',
      'Sol Tık basılı: dev kırbaç',
      'Su hapsindeki kuklayı Sağ Tık ile dondur, sonra fırlat: buz kırılınca bonus hasar',
      'Islak hedefe Ateş yıldırımı 2 kat vurur',
    ];
  }

  get power() { return this.game.world.pondDistance(this.player.pos) < 14 ? 1.35 : 1; }
  onReset() { this.releaseTrap(false); }

  onEquip() { this.orbit.visible = true; }
  onUnequip() { this.orbit.visible = false; this.whipHold = -1; this.handBall.visible = false; this.releaseTrap(false); this.preview.hide(); }

  update(dt, input) {
    const g = this.game, p = this.player;
    this.t += dt;
    this.refill(dt);
    this.updateOrbit();
    this.updateWhipCharge(dt, input);
    if (input.wasPressed('KeyF') && this.cd.trap.ready && !this.trap) this.startTrap();
    if (this.trap) this.updateTrap(dt, input);
    else if (input.mouseClicked(2) && this.cd.shards.ready) this.shards();

    if (input.wasPressed('KeyQ') && this.cd.surf.ready) this.surf();
    if (input.wasPressed('KeyE') && this.cd.wave.ready) this.wave();

    if (this.surfT > 0) this.updateSurf(dt);
  }

  tick(dt) {
    for (const w of this.whips) this.updateWhip(w, dt);
    this.whips = this.whips.filter((w) => w.alive);
    for (const w of this.waves) this.updateWave(w, dt);
    this.waves = this.waves.filter((w) => w.alive);
    for (const t of this.thrown) this.updateThrown(t, dt);
    this.thrown = this.thrown.filter((t) => t.alive);
  }

  // Kaynak: göle yakınken suyu gölden çekersin (görünür akıntı)
  refill(dt) {
    const g = this.game, p = this.player, max = 100;
    const near = g.world.pondDistance(p.pos) < 14;
    if (p.water >= max) return;
    p.water = Math.min(max, p.water + (near ? 40 : 2.5) * dt);
    if (near) {
      const src = g.world.nearestWater(p.pos, _a);
      src.x += rand(-1.5, 1.5); src.z += rand(-1.5, 1.5);
      const dst = _b.copy(p.pos); dst.y += 1.1;
      for (let i = 0; i < 2; i++) {
        g.fx.soft.emit({ pos: src, vel: _w.subVectors(dst, src).multiplyScalar(1 / 0.55).add(_v.set(0, 3, 0)), life: 0.55,
          size: 0.2, sizeEnd: 0.12, color: '#bfe8ff', colorEnd: '#5fb8ec', alpha: 0.8, gravity: 10 });
      }
    }
  }

  updateOrbit() {
    const p = this.player, n = Math.round((p.water / 100) * 16);
    for (let i = 0; i < 16; i++) {
      const a = this.t * 2.2 + (i / 16) * Math.PI * 2, r = 0.85 + Math.sin(this.t * 3 + i) * 0.05;
      const s = i < n ? 0.07 + Math.sin(this.t * 5 + i * 1.7) * 0.015 : 0;
      _m.compose(_v.set(p.pos.x + Math.cos(a) * r, p.pos.y + 1.05 + Math.sin(a * 2 + this.t) * 0.12, p.pos.z + Math.sin(a) * r), _q.identity(), _s.set(s, s * 0.85, s));
      this.orbit.setMatrixAt(i, _m);
    }
    this.orbit.instanceMatrix.needsUpdate = true;
  }

  // ---- Kırbaç ----
  updateWhipCharge(dt, input) {
    const g = this.game, p = this.player;
    if (input.mouseClicked(0) && this.cd.whip.ready && this.whipHold < 0 && !this.trap) {
      if (p.water >= 12) this.whipHold = 0; else p.spendWater(12);
    }
    if (this.whipHold < 0) return;
    this.whipHold += dt;
    const c = Math.min(1, Math.max(0, (this.whipHold - 0.2) / 0.8));
    if (c > 0) {
      p.model.hold('raise'); p.faceAim(0.3); p.speedMult = 0.7;
      const hb = p.castOrigin(_v, 'R'); hb.y += 0.15;
      this.handBall.visible = true; this.handBall.position.copy(hb);
      this.handBall.scale.setScalar(0.12 + c * 0.28 + Math.sin(this.t * 14) * 0.015);
      if (Math.random() < 0.6) {
        _a.copy(p.pos).add(_w.set(Math.cos(this.t * 9) * 0.9, 1.05, Math.sin(this.t * 9) * 0.9));
        g.fx.soft.emit({ pos: _a, vel: _w.subVectors(hb, _a).multiplyScalar(4), life: 0.25, size: 0.12, sizeEnd: 0.05, color: '#cfeeff', colorEnd: '#5fb8ec', alpha: 0.8 });
      }
    }
    if (!input.mouseHeld(0)) {
      this.handBall.visible = false;
      this.whipHold = -1;
      this.whip(c);
    }
  }

  whip(c = 0) {
    const g = this.game, p = this.player;
    if (!p.spendWater(Math.round(12 + 14 * c))) return;
    this.cd.whip.trigger();
    const o = p.castOrigin(this._o, 'R');
    const to = g.aim.point.clone(), reach = 11 + 6 * c;
    if (to.distanceTo(o) > reach) to.sub(o).setLength(reach).add(o);
    const dir = to.clone().sub(o).normalize();
    const side = new THREE.Vector3().crossVectors(dir, UPV).normalize().multiplyScalar(rand(-1.5, 1.5));
    const mesh = new THREE.InstancedMesh(this.dropGeo, g.mats.water, WHIP_N);
    mesh.frustumCulled = false; mesh.castShadow = true;
    g.scene.add(mesh);
    this.whips.push({ t: 0, dur: 0.42 + 0.12 * c, to, dir, side, mesh, hit: new Set(), alive: true, splashed: false, c, pw: this.power });
    p.model.play('whip', 0.42); p.faceAim();
    g.sfx.splash(0.6 + c, o); if (c > 0.5) g.sfx.whoosh(1.2, o);
    g.fx.splash(o, 8, 0.6, dir.clone().multiplyScalar(4));
  }

  updateWhip(w, dt) {
    const g = this.game, p = this.player;
    w.t += dt;
    const k = w.t / w.dur;
    if (k >= 1) { w.alive = false; w.mesh.removeFromParent(); w.mesh.dispose(); return; }
    const ext = k < 0.45 ? 1 - Math.pow(1 - k / 0.45, 3) : 1 - Math.pow((k - 0.45) / 0.55, 2);
    const o = p.castOrigin(_a, 'R');
    const ctrl = _b.lerpVectors(o, w.to, 0.5).add(w.side); ctrl.y += 1.2;
    let tip = null;
    for (let i = 0; i < WHIP_N; i++) {
      const s = (ext * i) / (WHIP_N - 1), u = 1 - s;
      _v.set(u * u * o.x + 2 * u * s * ctrl.x + s * s * w.to.x, u * u * o.y + 2 * u * s * ctrl.y + s * s * w.to.y, u * u * o.z + 2 * u * s * ctrl.z + s * s * w.to.z);
      _v.y += Math.sin(s * 12 - w.t * 30) * 0.12 * (1 - s);
      const sc = 0.15 * (1 + w.c * 0.8) * (1.1 - (i / WHIP_N) * 0.55);
      _m.compose(_v, _q.identity(), _s.set(sc, sc, sc));
      w.mesh.setMatrixAt(i, _m);
      if (i === WHIP_N - 1) tip = _v.clone();
      if (i % 5 === 0 || i === WHIP_N - 1) {
        for (const d of g.dummies) {
          if (d.dead || w.hit.has(d)) continue;
          const cy = clamp(_v.y, d.pos.y + 0.2, d.pos.y + 1.8);
          if (Math.hypot(_v.x - d.pos.x, _v.y - cy, _v.z - d.pos.z) < d.radius + 0.35 + w.c * 0.3) {
            w.hit.add(d);
            Combat.hit(g, d, { damage: Math.round((11 + 15 * w.c) * w.pw), impulse: w.dir.clone().multiplyScalar(9 + 12 * w.c).setY(3 + 4 * w.c), stun: 0.35 + w.c * 0.6, element: 'water', wet: 6, point: _v.clone(), hitstop: 0.04 + w.c * 0.04, shake: 0.1 + w.c * 0.2 });
            g.fx.splash(_v, 14 + 20 * w.c, 1 + w.c);
          }
        }
        for (const b of g.physics.bodies) {
          if (b.alive && b.kind === 'fire' && b.pos.distanceTo(_v) < 0.8) { g.fx.steam(b.pos, 12); g.physics.destroy(b); }
        }
      }
    }
    w.mesh.instanceMatrix.needsUpdate = true;
    if (tip && Math.random() < 0.6) g.fx.splash(tip, 1, 0.5);
    if (tip && ext > 0.95 && !w.splashed) {
      w.splashed = true;
      if (tip.y - g.world.terrain.getHeight(tip.x, tip.z) < 0.6) g.fx.splash(tip, 18, 1.1);
    }
  }

  // ---- Buz parçaları ----
  shards() {
    const g = this.game, p = this.player;
    if (!p.spendWater(20)) return;
    this.cd.shards.trigger();
    const o = p.castOrigin(this._o, 'R'), base = g.ballisticVel(o, 42, 0.25).normalize();
    p.model.play('push', 0.3); p.faceAim();
    for (const off of [-0.06, 0, 0.06]) {
      const dir = base.clone().applyAxisAngle(UPV, off);
      const mesh = new THREE.Mesh(this.shardGeo, g.mats.ice);
      mesh.castShadow = true;
      const body = new Body({
        kind: 'ice', element: 'ice', pos: o.clone().addScaledVector(dir, 0.3), vel: dir.multiplyScalar(42), radius: 0.15,
        gravityScale: 0.25, life: 1.5, interacts: true, mesh,
        onUpdate: (b) => {
          b.mesh.lookAt(_v.copy(b.pos).add(b.vel));
          if (Math.random() < 0.5) g.fx.soft.emit({ pos: b.pos, life: 0.3, size: 0.08, sizeEnd: 0.2, color: '#f0fbff', alpha: 0.6 });
        },
        onHit: (type, other, info) => {
          if (type === 'target') {
            Combat.hit(g, other, { damage: Math.round(8 * this.power), impulse: body.vel.clone().setLength(4), stun: 0.2, element: 'ice', freeze: 2.8, point: info.point, hitstop: 0.03, shake: 0.06 });
          }
          if (type === 'water') { g.fx.splash(body.pos, 6, 0.5); return 'destroy'; }
          g.fx.debris(body.pos, 4, '#d6f2ff', 3, 0.35);
          g.fx.sparks(body.pos, null, '#e8f8ff', 6);
          return 'destroy';
        },
      });
      g.physics.add(body);
    }
    g.fx.splash(o, 6, 0.5);
    g.sfx.ice(o);
  }

  // ---- Su kayağı ----
  surf() {
    const g = this.game, p = this.player;
    if (!p.spendWater(15)) return;
    this.cd.surf.trigger();
    const dir = p.wish.lengthSq() > 0.01 ? p.wish.clone() : p.forwardFlat(new THREE.Vector3());
    p.dash(dir, 17, 0.45, { endSpeed: 9 });
    this.surfT = 0.45; this.surfDir = dir; this.surfHit.clear();
    g.fx.splash(p.pos, 20, 1.2);
    g.sfx.splash(1, p.pos);
  }

  updateSurf(dt) {
    const g = this.game, p = this.player;
    this.surfT -= dt;
    p.model.hold('surf');
    for (let i = 0; i < 6; i++) {
      _v.copy(p.pos).add(_w.set(rand(-0.6, 0.6), 0.1, rand(-0.6, 0.6)));
      g.fx.soft.emit({ pos: _v, vel: _a.set(rand(-3, 3), rand(2, 5), rand(-3, 3)).addScaledVector(this.surfDir, -3), life: rand(0.4, 0.7),
        size: 0.18, sizeEnd: 0.08, color: '#e6f7ff', colorEnd: '#5fb8ec', alpha: 0.85, gravity: 16 });
    }
    for (const d of g.dummies) {
      if (d.dead || this.surfHit.has(d) || d.pos.distanceTo(p.pos) > 1.8) continue;
      this.surfHit.add(d);
      Combat.hit(g, d, { damage: 5, impulse: this.surfDir.clone().multiplyScalar(12).setY(4), stun: 0.5, element: 'water', wet: 5, hitstop: 0.03, shake: 0.1 });
    }
  }

  // ---- Gelgit dalgası ----
  wave() {
    const g = this.game, p = this.player;
    if (!p.spendWater(45)) return;
    this.cd.wave.trigger();
    const dir = p.forwardFlat(new THREE.Vector3());
    const geo = new THREE.PlaneGeometry(7, 2.6, 28, 10);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i) + 1.3, t = y / 2.6;
      pos.setXYZ(i, x, y * (1 - Math.pow(Math.abs(x) / 3.5, 4) * 0.7), -Math.pow(x / 3.5, 2) * 1.4 + Math.sin(t * Math.PI) * 0.6 * t);
    }
    geo.computeVertexNormals();
    const mat = g.mats.water.clone();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    g.scene.add(mesh);
    const start = p.pos.clone().addScaledVector(dir, 1.5);
    this.waves.push({ pos: start, dir, t: 0, dur: 1.3, mesh, mat, hit: new Set(), alive: true, pw: this.power });
    g.sfx.splash(1.6, start); g.sfx.rumble(0.9, 0.8, start);
    p.model.play('wave', 0.5);
    g.cam.addShake(0.15);
    g.fx.splash(start, 30, 1.6);
  }

  updateWave(w, dt) {
    const g = this.game;
    w.t += dt;
    const k = w.t / w.dur;
    if (k >= 1) { w.alive = false; w.mesh.removeFromParent(); w.mesh.geometry.dispose(); w.mat.dispose(); g.fx.splash(w.pos, 30, 1.4); return; }
    w.pos.addScaledVector(w.dir, 13 * dt);
    w.pos.y = g.world.terrain.getHeight(w.pos.x, w.pos.z);
    w.mesh.position.copy(w.pos);
    w.mesh.lookAt(_v.copy(w.pos).add(w.dir));
    const h = Math.pow(Math.sin(Math.PI * Math.min(1, k * 1.3)), 0.6);
    w.mesh.scale.set(1, Math.max(0.05, h), 1);
    w.mat.opacity = 0.85 * Math.min(1, (1 - k) * 3);
    const side = _a.crossVectors(w.dir, UPV);
    for (let i = 0; i < 8; i++) {
      _v.copy(w.pos).addScaledVector(side, rand(-3.2, 3.2)); _v.y += 2.4 * h;
      g.fx.soft.emit({ pos: _v, vel: _w.copy(w.dir).multiplyScalar(8).add(_b.set(rand(-1, 1), rand(1, 3), rand(-1, 1))), life: rand(0.4, 0.7), size: 0.2, sizeEnd: 0.5, color: '#f2fbff', colorEnd: '#7fc8ee', alpha: 0.7, gravity: 12 });
    }
    // Süpürme
    for (const d of g.dummies) {
      if (d.dead) continue;
      _v.subVectors(d.pos, w.pos);
      const along = _v.dot(w.dir), lat = Math.abs(_v.dot(side));
      if (along > -1 && along < 1.6 && lat < 3.8) {
        if (!w.hit.has(d)) {
          w.hit.add(d);
          Combat.hit(g, d, { damage: Math.round(12 * w.pw), impulse: w.dir.clone().multiplyScalar(16).setY(5), stun: 1, element: 'water', wet: 8, hitstop: 0.04, shake: 0.12 });
        } else d.addVelocity(_w.copy(w.dir).multiplyScalar(20 * dt));
      }
    }
    for (const b of g.physics.bodies) {
      if (!b.alive || b.kinematic) continue;
      _v.subVectors(b.pos, w.pos);
      if (Math.abs(_v.dot(w.dir)) < 1.5 && Math.abs(_v.dot(side)) < 3.8 && _v.y < 3) {
        if (b.kind === 'fire') { g.fx.steam(b.pos, 12); g.physics.destroy(b); }
        else { b.vel.addScaledVector(w.dir, 30 * dt); b.resting = false; }
      }
    }
  }

  // ---- Su hapsi ----
  startTrap() {
    const g = this.game, p = this.player;
    const d = g.aim.type === 'dummy' && g.aim.dist < 22 ? g.aim.target : null;
    if (!d) { g.toast('Su hapsi için bir kuklaya nişan al', '#7fd3ff', 0.9); return; }
    if (!p.spendWater(30)) return;
    this.trap = { d, t: 0, frozen: false, tick: 0 };
    d.suspended = true; d.status.wet = Math.max(d.status.wet, 8); d.status.burn = 0;
    g.fx.splash(d.center, 30, 1.3);
    this.spawnStream(p.castOrigin(_v, 'R'), d.center);
    p.model.play('raise', 0.4); p.faceAim();
    g.sfx.splash(1.4, d.center); g.sfx.rumble(0.5, 0.5, d.center);
  }

  holdPoint(out) {
    const p = this.player;
    p.forwardFlat(_b);
    out.copy(p.pos).addScaledVector(_b, 4.5).addScaledVector(this.game.cam.right, 1.2);
    out.y = Math.max(out.y, this.game.world.terrain.getHeight(out.x, out.z)) + 1.6;
    return out;
  }

  updateTrap(dt, input) {
    const g = this.game, p = this.player, T = this.trap, d = T.d;
    if (d.dead) { this.releaseTrap(false); return; }
    T.t += dt;
    if (!T.frozen) {
      p.water = Math.max(0, p.water - 6 * dt);
      if (p.water <= 0) { g.toast('Su bitti', '#7fd3ff', 0.8); this.releaseTrap(false); return; }
    }
    const k = 1 - Math.exp(-6 * dt);
    d.pos.lerp(this.holdPoint(_w), k);
    d.vel.set(0, 0, 0);
    d.status.stun = Math.max(d.status.stun, 0.3);
    if (!T.frozen) d.status.wet = Math.max(d.status.wet, 4);
    const r = 1.25 + Math.sin(T.t * 7) * 0.05;
    this.trapMesh.visible = true;
    this.trapMesh.position.copy(d.center);
    this.trapMesh.scale.set(r, r * 1.25, r);
    this.trapMesh.rotation.y += dt * 2;
    this.trapMat.color.set(T.frozen ? '#e8f8ff' : '#ffffff');
    if (!T.frozen && Math.random() < 0.6) {
      _v.copy(d.center).add(_a.set(rand(-1, 1), rand(-1.2, 1.2), rand(-1, 1)).normalize().multiplyScalar(r));
      g.fx.soft.emit({ pos: _v, vel: _a.set(rand(-0.5, 0.5), -1, rand(-0.5, 0.5)), life: 0.4, size: 0.1, color: '#bfe8ff', alpha: 0.7, gravity: 8 });
    }
    T.tick -= dt;
    if (T.tick <= 0 && !T.frozen) { T.tick = 0.5; Combat.hit(g, d, { damage: 2, stun: 0.5, element: 'water', wet: 4, hitstop: 0, shake: 0, sparks: 0 }); }
    p.model.hold('raise'); p.faceAim(0.3); p.speedMult = 0.6;
    if (input.mouseClicked(2) && !T.frozen) {
      if (p.spendWater(10)) {
        T.frozen = true;
        Combat.hit(g, d, { damage: 4, element: 'ice', freeze: 4, hitstop: 0.05, shake: 0.12, sparks: 10 });
        g.fx.debris(d.center, 10, '#d6f2ff', 4, 0.5); g.sfx.ice(d.center); g.sfx.crack(0.8, d.center);
      }
    }
    this.preview.update(d.center, 26, 1, { size: 1.6, hot: T.frozen ? '#e8f8ff' : '#9fdcff' });
    if (!input.isDown('KeyF')) this.releaseTrap(true);
  }

  releaseTrap(throwIt) {
    const T = this.trap;
    this.trapMesh.visible = false; this.preview.hide();
    if (!T) return;
    this.trap = null;
    const g = this.game, d = T.d;
    d.suspended = false;
    if (!throwIt || d.dead) return;
    this.cd.trap.trigger();
    g.ballisticVel(d.center, 26, 1, d.vel);
    d.onGround = false;
    this.thrown.push({ d, t: 0, frozen: T.frozen, alive: true, pw: this.power });
    g.fx.splash(d.center, 24, 1.2, d.vel.clone().multiplyScalar(0.3));
    this.player.model.play('push', 0.4); this.player.faceAim();
    g.sfx.whoosh(1.3, d.center); g.cam.addShake(0.15);
  }

  // Fırlatılan kukla yere/duvara çarpınca: su (ya da buz) patlaması
  updateThrown(t, dt) {
    const g = this.game, d = t.d;
    t.t += dt;
    if (d.dead || t.t > 2.5) { t.alive = false; return; }
    if (t.t > 0.1 && (d.onGround || d.vel.lengthSq() < 4)) {
      t.alive = false;
      const dmg = Math.round((t.frozen ? 22 : 16) * t.pw);
      Combat.hit(g, d, { damage: dmg, element: t.frozen ? 'earth' : 'water', wet: t.frozen ? 0 : 6, stun: 1.2, hitstop: 0.07, shake: 0.3, sparks: 14 });
      if (t.frozen) { g.fx.debris(d.center, 20, '#d6f2ff', 7, 0.7); g.sfx.crumble(1, d.center); }
      g.fx.splash(d.center, 40, 1.6); g.fx.ring(d.pos.clone().setY(d.pos.y + 0.1), UPV, 0.4, 3.5, 0.5, '#d9f2ff', 0.6);
      g.sfx.splash(1.6, d.center); g.sfx.thud(0.9, d.center);
      for (const o of Combat.inSphere(g, d.center, 3)) {
        if (o === d) continue;
        _w.subVectors(o.pos, d.pos).setY(0).normalize();
        Combat.hit(g, o, { damage: Math.round(dmg * 0.5), impulse: _w.clone().multiplyScalar(9).setY(5), stun: 0.6, element: 'water', wet: 5, hitstop: 0, shake: 0 });
      }
    }
  }

  // Elden hedefe kısa su akıntısı efekti
  spawnStream(a, b) {
    const g = this.game;
    for (let i = 0; i < 20; i++) {
      const t = i / 20;
      _v.lerpVectors(a, b, t); _v.y += Math.sin(t * Math.PI) * 0.8;
      g.fx.soft.emit({ pos: _v, vel: _w.subVectors(b, a).multiplyScalar(0.6), life: 0.3 + t * 0.2, size: 0.18, sizeEnd: 0.06, color: '#dff4ff', colorEnd: '#5fb8ec', alpha: 0.85 });
    }
  }
}
