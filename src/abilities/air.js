import * as THREE from 'three';
import { Kit } from './kit.js';
import { Cooldown, rand, clamp } from '../core/utils.js';
import { AimPreview } from '../fx/aimPreview.js';
import { Combat } from '../combat/combat.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _a = new THREE.Vector3();
const UPV = new THREE.Vector3(0, 1, 0);

// HAVA — hafif, hızlı, itici. Hasar düşük ama kontrol ve hareket kabiliyeti en yüksek.
// Kural — MOMENTUM: ne kadar hızlı hareket ediyorsan (ve havadaysan) hava saldırıların o kadar güçlü (×1.8'e kadar).
//  Sol Tık  Rüzgâr Patlaması: koni şeklinde itme; kayaları hızlandırır, ateşi büyütür
//           Basılı tut: HORTUM — nişana ilerleyen, kuklaları ve kayaları içine çekip döndüren kasırga.
//           Ateş topu hortuma girerse ATEŞ HORTUMU olur.
//  F        Uçuş (aç/kapa): WASD + bakış yönü, Space yüksel, C alçal, Shift hızlan. Çi harcar.
//  Sağ Tık  Girdap Kalkanı (basılı): mermileri saptırır, yaklaşanı iter, düşüşü yavaşlatır
//  Q        Hava Atılması (2 hak): yerde ve havada hızlı atılma
//  E        Hava Sıçrayışı: büyük dikey sıçrama + çevreyi iten halka
//  Space    Havada: çift zıplama · basılı tut: süzülme
export class AirKit extends Kit {
  constructor(game) {
    super(game, 'air');
    this.cd = { blast: new Cooldown(0.42), dash: new Cooldown(0.3), spout: new Cooldown(4), tornado: new Cooldown(6) };
    this.momentum = 0; this.hold = -1; this.tornados = []; this.flying = false; this.windT = 0;
    this.preview = new AimPreview(game, '#eaf6ff');
    this.charges = 2; this.recharge = 0; this.airJumps = 1;
    this.shieldOn = false;
    this.shield = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(1.45 - i * 0.12, 0.018, 6, 64),
        new THREE.MeshBasicMaterial({ color: '#eaf6ff', transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.rotation.set(rand(0, 3), rand(0, 3), 0);
      this.shield.add(m);
    }
    this.shield.visible = false;
    game.scene.add(this.shield);
  }

  get slots() {
    return [
      { key: 'Sol Tık', name: 'Rüzgâr Patlaması', cd: this.cd.blast },
      { key: 'Sağ Tık', name: 'Girdap Kalkanı', active: () => this.shieldOn },
      { key: 'Q', name: () => `Atılma ×${this.charges}`, cd: this.cd.dash },
      { key: 'E', name: 'Hava Sıçrayışı', cd: this.cd.spout },
      { key: 'F', name: () => (this.flying ? 'Uçuşu Bitir' : 'Uçuş'), active: () => this.flying },
    ];
  }

  get notes() {
    return [
      'Space havada: çift zıpla, basılı tut: süzül',
      'MOMENTUM: hızlı koşarken/uçarken ve havadayken hava saldırıları güçlenir',
      'Sol Tık basılı: hortum. İçine ateş topu at: ateş hortumu',
      'Uçuş: Space yüksel, C alçal, Shift hızlan. Avatar modunda uçarken başka element de kullanabilirsin',
    ];
  }

  get meter() { return { label: 'HIZ', value: this.momentum, color: '#dff1ff' }; }
  get power() { return 1 + 0.8 * this.momentum; }
  onReset() { for (const t of this.tornados) this.endTornado(t); this.tornados = []; }

  onUnequip() {
    this.shieldOn = false; this.shield.visible = false; this.hold = -1; this.preview.hide();
    if (this.game.mode !== 'avatar') this.setFlying(false);
  }

  update(dt, input) {
    const p = this.player;
    if (this.charges < 2) { this.recharge += dt; if (this.recharge >= 1.1) { this.charges++; this.recharge = 0; } }
    if (p.onGround) this.airJumps = 1;

    // momentum: yatay hız + havada olma bonusu
    const hs = Math.hypot(p.vel.x, p.vel.z);
    const target = clamp(hs / 15 + (p.onGround ? 0 : 0.25), 0, 1);
    this.momentum += (target - this.momentum) * (1 - Math.exp(-4 * dt));
    this.updateHold(dt, input);
    if (input.wasPressed('KeyF')) this.setFlying(!this.flying);
    this.updateShield(dt, input.mouseHeld(2));
    if (input.wasPressed('KeyQ')) this.dash();
    if (input.wasPressed('KeyE') && this.cd.spout.ready) this.spout();

    if (p.gliding) {
      for (const s of [-1, 1]) {
        _v.copy(p.pos).addScaledVector(this.game.cam.right, s * 0.8); _v.y += 1.45;
        this.game.fx.soft.emit({ pos: _v, vel: _w.set(rand(-0.5, 0.5), 1.5, rand(-0.5, 0.5)), life: 0.5, size: 0.12, sizeEnd: 0.6, color: '#ffffff', alpha: 0.35 });
      }
    }
    if (p.dashT > 0 && this.dashing) this.game.fx.wind(_v.copy(p.pos).setY(p.pos.y + 1), p.dashVel.clone().normalize().negate(), 3, 4);
    else this.dashing = false;
  }

  blast() {
    const g = this.game, p = this.player;
    if (!p.spendChi(12)) return;
    this.cd.blast.trigger();
    const o = p.castOrigin(this._o), dir = g.aimDir(o, this._d);
    p.model.play('push', 0.35); p.faceAim();
    const range = 12 + 4 * this.momentum, cosA = Math.cos(0.55), pw = this.power;
    g.sfx.whoosh(0.8 + this.momentum * 0.6, o);

    for (const d of Combat.inCone(g, o, dir, range, cosA)) {
      const f = 1 - 0.55 * Math.min(1, d.center.distanceTo(o) / range);
      const imp = dir.clone().multiplyScalar(26 * f * pw); imp.y += 6 * f;
      Combat.hit(g, d, { damage: Math.round(7 * f * pw), impulse: imp, stun: 0.4, element: 'air', hitstop: 0.035, shake: 0.1 });
    }
    for (const b of g.physics.bodies) {
      if (b.alive && Combat.bodyInCone(b, o, dir, range + 2, cosA)) g.interactions.airBlastBody(b, dir, pw);
    }
    // Yere çarpan rüzgâr toz kaldırır
    for (let t = 2; t <= range; t += 2) {
      _v.copy(o).addScaledVector(dir, t);
      const h = g.world.terrain.getHeight(_v.x, _v.z);
      if (_v.y - h < 1.6) { _v.y = h + 0.2; g.fx.dust(_v, 3, 0.8); }
    }
    for (let i = 0; i < 3; i++) {
      _v.copy(o).addScaledVector(dir, 0.6 + i * 0.45);
      g.fx.ring(_v, dir, 0.25 + i * 0.15, 2.2 + i * 0.6, 0.35 + i * 0.07, '#f2f9ff', 0.4, dir.clone().multiplyScalar(20 - i * 4));
    }
    g.fx.wind(o, dir, 45, 20);
    g.cam.addShake(0.06);
    if (!p.onGround) p.vel.addScaledVector(dir, -3.5); // havada geri tepme
  }

  updateShield(dt, want) {
    const g = this.game, p = this.player;
    if (want && !this.shieldOn && p.chi >= 10) { this.shieldOn = true; g.fx.ring(_v.copy(p.pos).setY(p.pos.y + 1), UPV, 0.5, 2.4, 0.3, '#ffffff', 0.5); }
    if (this.shieldOn && (!want || !p.drainChi(16 * dt))) this.shieldOn = false;
    this.shield.visible = this.shieldOn;
    if (!this.shieldOn) return;

    p.model.hold('shield');
    p.speedMult = 0.7;
    if (p.vel.y < -4) p.vel.y = -4;
    const c = _v.copy(p.pos); c.y += 1;
    this.shield.position.copy(c);
    this.shield.children.forEach((m, i) => { m.rotation.x += dt * (3 + i); m.rotation.y += dt * (2 - i * 0.7); });
    for (let i = 0; i < 3; i++) {
      const a = rand(0, Math.PI * 2), y = rand(-0.9, 0.9);
      const pp = _w.set(Math.cos(a) * 1.5, y, Math.sin(a) * 1.5).add(c);
      g.fx.soft.emit({ pos: pp, vel: new THREE.Vector3(-Math.sin(a) * 6, 0.5, Math.cos(a) * 6), life: 0.35, size: 0.15, sizeEnd: 0.5, color: '#ffffff', alpha: 0.3, drag: 1 });
    }
    // Yakındakini it, mermileri saptır
    for (const d of g.dummies) {
      if (d.dead) continue;
      const dx = d.center.x - c.x, dz = d.center.z - c.z, dist = Math.hypot(dx, dz);
      if (dist < 2.3 && dist > 1e-3) d.addVelocity(_w.set((dx / dist) * 30 * dt, 4 * dt, (dz / dist) * 30 * dt));
    }
    for (const b of g.physics.bodies) {
      if (!b.alive || b.kinematic) continue;
      const rel = _w.subVectors(b.pos, c), dist = rel.length();
      if (dist < 2.6 && b.vel.dot(rel) < 0) {
        rel.normalize();
        if (b.hostile) { g.interactions.deflect(b, rel.clone().lerp(g.cam.look, 0.7).normalize()); continue; }
        b.vel.reflect(rel).multiplyScalar(0.85).addScaledVector(rel, 4);
        b.hitSet.clear();
        g.fx.wind(b.pos, rel, 8, 6);
      }
    }
  }

  dash() {
    const g = this.game, p = this.player;
    if (this.charges <= 0 || !this.cd.dash.ready || !p.spendChi(8)) return;
    this.charges--; this.cd.dash.trigger();
    const dir = p.wish.lengthSq() > 0.01 ? p.wish.clone() : p.forwardFlat(new THREE.Vector3());
    p.dash(dir, 24, 0.17, { endSpeed: 10 });
    this.dashing = true;
    g.fx.ring(_v.copy(p.pos).setY(p.pos.y + 1), dir, 0.4, 1.6, 0.25, '#ffffff', 0.45);
    g.sfx.whoosh(0.9, p.pos);
    g.fx.wind(p.pos, dir.clone().negate(), 20, 6);
  }

  onAirJump(p) {
    if (this.airJumps <= 0 || !p.spendChi(8)) return false;
    this.airJumps--;
    p.vel.y = 8.8; p.model.squash = 1.1;
    const g = this.game;
    g.fx.ring(_v.copy(p.pos), UPV, 0.3, 1.8, 0.3, '#ffffff', 0.5);
    g.fx.wind(p.pos, new THREE.Vector3(0, -1, 0), 18, 6);
    return true;
  }

  wantsGlide(input, p) { return input.isDown('Space') && p.vel.y < 0; }

  spout() {
    const g = this.game, p = this.player;
    if (!p.spendChi(30)) return;
    this.cd.spout.trigger();
    p.vel.y = 15; p.onGround = false; p.model.play('spout', 0.5);
    const c = p.pos.clone();
    for (const d of Combat.inSphere(g, c, 4.5)) {
      _w.subVectors(d.pos, c).setY(0).normalize();
      Combat.hit(g, d, { damage: 6, impulse: _w.clone().multiplyScalar(12).setY(6), stun: 0.6, element: 'air', hitstop: 0.03, shake: 0 });
    }
    for (let i = 0; i < 2; i++) g.fx.ring(_v.copy(c).setY(c.y + 0.15 + i * 0.3), UPV, 0.5, 5 + i * 1.5, 0.45, '#ffffff', 0.55);
    g.fx.wind(c, UPV, 40, 14);
    g.fx.dust(c, 24, 1.6);
    g.cam.addShake(0.2); g.cam.kickFov(6);
    g.sfx.wind(0.6, 1.3, c);
  }

  tick(dt) {
    for (const t of this.tornados) this.updateTornado(t, dt);
    this.tornados = this.tornados.filter((t) => t.alive);
  }

  // ---- Sol Tık: kısa bas = patlama, basılı tut = hortum ----
  updateHold(dt, input) {
    const g = this.game, p = this.player;
    if (input.mouseClicked(0) && !this.shieldOn && this.hold < 0) this.hold = 0;
    if (this.hold < 0) return;
    this.hold += dt;
    const c = clamp((this.hold - 0.25) / 1.0, 0, 1);
    if (this.hold > 0.25) {
      if (!this.cd.tornado.ready) { this.hold = -1; g.toast('Hortum hazır değil', '#e9f5ff', 0.7); return; }
      p.model.hold('charge'); p.faceAim(0.3); p.speedMult = 0.7;
      const hc = p.castOrigin(_v, 'R');
      for (let i = 0; i < 2; i++) {
        const a = rand(0, 6.28), r = 0.5 + c * 0.6;
        g.fx.soft.emit({ pos: _w.set(Math.cos(a) * r, rand(-0.3, 0.3), Math.sin(a) * r).add(hc), vel: new THREE.Vector3(-Math.sin(a) * 6, 1, Math.cos(a) * 6), life: 0.3, size: 0.1, sizeEnd: 0.4, color: '#ffffff', alpha: 0.35 });
      }
      this.preview.update(hc, 1, 0, { arc: false, ground: true, size: 2 + c * 3 });
    }
    if (!input.mouseHeld(0)) {
      this.preview.hide();
      if (this.hold <= 0.25) { if (this.cd.blast.ready) this.blast(); }
      else this.spawnTornado(c);
      this.hold = -1;
    }
  }

  // ---- Hortum ----
  spawnTornado(c) {
    const g = this.game, p = this.player;
    if (!p.spendChi(25 + 15 * c)) return;
    this.cd.tornado.trigger();
    const start = p.pos.clone().addScaledVector(p.forwardFlat(_v), 2);
    const target = g.aim.point.clone();
    const t = { pos: start, target, t: 0, life: 3 + 2.5 * c, r: 2.2 + 1.6 * c, h: 5 + 3 * c, c, pw: this.power,
      caught: new Map(), fire: false, alive: true, tick: 0, sndT: 0 };
    this.tornados.push(t);
    p.model.play('push', 0.45); p.faceAim();
    g.fx.dust(start, 20, 1.4); g.cam.addShake(0.15);
    g.sfx.wind(1.2, 1.2, start);
  }

  updateTornado(t, dt) {
    const g = this.game, ter = g.world.terrain;
    t.t += dt;
    const fade = Math.min(1, t.t / 0.3) * Math.min(1, (t.life - t.t) / 0.4);
    // nişana doğru ilerle, varınca hafifçe gezin
    _v.subVectors(t.target, t.pos).setY(0);
    const dist = _v.length();
    if (dist > 0.5) t.pos.addScaledVector(_v.normalize(), Math.min(dist, 9 * dt));
    else { t.pos.x += Math.sin(t.t * 1.7) * 2 * dt; t.pos.z += Math.cos(t.t * 1.3) * 2 * dt; }
    t.pos.y = ter.getHeight(t.pos.x, t.pos.z);
    if (g.world.isWaterAt(t.pos.x, t.pos.z)) t.water = true;

    // görsel: spiral parçacıklar
    const col = t.fire ? '#ffb070' : t.water ? '#cfeeff' : '#c9ced4';
    for (let i = 0; i < 20 * fade; i++) {
      const y = rand(0, t.h), rr = (0.4 + (y / t.h) * t.r) * rand(0.8, 1.1), a = rand(0, 6.28);
      _w.set(Math.cos(a) * rr, y, Math.sin(a) * rr).add(t.pos);
      const vel = new THREE.Vector3(-Math.sin(a) * 9, 2.5, Math.cos(a) * 9);
      if (t.fire && Math.random() < 0.5) g.fx.glow.emit({ pos: _w, vel, life: 0.35, size: 0.4, sizeEnd: 0.05, color: '#ffd27a', colorEnd: '#ff3a0a', alpha: 0.7 });
      else g.fx.soft.emit({ pos: _w, vel, life: 0.45, size: 0.35, sizeEnd: 1.1, color: col, colorEnd: '#9aa0a6', alpha: 0.45 * fade, drag: 0.5 });
    }
    if (Math.random() < 0.5) g.fx.dust(t.pos, 1, 1);
    if (t.water && Math.random() < 0.5) g.fx.splash(t.pos, 2, 0.8, new THREE.Vector3(0, 6, 0));
    t.sndT -= dt; if (t.sndT <= 0) { t.sndT = 0.45; g.sfx.wind(0.6, 0.7 * fade, t.pos); }

    // kuklaları içine çek
    const R = t.r + 1.5;
    for (const d of g.dummies) {
      if (d.dead) continue;
      const dx = d.pos.x - t.pos.x, dz = d.pos.z - t.pos.z, dd = Math.hypot(dx, dz);
      if (!t.caught.has(d)) {
        if (dd < R && fade > 0.5) { t.caught.set(d, { a: Math.atan2(dz, dx), y: 0.5 }); d.suspended = true; }
        continue;
      }
      const s = t.caught.get(d);
      s.a += dt * (4 + 2 * t.c); s.y = Math.min(t.h * 0.55, s.y + dt * 2.2);
      const rr = 1 + t.c * 0.6;
      _w.set(t.pos.x + Math.cos(s.a) * rr, t.pos.y + s.y, t.pos.z + Math.sin(s.a) * rr);
      d.vel.subVectors(_w, d.pos).multiplyScalar(8);
      d.status.stun = Math.max(d.status.stun, 0.4);
      if (t.water) d.status.wet = Math.max(d.status.wet, 4);
    }
    t.tick -= dt;
    if (t.tick <= 0) {
      t.tick = 0.35;
      for (const d of t.caught.keys()) {
        if (d.dead) continue;
        Combat.hit(g, d, { damage: Math.round((2 + 1.5 * t.c) * t.pw), element: t.fire ? 'fire' : 'air', burn: t.fire ? 3 : 0, wet: t.water ? 4 : 0,
          stun: 0.4, hitstop: 0, shake: 0.02, sparks: 3 });
      }
    }
    // cisimler: kayalar döner, ateş topu hortumu tutuşturur
    for (const b of g.physics.bodies) {
      if (!b.alive || b.kinematic) continue;
      _v.subVectors(b.pos, t.pos); const hd = Math.hypot(_v.x, _v.z);
      if (hd > R || _v.y > t.h || _v.y < -1) continue;
      if (b.kind === 'fire') {
        if (!t.fire) { t.fire = true; g.toast('ATEŞ HORTUMU!', '#ffb070', 1.2); g.sfx.boom(0.6, t.pos); }
        g.physics.destroy(b); continue;
      }
      if (b.kind === 'ice') continue;
      _w.set(-_v.z, 0, _v.x).normalize().multiplyScalar(14).addScaledVector(_v.setY(0).normalize(), -4);
      b.vel.lerp(_w.setY(6), 1 - Math.exp(-5 * dt)); b.resting = false;
    }
    if (t.t >= t.life) this.endTornado(t);
  }

  endTornado(t) {
    const g = this.game;
    t.alive = false;
    for (const d of t.caught.keys()) {
      d.suspended = false;
      if (d.dead) continue;
      _w.subVectors(d.pos, t.pos).setY(0).normalize();
      d.vel.set(0, 0, 0);
      Combat.hit(g, d, { damage: Math.round(8 * t.pw), impulse: _w.clone().multiplyScalar(14).setY(8), stun: 1, element: 'air', hitstop: 0.02, shake: 0.1 });
    }
    t.caught.clear();
    g.fx.ring(_v.copy(t.pos).setY(t.pos.y + 0.2), UPV, 0.5, t.r * 2, 0.4, '#ffffff', 0.5);
    g.fx.dust(t.pos, 16, 1.4);
  }

  // ---- Uçuş ----
  setFlying(on) {
    const g = this.game, p = this.player;
    if (on === this.flying) return;
    if (on && p.chi < 10 && !g.avatar.active) { g.hud.flash('chi'); return; }
    this.flying = on;
    if (on) {
      p.vel.y = Math.max(p.vel.y, 6); p.onGround = false;
      g.fx.ring(_v.copy(p.pos).setY(p.pos.y + 0.2), UPV, 0.3, 3, 0.4, '#ffffff', 0.6);
      g.fx.wind(p.pos, new THREE.Vector3(0, -1, 0), 25, 8);
      g.fx.dust(p.pos, 12, 1.2);
      g.sfx.wind(0.8, 1.3, p.pos);
      g.toast('Uçuş: Space yüksel · C alçal · Shift hızlan', '#e9f5ff', 1.6);
    } else {
      g.sfx.whoosh(0.6, p.pos);
    }
  }

  // Oyuncu bu kare normal hareketi atlar ve bunu çağırır (hangi element seçili olursa olsun)
  flyUpdate(dt, input, p) {
    const g = this.game, cam = g.cam;
    const boost = input.isDown('ShiftLeft');
    if (!g.avatar.active && !p.drainChi((6 + (boost ? 10 : 0)) * dt)) { this.setFlying(false); g.toast('Çi bitti: uçuş sona erdi', '#e9f5ff', 1); return; }
    if (p.onGround && g.element !== 'air' && !input.isDown('Space')) { this.setFlying(false); return; }
    const f = (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0);
    const s = (input.isDown('KeyD') ? 1 : 0) - (input.isDown('KeyA') ? 1 : 0);
    const u = (input.isDown('Space') ? 1 : 0) - (input.isDown('KeyC') || input.isDown('ControlLeft') ? 1 : 0);
    const want = _w.set(0, 0, 0).addScaledVector(cam.look, f).addScaledVector(cam.right, s);
    want.y += u;
    if (want.lengthSq() > 1) want.normalize();
    want.multiplyScalar(boost ? 24 : 13);
    if (f === 0 && s === 0 && u === 0) want.y = Math.sin(g.time * 2) * 0.4; // süzülerek bekle
    p.vel.lerp(want, 1 - Math.exp(-(boost ? 3 : 5) * dt));
    p.wish.set(want.x, 0, want.z);
    p.gliding = true;
    if (p.pos.y > 60) p.vel.y = Math.min(p.vel.y, 0);
    // rüzgâr izleri
    for (const sx of [-1, 1]) {
      _v.copy(p.pos).addScaledVector(cam.right, sx * 0.25);
      g.fx.soft.emit({ pos: _v, vel: _a.set(rand(-0.5, 0.5), -3, rand(-0.5, 0.5)).addScaledVector(p.vel, -0.2), life: 0.4, size: 0.15, sizeEnd: 0.7, color: '#ffffff', alpha: 0.3 });
    }
    if (boost && Math.random() < 0.5) g.fx.wind(_v.copy(p.pos).setY(p.pos.y + 1), p.vel.clone().normalize().negate(), 2, 5);
    this.windT -= dt; if (this.windT <= 0) { this.windT = 0.5; g.sfx.wind(0.6, boost ? 0.9 : 0.45, p.pos); }
    if (boost) cam.kickFov(0.3);
  }
}
