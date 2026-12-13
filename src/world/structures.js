import * as THREE from 'three';
import { makeNoise, clamp, easeOutBack, rand } from '../core/utils.js';
import { Combat } from '../combat/combat.js';
import { circleVsWall } from '../physics/collide.js';

const noise = makeNoise(303);
const _p = new THREE.Vector3();
const C_TOP = new THREE.Color('#5d5233'), C_DIRT = new THREE.Color('#6e5540'), C_ROCK = new THREE.Color('#8a847a');

// Yerden kopmuş gibi görünen pürüzlü toprak/kaya geometrisi
function roughen(geo, amp, bottomY) {
  const p = geo.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  const box = new THREE.Box3().setFromBufferAttribute(p);
  for (let i = 0; i < p.count; i++) {
    _p.fromBufferAttribute(p, i);
    const k = _p.y <= bottomY + 1e-3 ? 0.3 : 1;
    const n1 = noise.fbm(_p.x * 1.7 + 3, _p.y * 1.7 + _p.z * 1.3, 3) - 0.5;
    const n2 = noise.fbm(_p.z * 1.7 + 9, _p.y * 1.5 - _p.x, 3) - 0.5;
    p.setXYZ(i, _p.x + n1 * amp * k, _p.y + n2 * amp * 0.6 * k, _p.z + n2 * amp * k);
    const t = (_p.y - box.min.y) / (box.max.y - box.min.y);
    c.copy(C_DIRT).lerp(C_ROCK, clamp(noise.fbm(_p.x * 2, _p.y * 2 + _p.z, 2) * 1.6 - 0.3, 0, 1));
    if (t > 0.93) c.lerp(C_TOP, 0.8);
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

// Toprak duvarı: yerden fırlayarak yükselir, mermileri/kuklaları durdurur, üstüne çıkılabilir, süre bitince geri batar.
export class EarthWall {
  constructor(game, x, z, rot, { w = 4.2, h = 2.8, d = 0.85, life = 14 } = {}) {
    this.game = game;
    this.x = x; this.z = z; this.rot = rot; this.cos = Math.cos(rot); this.sin = Math.sin(rot);
    this.hw = w / 2; this.hd = d / 2;
    const t = game.world.terrain;
    let lo = Infinity, hi = -Infinity;
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) {
      const wx = x + lx * this.hw * this.cos + lz * this.hd * this.sin;
      const wz = z - lx * this.hw * this.sin + lz * this.hd * this.cos;
      const th = t.getHeight(wx, wz); lo = Math.min(lo, th); hi = Math.max(hi, th);
    }
    this.bottom = lo - 0.5;
    this.height = h + (hi - lo) + 0.5;
    this.rise = 0; this.state = 'rising'; this.age = 0; this.life = life; this.hp = 80; this.alive = true;

    const geo = roughen(new THREE.BoxGeometry(w, this.height, d, 10, 6, 3).translate(0, this.height / 2, 0), 0.22, 0);
    this.mesh = new THREE.Mesh(geo, game.mats.rockVC);
    this.mesh.rotation.y = rot;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    game.scene.add(this.mesh);
    this._place();
  }

  get top() { return this.bottom + this.height * this.rise; }
  get solid() { return this.alive && this.rise > 0.35; }

  _place() { this.mesh.position.set(this.x, this.bottom - this.height * (1 - this.rise), this.z); }

  update(dt) {
    this.age += dt;
    if (this.state === 'rising') {
      this._t = (this._t || 0) + dt / 0.26;
      this.rise = clamp(easeOutBack(Math.min(1, this._t)), 0, 1.06);
      if (this._t >= 1) { this.rise = 1; this.state = 'up'; }
    } else if (this.state === 'up' && this.age > this.life) this.sink();
    else if (this.state === 'pushed') { this._updatePush(dt); if (!this.alive) return; }
    else if (this.state === 'sinking') {
      this.rise -= dt / 0.8;
      if (Math.random() < 0.5) this.game.fx.dust(this._randBase(), 1, 0.8);
      if (this.rise <= 0) this.remove();
    }
    this._place();
  }

  _randBase() {
    const lx = rand(-this.hw, this.hw);
    return _p.set(this.x + lx * this.cos, this.game.world.terrain.getHeight(this.x, this.z) + 0.1, this.z - lx * this.sin).clone();
  }

  damage(n) {
    this.hp -= n;
    this.game.fx.debris(this._randBase().setY(this.top - 0.5), 5, '#7a6a58', 4);
    if (this.hp <= 0) this.crumble();
  }

  sink() { if (this.state !== 'sinking' && this.state !== 'pushed') this.state = 'sinking'; }

  // Duvarı koç gibi ileri sür: zemini sürerek ilerler, yoldaki kuklaları biçer, engele çarpınca parçalanır
  push(dir, speed = 17) {
    if (this.state !== 'up' && this.state !== 'rising') return false;
    this.state = 'pushed'; this.rise = 1;
    this.pushDir = dir.clone().setY(0).normalize();
    this.pushSpeed = speed; this.pushT = 0; this.trailT = 0; this.pushHit = new Set();
    return true;
  }

  _updatePush(dt) {
    const g = this.game, t = g.world.terrain, d = this.pushDir;
    this.pushT += dt;
    this.pushSpeed *= Math.exp(-0.5 * dt);
    this.x += d.x * this.pushSpeed * dt; this.z += d.z * this.pushSpeed * dt;
    const top = this.bottom + this.height;
    this.bottom = t.getHeight(this.x, this.z) - 0.5;
    this.height = Math.max(1.5, top - this.bottom);
    this.trailT -= dt;
    if (this.trailT <= 0) {
      this.trailT = 0.07;
      const bx = this.x - d.x * (this.hd + 0.3), bz = this.z - d.z * (this.hd + 0.3);
      t.deform(bx, bz, 1.3, -0.14);   // arkasında hendek bırakır
      for (const s of [-1, 1]) {
        _p.set(this.x + s * this.hw * this.cos, 0, this.z - s * this.hw * this.sin);
        _p.y = t.getHeight(_p.x, _p.z) + 0.2;
        g.fx.dust(_p, 2, 1);
      }
      g.fx.debris(_p.set(bx, t.getHeight(bx, bz) + 0.3, bz), 2, '#6e5540', 4);
      g.cam.addShake(0.03);
    }
    for (const dm of g.dummies) {
      if (dm.dead || this.pushHit.has(dm)) continue;
      if (circleVsWall(dm.pos.x, dm.pos.z, dm.radius + 0.35, this)) {
        this.pushHit.add(dm);
        Combat.hit(g, dm, { damage: 28, impulse: d.clone().multiplyScalar(22).setY(7), stun: 1.3, element: 'earth', hitstop: 0.08, shake: 0.35, sparks: 16 });
        g.sfx.thud(1.2, dm.center);
      }
    }
    const blocked = g.world.cylinders.some((c) => c.top > this.bottom + 1 && circleVsWall(c.x, c.z, c.r, this)) ||
      g.world.walls.some((w) => w !== this && w.solid && Math.hypot(w.x - this.x, w.z - this.z) < this.hw + w.hw && circleVsWall(w.x, w.z, w.hd + 0.2, this));
    if (blocked || this.pushT > 1.1 || this.pushSpeed < 5) { g.sfx.crumble(1.4, this.mesh.position); g.sfx.thud(1.3, this.mesh.position); this.crumble(); }
  }

  crumble() {
    const fx = this.game.fx;
    for (let i = 0; i < 8; i++) {
      const lx = rand(-this.hw, this.hw), y = this.bottom + rand(0.3, 1) * (this.top - this.bottom);
      const p = new THREE.Vector3(this.x + lx * this.cos, y, this.z - lx * this.sin);
      fx.debris(p, 4, '#7d6b57', 6);
      fx.dust(p, 3, 1.2);
    }
    this.game.cam.addShake(0.2);
    this.remove();
  }

  remove() {
    if (this._removed) return;
    this._removed = true;
    this.alive = false;
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}

// Diken hattı: oyuncudan nişana doğru sırayla yerden fırlayan kaya dikenleri (Toprak F)
let spikeGeo = null;
export class Fissure {
  constructor(game, start, dir, { length = 14, spacing = 1.05 } = {}) {
    this.game = game; this.dir = dir.clone().setY(0).normalize(); this.alive = true; this.t = 0; this.hit = new Set();
    if (!spikeGeo) spikeGeo = roughen(new THREE.ConeGeometry(0.6, 1.8, 7, 3).translate(0, 0.9, 0), 0.1, 0);
    const side = new THREE.Vector3(-this.dir.z, 0, this.dir.x);
    const n = Math.floor(length / spacing);
    this.spikes = [];
    for (let i = 0; i < n; i++) {
      const d = 1.3 + i * spacing, lat = rand(-0.35, 0.35);
      this.spikes.push({ x: start.x + this.dir.x * d + side.x * lat, z: start.z + this.dir.z * d + side.z * lat,
        delay: i * 0.045, state: 'wait', t: 0, mesh: null, h: rand(1.5, 2.1) * (1 + (i / n) * 0.4), base: 0 });
    }
  }

  update(dt) {
    const g = this.game, t = g.world.terrain;
    this.t += dt;
    let live = false;
    for (const s of this.spikes) {
      if (s.state === 'done') continue;
      live = true;
      if (s.state === 'wait') {
        if (this.t < s.delay) continue;
        if (g.world.isWaterAt(s.x, s.z)) { s.state = 'done'; g.fx.splash(_p.set(s.x, 0, s.z), 10, 1); continue; }
        s.base = t.getHeight(s.x, s.z);
        s.mesh = new THREE.Mesh(spikeGeo, g.mats.rockVC);
        s.mesh.castShadow = true;
        s.mesh.scale.set(1, s.h / 1.8, 1);
        s.mesh.rotation.set(this.dir.z * 0.35 + rand(-0.15, 0.15), rand(0, 6), -this.dir.x * 0.35 + rand(-0.15, 0.15));
        g.scene.add(s.mesh);
        s.state = 'rise'; s.t = 0;
        t.deform(s.x, s.z, 0.9, -0.08);
        _p.set(s.x, s.base + 0.1, s.z);
        g.fx.dust(_p, 3, 0.9); g.fx.debris(_p, 2, '#6e5540', 5);
        g.sfx.crack(0.8, _p);
        if (Math.random() < 0.35) g.sfx.thud(0.5, _p);
        for (const d of g.dummies) {
          if (d.dead || this.hit.has(d) || Math.hypot(d.pos.x - s.x, d.pos.z - s.z) > 1.25) continue;
          this.hit.add(d);
          Combat.hit(g, d, { damage: 14, impulse: this.dir.clone().multiplyScalar(4).setY(12), stun: 1, element: 'earth', hitstop: 0.03, shake: 0.12, point: _p.clone().setY(d.center.y) });
        }
        g.cam.addShake(0.025);
      }
      s.t += dt;
      if (s.state === 'rise') {
        const k = Math.min(1, s.t / 0.1);
        s.mesh.position.set(s.x, s.base - s.h * (1 - clamp(easeOutBack(k), 0, 1.1)), s.z);
        if (k >= 1) { s.state = 'hold'; s.t = 0; }
      } else if (s.state === 'hold' && s.t > 0.9) { s.state = 'sink'; s.t = 0; }
      else if (s.state === 'sink') {
        const k = s.t / 0.45;
        s.mesh.position.y = s.base - s.h * k;
        if (k >= 1) { s.mesh.removeFromParent(); s.state = 'done'; }
      }
    }
    if (!live) this.alive = false;
  }

  remove() { for (const s of this.spikes) s.mesh?.removeFromParent(); this.alive = false; }
}

// Toprak sütunu: oyuncunun altından fırlar (Toprak Q), bir süre sonra batar. Silindir çarpıştırıcı gibi davranır.
export class EarthPillar {
  constructor(game, x, z, { r = 0.95, h = 2.4, life = 7 } = {}) {
    this.game = game; this.x = x; this.z = z; this.r = r;
    this.bottom = game.world.terrain.getHeight(x, z) - 0.6;
    this.height = h + 0.6;
    this.rise = 0; this.age = 0; this.life = life; this.alive = true; this.state = 'rising';
    const geo = roughen(new THREE.CylinderGeometry(r * 0.8, r, this.height, 10, 5).translate(0, this.height / 2, 0), 0.18, 0);
    this.mesh = new THREE.Mesh(geo, game.mats.rockVC);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    game.scene.add(this.mesh);
    this._place();
  }

  get top() { return this.bottom + this.height * this.rise; }

  _place() { this.mesh.position.set(this.x, this.bottom - this.height * (1 - this.rise), this.z); }

  update(dt) {
    this.age += dt;
    if (this.state === 'rising') { this.rise = Math.min(1, this.rise + dt / 0.16); if (this.rise >= 1) this.state = 'up'; }
    else if (this.state === 'up' && this.age > this.life) this.state = 'sinking';
    else if (this.state === 'sinking') {
      this.rise -= dt / 0.9;
      if (this.rise <= 0) { this.alive = false; this.mesh.removeFromParent(); this.mesh.geometry.dispose(); }
    }
    this._place();
  }
}
