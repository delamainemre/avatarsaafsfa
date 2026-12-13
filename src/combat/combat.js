import * as THREE from 'three';
import { Config } from '../config.js';

export const HIT_COLORS = { air: '#eef7ff', earth: '#e0b77a', fire: '#ffb347', water: '#8fd8ff', ice: '#d6f2ff' };
const _v = new THREE.Vector3();

// Ortak vuruş hattı: hasar + itme + durum etkisi + hitstop + sarsıntı + kıvılcım + hasar sayısı.
// o = { damage, impulse (Vector3, m/s — kütleye bölünür), stun, element, point,
//       hitstop, shake, burn, wet, freeze, sparks }
export const Combat = {
  hit(game, target, o) {
    if (!target || target.dead) return false;
    if (game.avatar && o.damage) o = { ...o, damage: Math.round(o.damage * game.avatar.dmgMult) };
    const dealt = target.takeHit(o, game);
    if (Config.feedback.hitstop && (o.hitstop ?? 0.045) > 0) game.hitstop(o.hitstop ?? 0.045);
    game.cam.addShake(o.shake ?? 0.15);
    const p = o.point || target.center;
    const color = HIT_COLORS[o.element] || '#fff';
    game.fx.sparks(p, o.impulse, color, o.sparks ?? 10);
    if (dealt > 0) { game.hud.damageNumber(p, dealt, color); game.avatar?.addDamage(dealt); }
    game.sfx.hit(Math.min(1.5, Math.max(0.4, dealt / 25)), p);
    return true;
  },

  inSphere(game, p, r) {
    return game.dummies.filter((d) => !d.dead && d.center.distanceTo(p) < r + d.radius);
  },

  inCone(game, origin, dir, range, cosA) {
    return game.dummies.filter((d) => {
      if (d.dead) return false;
      _v.subVectors(d.center, origin);
      const len = _v.length();
      if (len > range + d.radius) return false;
      if (len < 1.3) return true;
      return _v.dot(dir) / len >= cosA;
    });
  },

  bodyInCone(b, origin, dir, range, cosA) {
    _v.subVectors(b.pos, origin);
    const len = _v.length();
    if (len > range) return false;
    if (len < 1) return true;
    return _v.dot(dir) / len >= cosA;
  },
};
