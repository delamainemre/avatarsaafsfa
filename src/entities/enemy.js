import * as THREE from 'three';
import { Config, ELEMENTS } from '../config.js';
import { rand, clamp, dampAngle } from '../core/utils.js';
import { Dummy } from './dummy.js';
import { PlayerModel } from './playerModel.js';
import { Body } from '../physics/bodies.js';
import { Combat } from '../combat/combat.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _t = new THREE.Vector3();
const UPV = new THREE.Vector3(0, 1, 0);

// Her elementin savaş tarzı
//  min/max: tercih ettiği mesafe · cd: saldırı arası (s) · windup: saldırı öncesi uyarı süresi · dodge: mermiden kaçma olasılığı
export const PROFILES = {
  fire:  { title: 'Ateş Savaşçısı',  hp: 110, mass: 1.3, speed: 4.6, min: 7, max: 14, cd: [1.5, 2.3], windup: 0.5,  dodge: 0.35, cloth: '#5b2a22' },
  earth: { title: 'Toprak Savaşçısı', hp: 190, mass: 2.6, speed: 3.2, min: 5, max: 12, cd: [2.4, 3.2], windup: 0.8,  dodge: 0.1,  cloth: '#574631' },
  water: { title: 'Su Savaşçısı',    hp: 120, mass: 1.4, speed: 4.4, min: 5, max: 10, cd: [1.7, 2.5], windup: 0.55, dodge: 0.3,  cloth: '#24405e' },
  air:   { title: 'Hava Savaşçısı',  hp: 95,  mass: 1.0, speed: 6.4, min: 4, max: 9,  cd: [1.3, 1.9], windup: 0.4,  dodge: 0.6,  cloth: '#6b6450' },
};

let PENDING = 'fire';
let bladeGeo = null, bladeMat = null;   // _build, super() içinde çağrılır; elementi oraya böyle taşıyoruz

// Düşman bükücü. Kukla sınıfından türer: tüm bükme yetenekleri, durum etkileri (yanma, ıslaklık, donma),
// su hapsi, hortum ve nişan sistemi onlarda da aynen çalışır. Üstüne yapay zekâ ekler:
//   fark etme → mesafe koruma + yanlama → saldırı öncesi uyarı (yerde renkli halka + poz) → saldırı
//   yaklaşan mermiden yana atılarak kaçma · sersemlemiş/donmuş/havada tutulmuşken hiçbir şey yapamaz
export class Enemy extends Dummy {
  constructor(game, x, z, element, level = 1) {
    PENDING = element;
    super(game, x, z, 'enemy');
    this.isEnemy = true;
    this.P = PROFILES[element];
    this.mass = this.P.mass;
    this.maxHp = Math.round(this.P.hp * (1 + 0.08 * (level - 1)));
    this.hp = this.maxHp;
    this.level = level;
  }

  get title() { return this.P.title; }

