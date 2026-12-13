import * as THREE from 'three';

const _m = new THREE.Vector3();

// Elementler arası etkileşimler tek yerde:
//  • Hava → uçan/yerdeki kaya: hızlanır, yön değiştirir, daha çok vurur
//  • Hava → ateş topu: büyür ve güçlenir (rüzgar ateşi besler)
//  • Ateş + buz/su → buhar, ikisi de yok olur
//  • Kaya + ateş/buz → kaya mermiyi ezer
export class Interactions {
  constructor(game) { this.game = game; }

  // Düşman mermisini geri çevir: artık oyuncunun mermisi olur ve düşmanlara çarpar
  deflect(b, dir) {
    const g = this.game, sp = Math.max(18, b.vel.length() * 1.2);
    b.hostile = false; b.owner = null; b.hitSet.clear();
    b.vel.copy(dir).normalize().multiplyScalar(sp); b.vel.y += 1.5;
    if (b.data.dmg) b.data.dmg *= 1.5;
    g.hud.floatText(b.pos, 'SAPTIRILDI!', '#e6f4ff', 0.9);
    g.fx.wind(b.pos, dir, 14, 10); g.fx.ring(b.pos, dir, 0.2, 1.4, 0.25, '#ffffff', 0.5);
    g.sfx.whoosh(1, b.pos);
  }

  airBlastBody(b, dir, f) {
    const g = this.game;
    if (b.kinematic) return;
    if (b.hostile) { this.deflect(b, dir); return; }
    if (b.kind === 'rock') {
      b.vel.addScaledVector(dir, 18 * f);
      b.vel.y += 2.5 * f;
      b.resting = false;
      b.data.boost = 1.4;
      if (b.data.state !== 'thrown') { b.data.state = 'thrown'; b.hitSet.clear(); }
      g.hud.floatText(b.pos, 'Rüzgârla hızlandı!', '#e6f4ff', 0.8);
      g.fx.wind(b.pos, dir, 12, 10);
    } else if (b.kind === 'fire') {
      if (!b.data.fed) {
        b.data.fed = true;
        b.data.dmg *= 1.7; b.data.scale *= 1.8; b.radius *= 1.6;
        b.mesh.scale.multiplyScalar(1.8);
        b.vel.multiplyScalar(1.25);
        g.fx.fire(b.pos, 24, 1.6);
        g.hud.floatText(b.pos, 'Rüzgâr ateşi büyüttü!', '#ffcf7a', 0.8);
      }
    } else if (b.kind === 'ice') {
      b.vel.addScaledVector(dir, 10 * f);
    }
  }

  bodyBody(a, b) {
    const g = this.game;
    const k = [a.kind, b.kind].sort().join('+');
    _m.addVectors(a.pos, b.pos).multiplyScalar(0.5);
    if (k === 'fire+ice') {
      g.fx.steam(_m, 24, 1.2);
      g.hud.floatText(_m, 'BUHAR!', '#ffffff', 0.7);
      g.physics.destroy(a); g.physics.destroy(b);
    } else if (k === 'fire+rock') {
      const fire = a.kind === 'fire' ? a : b;
      g.fx.sparks(_m, null, '#ffb347', 14);
      g.physics.destroy(fire);
    } else if (k === 'ice+rock') {
      const ice = a.kind === 'ice' ? a : b;
      g.fx.debris(_m, 4, '#cfefff', 3, 0.4);
      g.physics.destroy(ice);
    }
  }
}
