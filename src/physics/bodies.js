import * as THREE from 'three';
import { Config } from '../config.js';
import { clamp } from '../core/utils.js';
import { sphereVsWall } from './collide.js';

const _n = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _ax = new THREE.Vector3();

// Fiziksel cisim: fırlatılan kaya, ateş topu, buz parçası...
// onHit(type, other, info) → 'destroy' dönerse cisim yok edilir.
//   type: 'terrain' | 'wall' | 'static' | 'target' | 'water'
export class Body {
  constructor(o) {
    this.kind = o.kind || 'generic';
    this.element = o.element || null;
    this.pos = o.pos.clone();
    this.vel = o.vel ? o.vel.clone() : new THREE.Vector3();
    this.radius = o.radius ?? 0.3;
    this.mass = o.mass ?? 1;
    this.gravityScale = o.gravityScale ?? 1;
    this.drag = o.drag ?? 0;
    this.bounce = o.bounce ?? 0.25;
    this.friction = o.friction ?? 4;
    this.life = o.life ?? Infinity;
    this.age = 0;
    this.mesh = o.mesh || null;
    this.alive = true;
    this.resting = false;
    this.onGround = false;
    this.kinematic = o.kinematic ?? false;  // true: konumu kit yönetir (elde tutulan kaya)
    this.hitsTargets = o.hitsTargets ?? true;
    this.interacts = o.interacts ?? false;  // diğer cisimlerle element etkileşimi
    this.hostile = o.hostile ?? false;      // düşman mermisi: oyuncuya çarpar, düşmanlardan geçer
    this.owner = o.owner || null;
    this.spin = o.spin ? o.spin.clone() : null;
    this.hitSet = new Set();
    this.onHit = o.onHit || null;
    this.onUpdate = o.onUpdate || null;
    this.onDestroy = o.onDestroy || null;
    this.onExpire = o.onExpire || null;
    this.data = o.data || {};
  }
}

export class PhysicsWorld {
  constructor(game) { this.game = game; this.bodies = []; }

  add(b) {
    this.bodies.push(b);
    if (b.mesh && !b.mesh.parent) this.game.scene.add(b.mesh);
    if (b.mesh) b.mesh.position.copy(b.pos);
    return b;
  }

  destroy(b) {
    if (!b.alive) return;
    b.alive = false;
    b.onDestroy?.(b);
    b.mesh?.removeFromParent();
  }

  clear() { for (const b of this.bodies) this.destroy(b); this.bodies = []; }

  update(dt) {
    const g = Config.physics.gravity;
    for (const b of this.bodies) {
      if (!b.alive) continue;
      b.age += dt;
      b.onUpdate?.(b, dt);
      if (!b.alive) continue;
      if (b.life !== Infinity) {
        b.life -= dt;
        if (b.life <= 0) { b.onExpire?.(b); this.destroy(b); continue; }
      }
      if (!b.kinematic && !(b.resting && b.vel.lengthSq() < 0.01)) {
        b.resting = false;
        const steps = clamp(Math.ceil((b.vel.length() * dt) / Math.max(0.15, b.radius * 0.7)), 1, 10);
        for (let s = 0; s < steps && b.alive; s++) this._step(b, dt / steps, g);
      }
      if (b.alive && b.mesh) {
        b.mesh.position.copy(b.pos);
        if (b.spin) {
          const w = b.spin.length();
          if (w > 1e-3) { _q.setFromAxisAngle(_ax.copy(b.spin).divideScalar(w), w * dt); b.mesh.quaternion.premultiply(_q); }
        }
      }
    }

    // Element etkileşimleri (ateş+buz → buhar vb.)
    const inter = this.bodies.filter((b) => b.alive && b.interacts && !b.kinematic);
    for (let i = 0; i < inter.length; i++) for (let j = i + 1; j < inter.length; j++) {
      const a = inter[i], c = inter[j];
      if (!a.alive || !c.alive) continue;
      const r = a.radius + c.radius;
      if (a.pos.distanceToSquared(c.pos) < r * r) this.game.interactions.bodyBody(a, c);
    }
    this.bodies = this.bodies.filter((b) => b.alive);
  }

  _hit(b, type, other, info) {
    if (b.onHit?.(type, other, info) === 'destroy') { this.destroy(b); return true; }
    return false;
  }

