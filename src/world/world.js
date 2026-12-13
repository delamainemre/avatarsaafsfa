import * as THREE from 'three';
import { Config } from '../config.js';
import { Terrain } from './terrain.js';
import { Environment } from './environment.js';
import { circleVsWall, insideWall2D } from '../physics/collide.js';

// Dünya: arazi + doğa + oyun sırasında oluşan yapılar (toprak duvarları, sütunlar).
// Oyuncu/kukla/cisimler zemini ve engelleri buradan sorgular.
export class World {
  constructor(game) {
    this.game = game;
    this.terrain = new Terrain(game);
    this.env = new Environment(game, this.terrain);
    this.walls = [];
    this.pillars = [];
    this.effects = [];   // zamanlı yapılar (diken hattı)
    this.cylinders = this.env.colliders.slice();
    this._hit = new THREE.Vector3();
  }

  addWall(w) {
    this.walls.push(w);
    const alive = this.walls.filter((x) => x.alive && x.state !== 'sinking');
    if (alive.length > 4) alive[0].sink();
  }

  addPillar(p) { this.pillars.push(p); }
  addEffect(e) { this.effects.push(e); }

  // y'ye göre "üstüne basılabilir" en yüksek zemin (arazi, duvar tepesi, sütun/kaya tepesi)
  groundHeight(x, z, y = Infinity) {
    let h = this.terrain.getHeight(x, z);
    for (const w of this.walls) {
      if (!w.solid) continue;
      const top = w.top;
      if (top > h && y >= top - 0.6 && insideWall2D(w, x, z, 0.1)) h = top;
    }
    for (const c of this.cylinders) {
      const top = c.top;
      if (top > h && y >= top - 0.6 && Math.hypot(x - c.x, z - c.z) < c.r) h = top;
    }
    return h;
  }

  // Daireyi duvar ve silindirlerden dışarı it. Son çarpma normalini döndürür (yoksa null).
  pushCircle(pos, r, height) {
    let hit = null;
    for (const w of this.walls) {
      if (!w.solid || pos.y >= w.top - 0.25 || pos.y + height < w.bottom) continue;
      const push = circleVsWall(pos.x, pos.z, r, w);
      if (push) {
        pos.x += push[0]; pos.z += push[1];
        const l = Math.hypot(push[0], push[1]) || 1;
        hit = this._hit.set(push[0] / l, 0, push[1] / l);
      }
    }
    for (const c of this.cylinders) {
      if (pos.y >= c.top - 0.25 || pos.y + height < c.bottom) continue;
      const dx = pos.x - c.x, dz = pos.z - c.z, rr = c.r + r, d2 = dx * dx + dz * dz;
      if (d2 < rr * rr) {
        const d = Math.sqrt(d2) || 1e-4;
        pos.x = c.x + (dx / d) * rr; pos.z = c.z + (dz / d) * rr;
        hit = this._hit.set(dx / d, 0, dz / d);
      }
    }
    return hit;
  }

  pondDistance(p) { const P = Config.world.pond; return Math.hypot(p.x - P.x, p.z - P.z) - P.r; }
  nearestWater(p, out) {
    const P = Config.world.pond, dx = p.x - P.x, dz = p.z - P.z, d = Math.hypot(dx, dz) || 1;
    const r = Math.min(d, P.r - 1.5);
    return out.set(P.x + (dx / d) * r, Config.world.waterLevel, P.z + (dz / d) * r);
  }
  isWaterAt(x, z) { return this.terrain.getHeight(x, z) < Config.world.waterLevel - 0.05 && this.pondDistance({ x, z }) < 2; }
  isInWater(p) { return p.y < Config.world.waterLevel && this.isWaterAt(p.x, p.z); }

  update(dt) {
    for (const w of this.walls) w.update(dt);
    for (const p of this.pillars) p.update(dt);
    for (const e of this.effects) e.update(dt);
    this.effects = this.effects.filter((e) => e.alive);
    this.walls = this.walls.filter((w) => w.alive);
    this.pillars = this.pillars.filter((p) => p.alive);
    this.cylinders = this.env.colliders.concat(this.pillars);
    this.env.update(dt);
  }

  clearStructures() {
    for (const w of this.walls) w.remove();
    for (const p of this.pillars) { p.alive = false; p.mesh.removeFromParent(); }
    for (const e of this.effects) e.remove?.();
    this.walls = []; this.pillars = []; this.effects = [];
  }
}
