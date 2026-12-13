import * as THREE from 'three';
import { ELEMENTS } from '../config.js';
import { rand } from '../core/utils.js';
import { Combat } from '../combat/combat.js';
import { Fissure } from '../world/structures.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3();
const UPV = new THREE.Vector3(0, 1, 0);

// AVATAR — dört elementi birden kullanan mod.
// Oyun iki modda oynanır:
//   'single' : tek element seçilir, diğerlerine geçilemez
//   'avatar' : dört element serbest + Avatar Durumu (V)
// Avatar göstergesi hasar verdikçe (ve zamanla yavaşça) dolar. Doluyken V:
//   oyuncu havaya yükselir, dört elementli şok dalgası patlar (ateş halkası, su dalgası, toprak dikenleri, rüzgâr),
//   sonra DURATION saniye boyunca: hasar ×1.5, soğumalar ×2.5 hızlı, çi ×3 dolar, su her yerde dolar,
//   uçuş bedava; gözler ve vücut parlar, etrafında dört element küresi döner.
export class AvatarState {
  constructor(game) {
    this.game = game;
    this.gauge = 0; this.active = false; this.t = 0; this.DURATION = 14;
    this.orbs = new THREE.Group();
    ELEMENTS.order.forEach((id) => {
      const c = ELEMENTS.defs[id].color;
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12),
        new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.userData.color = c;
      this.orbs.add(m);
    });
    this.orbs.visible = false;
    this.light = new THREE.PointLight(0xcfe8ff, 0, 10, 2);
    game.scene.add(this.orbs, this.light);
  }

  get enabled() { return this.game.mode === 'avatar'; }
  get dmgMult() { return this.active ? 1.5 : 1; }
  get cdMult() { return this.active ? 2.5 : 1; }
  get regenMult() { return this.active ? 3 : 1; }
  get ratio() { return this.active ? 1 - this.t / this.DURATION : this.gauge / 100; }

  addDamage(n) { if (this.enabled && !this.active) this.gauge = Math.min(100, this.gauge + n * 0.7); }

  update(dt, input) {
    const g = this.game, p = g.player;
    if (!this.enabled) {
      if (this.active) this.end();
      if (input.wasPressed('KeyV')) g.toast('Avatar Durumu yalnızca Avatar modunda (Esc → mod seç)', '#e9f5ff', 1.2);
      return;
    }
    if (!this.active) this.gauge = Math.min(100, this.gauge + 1.5 * dt);
    if (input.wasPressed('KeyV')) {
      if (this.active) g.toast('Avatar Durumu zaten aktif', '#e9f5ff', 0.8);
      else if (this.gauge < 100) g.toast(`Avatar göstergesi dolmadı (%${Math.floor(this.gauge)})`, '#e9f5ff', 1);
      else this.activate();
    }
    if (!this.active) return;

    this.t += dt;
    p.water = Math.min(100, p.water + 10 * dt);
    const k = Math.min(1, this.t / 0.4) * Math.min(1, (this.DURATION - this.t) / 0.6);
    p.model.setGlow(k);
    // yörüngede dönen dört element küresi
    this.orbs.visible = true;
    this.orbs.position.copy(p.pos).y += 1.2;
    this.orbs.children.forEach((m, i) => {
      const a = g.time * 2.4 + (i / 4) * Math.PI * 2;
      m.position.set(Math.cos(a) * 1.1, Math.sin(a * 2) * 0.25, Math.sin(a) * 1.1);
      if (Math.random() < 0.5) {
        _v.copy(m.position).add(this.orbs.position);
        g.fx.glow.emit({ pos: _v, life: 0.35, size: 0.18, sizeEnd: 0.02, color: m.userData.color, alpha: 0.7 });
      }
    });
    this.light.position.copy(this.orbs.position);
    this.light.intensity = 18 * k;
    if (Math.random() < 0.4) {
      _v.copy(p.pos).add(_w.set(rand(-0.4, 0.4), rand(0.2, 1.9), rand(-0.4, 0.4)));
      g.fx.glow.emit({ pos: _v, vel: _w.set(0, 1.2, 0), life: 0.6, size: 0.25, sizeEnd: 0.02, color: '#eaf6ff', colorEnd: '#7fc8ff', alpha: 0.4 });
    }
    if (this.t >= this.DURATION) this.end();
  }

  activate() {
    const g = this.game, p = g.player, c = p.pos.clone();
    this.active = true; this.t = 0; this.gauge = 0;
    p.chi = 100; p.water = 100;
    p.vel.y = 13; p.onGround = false;
    p.model.play('spout', 0.6);
    g.toast('AVATAR DURUMU', '#ffffff', 2.2);
    g.sfx.chime(c); g.sfx.boom(1.2, c); g.sfx.wind(1.2, 1.4, c);
    g.cam.addShake(0.6); g.cam.kickFov(10); g.hitstop(0.12);

    // Dört elementli şok dalgası
    const R = 11;
    for (const d of Combat.inSphere(g, c, R)) {
      _w.subVectors(d.pos, c).setY(0).normalize();
      const f = 1 - (d.pos.distanceTo(c) / R) * 0.5;
      Combat.hit(g, d, { damage: Math.round(30 * f), impulse: _w.clone().multiplyScalar(18 * f).setY(12 * f), stun: 1.6,
        element: 'air', burn: 3, wet: 0, hitstop: 0, shake: 0 });
    }
    for (const b of g.physics.bodies) {
      if (!b.alive || b.kinematic || b.pos.distanceTo(c) > R) continue;
      _w.subVectors(b.pos, c).normalize(); b.vel.addScaledVector(_w, 18).y += 8; b.resting = false;
    }
    const base = _v.copy(c).setY(c.y + 0.2);
    g.fx.ring(base, UPV, 0.5, R, 0.55, '#ffffff', 0.8);
    g.fx.ring(base.clone().setY(base.y + 0.5), UPV, 0.5, R * 0.8, 0.6, '#ffb347', 0.6, null, true);
    g.fx.ring(base.clone().setY(base.y + 1), UPV, 0.5, R * 0.65, 0.7, '#7fd3ff', 0.6);
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      _w.set(Math.cos(a), 0, Math.sin(a));
      const pp = c.clone().addScaledVector(_w, 1.2); pp.y += 0.6;
      g.fx.fire(pp, 3, 1, _w.clone().multiplyScalar(12));
      g.fx.splash(pp, 2, 0.8, _w.clone().multiplyScalar(9));
      g.fx.wind(pp, _w, 6, 6);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.world.addEffect(new Fissure(g, c, _w.set(Math.cos(a), 0, Math.sin(a)), { length: 7, spacing: 1.2 }));
    }
    g.world.terrain.scorch(c.x, c.z, 5, 0.6);
  }

  end() {
    const g = this.game;
    this.active = false; this.orbs.visible = false; this.light.intensity = 0;
    g.player.model.setGlow(0);
    if (g.mode === 'avatar') g.toast('Avatar Durumu bitti', '#cfe8ff', 1.2);
  }
}
