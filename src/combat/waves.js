import * as THREE from 'three';
import { ELEMENTS } from '../config.js';
import { rand, pick } from '../core/utils.js';
import { Enemy } from '../entities/enemy.js';

const UPV = new THREE.Vector3(0, 1, 0);

// Dalga sistemi: düşmanlar dalgalar halinde arenanın kenarından gelir.
// Dalga n: min(1 + n, 7) düşman, her dalgada biraz daha dayanıklı. Dalga temizlenince kısa mola, sonra sıradaki.
// K: düşmanları aç/kapa · R: her şeyi sıfırla (dalga 1'den başlar)
export class Waves {
  constructor(game) {
    this.game = game;
    this.enabled = true;
    this.wave = 0; this.enemies = []; this.breakT = 4; this.kills = 0; this.cleared = true;
  }

  get alive() { return this.enemies.filter((e) => !e.dead).length; }

  setEnabled(on) {
    this.enabled = on;
    if (!on) this.removeAll();
    else { this.breakT = 2; this.cleared = true; }
    this.game.toast(on ? 'Düşmanlar AÇIK' : 'Düşmanlar KAPALI (serbest antrenman)', '#ffd0c0', 1.4);
  }

  reset() { this.removeAll(); this.wave = 0; this.kills = 0; this.breakT = 3; this.cleared = true; }

  removeAll() {
    const g = this.game;
    for (const e of this.enemies) {
      if (e.heldRock) g.physics.destroy(e.heldRock);
      e.root.removeFromParent();
    }
    g.dummies = g.dummies.filter((d) => !d.isEnemy);
    this.enemies = [];
  }

  onEnemyDeath() { this.kills++; }

  update(dt) {
    const g = this.game;
    // ölüleri sahneden kaldır
    for (const e of this.enemies) if (e.dead && e.removeT <= 0 && e.root.parent) e.root.removeFromParent();
    const gone = this.enemies.filter((e) => e.dead && e.removeT <= 0);
    if (gone.length) {
      this.enemies = this.enemies.filter((e) => !gone.includes(e));
      g.dummies = g.dummies.filter((d) => !gone.includes(d));
    }
    if (!this.enabled) return;
    if (this.alive === 0) {
      if (!this.cleared) {
        this.cleared = true; this.breakT = 6;
        g.toast(`DALGA ${this.wave} TEMİZLENDİ!`, '#ffe066', 2.2);
        g.sfx.chime(g.player.pos);
        g.player.hp = Math.min(g.player.maxHp, g.player.hp + 30);
      }
      this.breakT -= dt;
      if (this.breakT <= 0 && !g.player.dead) this.spawnWave();
    }
  }

  spawnWave() {
    const g = this.game, p = g.player;
    this.wave++; this.cleared = false;
    const n = Math.min(1 + this.wave, 7);
    const first = pick(ELEMENTS.order);
    for (let i = 0; i < n; i++) {
      let x = 0, z = 0;
      for (let tries = 0; tries < 20; tries++) {
        const a = rand(0, Math.PI * 2), r = rand(24, 34);
        x = p.pos.x + Math.cos(a) * r; z = p.pos.z + Math.sin(a) * r;
        if (Math.hypot(x, z) < 80 && g.world.pondDistance(new THREE.Vector3(x, 0, z)) > 3) break;
      }
      const el = this.wave === 1 ? first : ELEMENTS.order[(i + this.wave) % 4];
      const e = new Enemy(g, x, z, el, this.wave);
      e.ai.alerted = true;
      g.dummies.push(e); this.enemies.push(e);
      const c = e.pos.clone();
      g.fx.dust(c, 24, 1.4);
      g.fx.ring(c.setY(c.y + 0.1), UPV, 0.3, 3, 0.5, ELEMENTS.defs[e.element].color, 0.7);
      g.fx.burst(g.fx.glow, e.center, 20, { spread: 3, color: ELEMENTS.defs[e.element].color, size: 0.2, sizeEnd: 0.02, lifeMin: 0.4, lifeMax: 0.8, drag: 2 });
    }
    g.toast(`DALGA ${this.wave} — ${n} düşman yaklaşıyor`, '#ff9a7a', 2.4);
    g.sfx.rumble(1.2, 1.2, p.pos);
  }
}