  _step(b, h, g) {
    const world = this.game.world, t = world.terrain;
    b.vel.y -= g * b.gravityScale * h;
    if (b.drag) b.vel.multiplyScalar(Math.exp(-b.drag * h));
    b.pos.addScaledVector(b.vel, h);

    // Su
    const inWater = world.isInWater(b.pos);
    if (inWater && !b.data.inWater) {
      b.data.inWater = true;
      if (this._hit(b, 'water', null, { point: b.pos.clone(), speed: b.vel.length() })) return;
    }
    if (inWater) b.vel.multiplyScalar(Math.exp(-3.5 * h));

    // Arazi
    const gh = t.getHeight(b.pos.x, b.pos.z);
    b.onGround = false;
    if (b.pos.y - b.radius < gh) {
      t.getNormal(b.pos.x, b.pos.z, _n);
      const vn = b.vel.dot(_n);
      if (this._hit(b, 'terrain', null, { normal: _n, speed: -vn, point: _p.set(b.pos.x, gh, b.pos.z).clone() })) return;
      b.pos.y = gh + b.radius;
      if (vn < 0) b.vel.addScaledVector(_n, -vn * (1 + b.bounce));
      b.vel.multiplyScalar(Math.exp(-b.friction * h));
      b.onGround = true;
      if (b.vel.lengthSq() < 0.25 && b.age > 0.3) { b.vel.set(0, 0, 0); b.resting = true; }
    }

    // Toprak duvarları
    for (const w of world.walls) {
      if (!w.solid) continue;
      const depth = sphereVsWall(b.pos, b.radius, w, _n);
      if (depth > 0) {
        if (this._hit(b, 'wall', w, { normal: _n.clone(), speed: -b.vel.dot(_n), point: b.pos.clone() })) return;
        b.pos.addScaledVector(_n, depth);
        const vn = b.vel.dot(_n);
        if (vn < 0) b.vel.addScaledVector(_n, -vn * (1 + b.bounce));
        if (_n.y > 0.7) { b.onGround = true; b.vel.multiplyScalar(Math.exp(-b.friction * h)); }
      }
    }

    // Ağaç, kaya, sütun
    for (const c of world.cylinders) {
      if (b.pos.y - b.radius > c.top || b.pos.y + b.radius < c.bottom) continue;
      const dx = b.pos.x - c.x, dz = b.pos.z - c.z, rr = c.r + b.radius, d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr) continue;
      const d = Math.sqrt(d2) || 1e-4;
      let depth;
      if (b.pos.y - b.radius > c.top - 0.35) { _n.set(0, 1, 0); depth = c.top - (b.pos.y - b.radius); }
      else { _n.set(dx / d, 0, dz / d); depth = rr - d; }
      if (this._hit(b, 'static', c, { normal: _n.clone(), speed: -b.vel.dot(_n), point: b.pos.clone() })) return;
      b.pos.addScaledVector(_n, depth);
      const vn = b.vel.dot(_n);
      if (vn < 0) b.vel.addScaledVector(_n, -vn * (1 + b.bounce));
    }

    // Düşman mermisi → oyuncu
    if (b.hostile) {
      const p = this.game.player;
      if (!p.dead && !b.hitSet.has(p)) {
        const cy = clamp(b.pos.y, p.pos.y + 0.25, p.pos.y + 1.65);
        const dx = b.pos.x - p.pos.x, dy = b.pos.y - cy, dz = b.pos.z - p.pos.z, rr = b.radius + p.radius + 0.05;
        if (dx * dx + dy * dy + dz * dz < rr * rr) {
          b.hitSet.add(p);
          if (this._hit(b, 'player', p, { point: b.pos.clone() })) return;
        }
      }
      return;
    }

    // Hedefler (kuklalar)
    if (b.hitsTargets) {
      for (const d of this.game.dummies) {
        if (d.dead || b.hitSet.has(d) || d === b.owner) continue;
        const cy = clamp(b.pos.y, d.pos.y + 0.2, d.pos.y + 1.75);
        const dx = b.pos.x - d.pos.x, dy = b.pos.y - cy, dz = b.pos.z - d.pos.z, rr = b.radius + d.radius;
        if (dx * dx + dy * dy + dz * dz < rr * rr) {
          b.hitSet.add(d);
          if (this._hit(b, 'target', d, { point: b.pos.clone() })) return;
        }
      }
    }
  }
}