  _build(M) {
    this.element = PENDING;
    const P = PROFILES[this.element], def = ELEMENTS.defs[this.element];
    this.root = new THREE.Group();
    this.tilt = new THREE.Group(); this.root.add(this.tilt);
    this.model = new PlayerModel(M);
    this.body = this.model.root;
    this.tilt.add(this.body);
    this.model.setAccent(def.accent);
    this.body.traverse((o) => {
      if (!o.isMesh || o.material === this.model.eyeMat || this.mats.includes(o.material)) return;
      if (o.material.color.getHexString() === 'd8c9a8') o.material.color.set(P.cloth);
      this.mats.push(o.material);
    });
    // parlayan gözler
    this.model.eyeMat.color.set('#ffffff'); this.model.eyeMat.emissive.set(def.color); this.model.eyeMat.emissiveIntensity = 3;
    this.ice = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 2.1, 12, 3), M.ice);
    this.ice.position.y = 1.0; this.ice.visible = false;
    this.root.add(this.ice);
    // saldırı uyarısı: yerde element renginde halka
    this.teleMat = new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    this.tele = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.85, 32).rotateX(-Math.PI / 2), this.teleMat);
    this.tele.position.y = 0.06;
    this.root.add(this.tele);
  }

  reset() {
    super.reset();
    this.yaw = Math.atan2(-this.pos.x, -this.pos.z);
    this.knockT = 0; this.dashT = 0; this.driving = false; this.removeT = 0;
    this.ai = { alerted: false, cd: rand(1, 2), windup: 0, kind: null, strafe: Math.random() < 0.5 ? 1 : -1, strafeT: rand(1.5, 3), dodgeCd: 0, count: 0 };
    this.anim = { vel: this.vel, onGround: true, gliding: false, dashT: 0 };
  }

  takeHit(o, game) {
    if (o.impulse && o.impulse.lengthSq() > 9) this.knockT = 0.45;
    if (!this.ai.alerted) this.ai.alerted = true;
    // vurulunca uyarı aşaması bozulabilir (sersemletme ya da güçlü vuruş)
    if (this.ai.windup > 0 && ((o.stun || 0) >= 0.5 || (o.damage || 0) >= 20)) this.cancelWindup(game);
    return super.takeHit(o, game);
  }

  die() {
    if (this.dead) return;
    const g = this.game;
    this.dead = true; this.removeT = 1.5; this.root.visible = false; this.suspended = false;
    g.fx.debris(this.center, 16, '#6e5a46', 6, 0.7);
    g.fx.dust(this.center, 18, 1.3);
    g.fx.burst(g.fx.glow, this.center, 30, { spread: 5, color: ELEMENTS.defs[this.element].color, size: 0.2, sizeEnd: 0.02, lifeMin: 0.4, lifeMax: 0.8, drag: 2 });
    g.hud.floatText(this.center, 'YENİLDİ!', '#ffe066', 1.4, 22);
    g.cam.addShake(0.3); g.sfx.crumble(1, this.center);
    g.waves?.onEnemyDeath(this);
  }

  update(dt) {
    if (this.dead) { this.removeT -= dt; return; }
    this.think(dt);
    super.update(dt);
    if (this.dead) return;
    this.anim.onGround = this.onGround; this.anim.dashT = this.dashT;
    this.model.update(dt, this.anim, 0);
    this.body.rotation.y = this.yaw;
  }

  // ---------------- Yapay zekâ ----------------
  think(dt) {
    const g = this.game, p = g.player, S = this.status, A = this.ai, P = this.P;
    this.knockT -= dt; this.dashT -= dt; A.cd -= dt; A.dodgeCd -= dt;
    this.driving = false;
    const disabled = S.stun > 0 || S.frozen > 0 || this.suspended;
    if (disabled && A.windup > 0) this.cancelWindup(g);
    this.teleMat.opacity = Math.max(0, this.teleMat.opacity - dt * 3);
    if (disabled || this.knockT > 0 || this.dashT > 0 || !this.onGround) return;

    const dx = p.pos.x - this.pos.x, dz = p.pos.z - this.pos.z, dist = Math.hypot(dx, dz) || 1e-3;
    if (p.dead || dist > 50) { this.drive(0, 0, dt); return; }
    if (!A.alerted && dist < 30) A.alerted = true;
    if (!A.alerted) { this.drive(0, 0, dt); return; }
    if (!A.seen) { A.seen = true; g.hud.floatText(_v.copy(this.center).setY(this.center.y + 1.2), '!', ELEMENTS.defs[this.element].color, 0.8, 30); }

    this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 10, dt);
    const fx = dx / dist, fz = dz / dist;

    // Mermiden kaçma
    if (A.dodgeCd <= 0 && A.windup <= 0) this.tryDodge();
    if (this.dashT > 0) return;

    // Saldırı
    if (A.windup > 0) {
      A.windup -= dt;
      this.telegraph(dt);
      this.drive(0, 0, dt);
      if (A.windup <= 0) this.attack(dist);
      return;
    }
    if (A.cd <= 0 && dist < P.max + 4) { this.startAttack(dist); return; }

    // Hareket: tercih edilen mesafeyi koru, yanla
    A.strafeT -= dt;
    if (A.strafeT <= 0) { A.strafe *= Math.random() < 0.6 ? -1 : 1; A.strafeT = rand(1.5, 3.2); }
    const want = dist > P.max ? 1 : dist < P.min ? -1 : 0;
    let mx = fx * want + -fz * A.strafe * (want === 0 ? 0.85 : 0.35);
    let mz = fz * want + fx * A.strafe * (want === 0 ? 0.85 : 0.35);
    const ml = Math.hypot(mx, mz) || 1;
    // göle girmekten kaçın
    _v.set(this.pos.x + (mx / ml) * 2, 0, this.pos.z + (mz / ml) * 2);
    if (g.world.isWaterAt(_v.x, _v.z) && this.element !== 'water') { A.strafe *= -1; mx = -mx; mz = -mz; }
    this.drive((mx / ml) * P.speed, (mz / ml) * P.speed, dt);
  }

  drive(vx, vz, dt) {
    const k = 1 - Math.exp(-10 * dt);
    this.vel.x += (vx - this.vel.x) * k; this.vel.z += (vz - this.vel.z) * k;
    this.driving = true;
  }

  tryDodge() {
    const g = this.game, A = this.ai;
    for (const b of g.physics.bodies) {
      if (!b.alive || b.hostile || b.kinematic) continue;
      const sp = b.vel.length();
      if (sp < 8) continue;
      _v.subVectors(this.center, b.pos);
      const d = _v.length();
      if (d > 7 || _v.dot(b.vel) / (d * sp) < 0.9) continue;
      A.dodgeCd = 1.4;
      if (Math.random() > this.P.dodge) return;
      _w.crossVectors(b.vel, UPV).setY(0).normalize().multiplyScalar(Math.random() < 0.5 ? -1 : 1);
      this.vel.set(_w.x * 13, 3.5, _w.z * 13);
      this.onGround = false; this.dashT = 0.3;
      g.fx.dust(this.pos, 8, 0.8);
      if (this.element === 'air') g.fx.wind(this.pos, _w, 12, 8);
      return;
    }
    A.dodgeCd = 0.15;
  }

  // ---------------- Saldırılar ----------------
  startAttack(dist) {
    const A = this.ai, P = this.P, g = this.game;
    const kinds = {
      fire: dist < 4.5 ? 'flame' : 'volley',
      earth: dist < 4.2 ? 'stomp' : 'rock',
      water: A.count % 3 === 2 ? 'ice' : 'stream',
      air: dist < 6.5 ? 'gust' : 'blade',
    };
    A.kind = kinds[this.element];
    A.windup = A.kind === 'stomp' ? 0.7 : P.windup;
    A.windupMax = A.windup;
    if (A.kind === 'rock') this.liftRock();
    g.sfx.tone({ f0: 300, f1: 700, dur: A.windup, type: 'triangle', gain: 0.08, pos: this.center });
  }

  cancelWindup(g) {
    const A = this.ai;
    A.windup = 0; A.cd = rand(0.8, 1.4);
    if (this.heldRock) { this.heldRock.kinematic = false; this.heldRock.gravityScale = 1; this.heldRock.data.dropped = true; this.heldRock = null; }
    g.hud.floatText(this.center, 'BOZULDU', '#ffffff', 0.7, 14);
  }

  handPoint(out, side = 1) {
    const f = _t.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    out.copy(this.pos).addScaledVector(f, 0.45); out.y += 1.38;
    out.x += f.z * 0.24 * side; out.z -= f.x * 0.24 * side;
    return out;
  }

  telegraph(dt) {
    const g = this.game, A = this.ai, k = 1 - A.windup / A.windupMax;
    const col = ELEMENTS.defs[this.element].color;
    const big = A.kind === 'stomp' ? 4.5 : 1.4;
    this.tele.scale.setScalar(big * (0.6 + 0.4 * k));
    this.teleMat.opacity = 0.35 + 0.45 * k * (0.7 + 0.3 * Math.sin(g.time * 30));
    this.model.hold(A.kind === 'stomp' ? 'stomp' : A.kind === 'gust' || A.kind === 'blade' ? 'shield' : 'charge');
    const h = this.handPoint(_v);
    if (Math.random() < 0.8) {
      if (this.element === 'fire') g.fx.fire(h, 1, 0.4 + k * 0.4);
      else if (this.element === 'water') g.fx.splash(h, 1, 0.4);
      else if (this.element === 'air') g.fx.soft.emit({ pos: h, vel: _w.set(rand(-2, 2), rand(-1, 1), rand(-2, 2)), life: 0.3, size: 0.1, sizeEnd: 0.4, color: '#ffffff', alpha: 0.4 });
    }
    if (this.heldRock) {
      _w.copy(this.pos).add(_t.set(Math.sin(this.yaw) * 0.6, 2.3 + Math.sin(g.time * 6) * 0.05, Math.cos(this.yaw) * 0.6));
      this.heldRock.pos.lerp(_w, 1 - Math.exp(-8 * dt));
    }
  }

  // Oyuncunun ileride olacağı yeri kısmen tahmin et (+ biraz hata)
  predict(out, from, speed) {
    const p = this.game.player;
    out.copy(p.pos); out.y += 1.0;
    const T = out.distanceTo(from) / speed;
    out.addScaledVector(p.vel, T * 0.55);
    out.x += rand(-0.6, 0.6); out.z += rand(-0.6, 0.6);
    return out;
  }

  // Yerçekimini telafi eden fırlatma hızı (oyuncunun ballisticVel'inin düşman sürümü)
  launchVel(from, to, speed, gs) {
    const v = new THREE.Vector3().subVectors(to, from);
    const T = v.length() / speed;
    v.normalize().multiplyScalar(speed);
    v.y += 0.5 * Config.physics.gravity * gs * T;
    return v;
  }

  attack(dist) {
    const g = this.game, A = this.ai, p = g.player;
    A.cd = rand(...this.P.cd); A.count++;
    this.teleMat.opacity = 0;
    const h = this.handPoint(new THREE.Vector3());
    switch (A.kind) {
      case 'volley': {
        this.model.play('push', 0.35);
        const to = this.predict(new THREE.Vector3(), h, 26);
        for (const off of [-0.07, 0, 0.07]) {
          const vel = this.launchVel(h, to, 26, 0.1).applyAxisAngle(UPV, off);
          this.shoot('fire', h, vel, { dmg: 5, burn: 2, gs: 0.1 });
        }
        g.fx.flash(h, '#ff9a40', 30, 0.1, 8); g.sfx.fireball(1, h);
        break;
      }
      case 'flame': {
        this.model.play('push', 0.4);
        _w.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        for (let i = 0; i < 40; i++) g.fx.glow.emit({ pos: h, vel: _v.copy(_w).multiplyScalar(rand(10, 15)).add(_t.set(rand(-2, 2), rand(-1.5, 1.5), rand(-2, 2))), life: rand(0.3, 0.45), size: 0.12, sizeEnd: 1.2, color: '#ffc966', colorEnd: '#e8340c', drag: 1.3, alpha: 0.45 });
        _v.subVectors(p.pos, this.pos).setY(0);
        if (_v.length() < 5.5 && _v.normalize().dot(_w) > 0.6) p.takeHit({ damage: 12, burn: 3, element: 'fire', impulse: _w.clone().multiplyScalar(6).setY(2) });
        g.fx.flash(h, '#ff8030', 60, 0.2); g.sfx.flame(h); g.sfx.fireball(1.3, h);
        break;
      }
      case 'rock': {
        const b = this.heldRock; this.heldRock = null;
        if (!b || !b.alive) break;
        this.model.play('throw', 0.35);
        const to = this.predict(new THREE.Vector3(), b.pos, 24);
        b.kinematic = false; b.gravityScale = 0.55; b.hostile = true;
        b.vel.copy(this.launchVel(b.pos, to, 24, 0.55));
        b.spin.set(rand(-6, 6), rand(-6, 6), rand(-6, 6));
        g.sfx.whoosh(1.2, b.pos); g.cam.addShake(0.05);
        break;
      }
      case 'stomp': {
        this.model.play('stomp', 0.45);
        const c = this.pos;
        g.fx.ring(_v.copy(c).setY(c.y + 0.1), UPV, 0.5, 5, 0.4, '#c8a878', 0.7);
        g.fx.dust(c, 24, 1.4); g.fx.debris(c, 10, '#6e5540', 6);
        g.world.terrain.deform(c.x, c.z, 2, -0.2);
        g.sfx.thud(1.3, c); g.cam.addShake(0.25);
        if (p.pos.distanceTo(c) < 4.8 && p.pos.y - c.y < 1.2) {
          _w.subVectors(p.pos, c).setY(0).normalize();
          p.takeHit({ damage: 14, element: 'earth', impulse: _w.multiplyScalar(9).setY(9) });
        }
        break;
      }
      case 'stream': {
        this.model.play('whip', 0.4);
        const to = this.predict(new THREE.Vector3(), h, 30);
        for (let i = 0; i < 3; i++) {
          const vel = this.launchVel(h, to, 30, 0.25).add(_v.set(rand(-0.8, 0.8), rand(-0.4, 0.4), rand(-0.8, 0.8)));
          this.shoot('water', h.clone().addScaledVector(vel, -0.02 * i), vel, { dmg: 5, wet: 6, gs: 0.25, delay: i });
        }
        g.fx.splash(h, 10, 0.8); g.sfx.splash(0.8, h);
        break;
      }
      case 'ice': {
        this.model.play('push', 0.3);
        const to = this.predict(new THREE.Vector3(), h, 38);
        for (const off of [-0.05, 0, 0.05]) this.shoot('ice', h, this.launchVel(h, to, 38, 0.25).applyAxisAngle(UPV, off), { dmg: 6, freeze: 1.8, gs: 0.25 });
        g.sfx.ice(h);
        break;
      }
      case 'gust': {
        this.model.play('push', 0.35);
        _w.subVectors(p.center(), h).normalize();
        g.fx.wind(h, _w, 40, 18);
        for (let i = 0; i < 3; i++) g.fx.ring(_v.copy(h).addScaledVector(_w, 0.6 + i * 0.5), _w, 0.25 + i * 0.15, 2 + i * 0.6, 0.35, '#f2f9ff', 0.4, _w.clone().multiplyScalar(18 - i * 4));
        _v.subVectors(p.pos, this.pos).setY(0);
        const fw = _t.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        if (_v.length() < 9 && _v.normalize().dot(fw) > 0.6) p.takeHit({ damage: 6, element: 'air', impulse: _v.clone().multiplyScalar(17).setY(5) });
        g.sfx.whoosh(1.1, h);
        break;
      }
      case 'blade': {
        this.model.play('punchR', 0.3);
        const to = this.predict(new THREE.Vector3(), h, 34);
        this.shoot('blade', h, this.launchVel(h, to, 34, 0), { dmg: 9, gs: 0 });
        g.sfx.whoosh(0.9, h);
        break;
      }
    }
  }

  liftRock() {
    const g = this.game;
    const f = _t.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const x = this.pos.x + f.x * 1.6, z = this.pos.z + f.z * 1.6;
    const gy = g.world.terrain.getHeight(x, z);
    g.world.terrain.deform(x, z, 1.4, -0.6);
    const mesh = new THREE.Mesh(g.kits.earth.geos[Math.floor(Math.random() * 4)], g.mats.rockVC);
    mesh.scale.setScalar(0.7); mesh.castShadow = true;
    const b = this.shoot('rock', new THREE.Vector3(x, gy - 0.4, z), new THREE.Vector3(), { dmg: 16, mesh, radius: 0.6, gs: 0.55, kinematic: true, hostile: false });
    this.heldRock = b;
    g.fx.dust(_v.set(x, gy, z), 14, 1.1); g.fx.debris(_v, 8, '#5e4430', 5);
    g.sfx.rumble(0.4, 0.8, _v); g.sfx.crack(0.7, _v);
  }

  // Düşman mermisi: oyuncuya çarpar. Rüzgârla saptırılırsa düşmanlara çarpar (hasar ×2).
  shoot(kind, from, vel, o) {
    const g = this.game, el = { fire: 'fire', water: 'water', ice: 'ice', rock: 'earth', blade: 'air' }[kind];
    let mesh = o.mesh;
    if (!mesh) {
      if (kind === 'fire') { mesh = new THREE.Mesh(g.kits.fire.ballGeo, g.mats.fireCore); mesh.scale.setScalar(0.2); }
      else if (kind === 'water') { mesh = new THREE.Mesh(g.kits.water.dropGeo, g.mats.water); mesh.scale.setScalar(0.16); }
      else if (kind === 'ice') { mesh = new THREE.Mesh(g.kits.water.shardGeo, g.mats.ice); }
      else if (kind === 'blade') {
        bladeGeo ??= new THREE.TorusGeometry(0.45, 0.04, 6, 24, Math.PI);
        bladeMat ??= new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
        mesh = new THREE.Mesh(bladeGeo, bladeMat);
      }
    }
    const body = new Body({
      kind, element: el, pos: from.clone(), vel, radius: o.radius ?? (kind === 'blade' ? 0.45 : 0.25), gravityScale: o.gs ?? 0,
      life: o.kinematic ? Infinity : 2.5, interacts: true, hostile: o.hostile ?? true, owner: this, mesh, kinematic: o.kinematic ?? false,
      spin: kind === 'rock' ? new THREE.Vector3() : null, data: { dmg: o.dmg },
      onUpdate: (b) => {
        if (kind === 'fire') g.fx.glow.emit({ pos: b.pos, vel: _w.set(rand(-1, 1), rand(0, 2), rand(-1, 1)), life: 0.25, size: 0.6 * (b.data.scale || 1), sizeEnd: 0.05, color: '#ffe7a0', colorEnd: '#ff3a0a' });
        else if (kind === 'water' && Math.random() < 0.6) g.fx.soft.emit({ pos: b.pos, life: 0.3, size: 0.12, sizeEnd: 0.05, color: '#cfeeff', alpha: 0.7 });
        else if (kind === 'ice' || kind === 'blade') { b.mesh.lookAt(_w.copy(b.pos).add(b.vel)); if (kind === 'blade') g.fx.soft.emit({ pos: b.pos, life: 0.25, size: 0.3, sizeEnd: 0.8, color: '#ffffff', alpha: 0.2 }); }
        else if (kind === 'rock' && !b.kinematic && b.vel.length() > 10 && Math.random() < 0.5) g.fx.soft.emit({ pos: b.pos, life: 0.4, size: 0.3, sizeEnd: 0.8, color: '#9c8a70', alpha: 0.3, drag: 2 });
        if (b.data.dropped && b.onGround) g.physics.destroy(b);
      },
      onHit: (type, other, info) => {
        if (b_kinematicSkip(body)) return;
        const dmg = body.data.dmg;
        const impulse = body.vel.clone().setY(0).setLength(kind === 'rock' ? 10 : kind === 'blade' ? 8 : 3).setY(kind === 'rock' ? 5 : 1.5);
        if (type === 'player') {
          other.takeHit({ damage: dmg, element: el, burn: o.burn, wet: o.wet, freeze: o.freeze, impulse, point: info.point });
          this.impact(kind, body.pos);
          return 'destroy';
        }
        if (type === 'target') {   // saptırılmış mermi düşmana döndü
          Combat.hit(g, other, { damage: dmg * 2, element: el, burn: o.burn, wet: o.wet, freeze: o.freeze, impulse, stun: 0.6, point: info.point, hitstop: 0.05, shake: 0.15 });
          this.impact(kind, body.pos);
          return 'destroy';
        }
        if (type === 'water') { if (kind === 'fire') g.fx.steam(body.pos, 10); if (kind === 'rock') g.fx.splash(body.pos, 20, 1.2); return 'destroy'; }
        if (type === 'wall') other.damage(kind === 'rock' ? 25 : 4);
        if (type === 'terrain' && kind === 'rock' && !body.data.dropped) g.world.terrain.deform(info.point.x, info.point.z, 1.2, -0.3);
        if (body.data.dropped) return;
        this.impact(kind, body.pos);
        return 'destroy';
      },
    });
    g.physics.add(body);
    return body;
  }

  impact(kind, p) {
    const g = this.game;
    if (kind === 'fire') { g.fx.fire(p, 12, 0.7); g.fx.smoke(p, 2, 0.5); }
    else if (kind === 'water') g.fx.splash(p, 10, 0.8);
    else if (kind === 'ice') { g.fx.debris(p, 4, '#d6f2ff', 3, 0.35); g.sfx.ice(p); }
    else if (kind === 'rock') { g.fx.debris(p, 14, '#6e5a46', 6, 1); g.fx.dust(p, 14, 1.2); g.sfx.thud(1, p); g.cam.addShake(0.2); }
    else if (kind === 'blade') g.fx.wind(p, UPV, 12, 6);
  }
}

// Elde tutulan (henüz atılmamış) kaya hiçbir şeye "çarpmaz"
function b_kinematicSkip(b) { return b.kinematic; }
