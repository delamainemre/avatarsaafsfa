import * as THREE from 'three';
import { Config } from '../config.js';
import { clamp, dampAngle, rand } from '../core/utils.js';
import { PlayerModel } from './playerModel.js';

const _f = new THREE.Vector3(), _t = new THREE.Vector3();

// Oyuncu: kameraya göre hareket, koşma, zıplama (coyote + buffer), atılma altyapısı, çi ve su kaynakları.
// Element yetenekleri kitlerde yaşar; kit, oyuncunun dash/glide/onLand kancalarını kullanır.
export class Player {
  constructor(game) {
    this.game = game;
    const C = Config.player;
    this.radius = C.radius; this.height = C.height;
    this.model = new PlayerModel(game.mats);
    game.scene.add(this.model.root);
    this.spawn = new THREE.Vector3(0, 0, 4);
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.wish = new THREE.Vector3();
    this.chi = C.maxChi; this.water = 60; this.regenDelay = 0;
    this._c = new THREE.Vector3(); this._t = new THREE.Vector3();
    this.maxHp = 100; this.hp = 100; this.dead = false; this.deadT = 0; this.hurtT = 0; this.invulnT = 0;
    this.status = { burn: 0, wet: 0, frozen: 0 }; this.burnAcc = 0;
    this.respawn();
  }

  respawn(full = false) {
    if (full) { this.hp = this.maxHp; this.dead = false; this.status = { burn: 0, wet: 0, frozen: 0 }; this.model.root.visible = true; this.invulnT = 2; this.chi = Config.player.maxChi; }
    this.pos.copy(this.spawn); this.pos.y = this.game.world.groundHeight(this.pos.x, this.pos.z);
    this.vel.set(0, 0, 0);
    this.onGround = true; this.coyote = 0; this.jumpBuf = 0; this.jumping = false;
    this.dashT = 0; this.dashVel = new THREE.Vector3(); this.dashEnd = 8; this.dashKeepY = false;
    this.gliding = false; this.castFaceT = 0; this.speedMult = 1; this.gravityScale = 1;
    this.yaw = Math.PI;
  }

  // Düşman saldırısı: o = { damage, impulse, element, burn, wet, freeze, point }
  takeHit(o) {
    const g = this.game, S = this.status;
    if (this.dead || this.invulnT > 0) return 0;
    let dmg = o.damage || 0;
    if (g.avatar.active) dmg *= 0.6;
    if (g.kits.air.shieldOn) dmg *= 0.5;
    dmg = Math.round(dmg);
    if (o.wet) { if (S.burn > 0) { S.burn = 0; g.fx.steam(this.center(), 12); } S.wet = Math.max(S.wet, o.wet); }
    if (o.burn && S.wet <= 0) S.burn = Math.max(S.burn, o.burn);
    if (o.freeze && S.wet > 0) { if (S.frozen <= 0) g.hud.floatText(this.center(), 'DONDUN!', '#bfe9ff'); S.frozen = Math.max(S.frozen, o.freeze); S.wet = 0; }
    if (S.frozen > 0 && (o.element === 'earth' || o.element === 'fire')) { S.frozen = 0; g.fx.debris(this.center(), 10, '#cfefff', 5, 0.6); }
    if (o.impulse) {
      this.vel.add(o.impulse);
      if (o.impulse.y > 1) this.onGround = false;
    }
    this.hp -= dmg; this.hurtT = 5; this.invulnT = 0.12;
    g.hud.hurt(Math.min(1, dmg / 25));
    g.hud.floatText(this.center(), '-' + dmg, '#ff5a4a', 0.8, 18 + Math.min(14, dmg * 0.4));
    g.cam.addShake(Math.min(0.45, 0.1 + dmg / 60));
    g.sfx.hit(Math.min(1.4, 0.5 + dmg / 30), this.pos);
    g.fx.sparks(o.point || this.center(), o.impulse, '#ff7a6a', 8);
    if (this.hp <= 0) this.die();
    return dmg;
  }

  center() { return this._c.copy(this.pos).setY(this.pos.y + 1.1); }

  die() {
    const g = this.game;
    this.dead = true; this.deadT = 3.5; this.hp = 0;
    g.kits.air.setFlying(false);
    this.model.root.visible = false;
    g.fx.dust(this.pos, 30, 1.6); g.fx.debris(this.center(), 18, '#7a6a58', 6, 0.8);
    g.cam.addShake(0.6); g.hitstop(0.15);
    g.toast('YENİLDİN — 3 saniye içinde yeniden doğuyorsun', '#ff7a6a', 3);
    g.sfx.boom(0.8, this.pos);
  }

  forwardFlat(out) { const y = this.game.cam.yaw; return out.set(-Math.sin(y), 0, -Math.cos(y)); }

  // Bükme başlangıç noktası (göğüs önü, sağ/sol el tarafı)
  castOrigin(out, hand = 'R') {
    this.forwardFlat(_f);
    out.copy(this.pos); out.y += 1.38;
    out.addScaledVector(_f, 0.45).addScaledVector(this.game.cam.right, hand === 'R' ? 0.24 : -0.24);
    return out;
  }

  faceAim(t = 0.8) { this.castFaceT = Math.max(this.castFaceT, t); }

  spendChi(n) {
    if (this.chi < n) { this.game.hud.flash('chi'); return false; }
    this.chi -= n; this.regenDelay = Config.player.chiDelay; return true;
  }
  drainChi(n) { // sürekli yetenekler için
    this.regenDelay = Config.player.chiDelay;
    if (this.chi <= 0) return false;
    this.chi = Math.max(0, this.chi - n); return true;
  }
  spendWater(n) {
    if (this.water < n) { this.game.hud.flash('water'); this.game.toast('Su yetersiz — göle yaklaş', '#7fd3ff', 1.2); return false; }
    this.water -= n; return true;
  }

  dash(dir, speed, time, { endSpeed = 8, keepY = false } = {}) {
    this.dashVel.copy(dir).setY(0).normalize().multiplyScalar(speed);
    this.dashT = time; this.dashEnd = endSpeed; this.dashKeepY = keepY;
    if (!keepY) this.vel.y = Math.max(this.vel.y, 0);
    this.game.cam.kickFov(9);
  }

  update(dt, input) {
    const C = Config.player, g = this.game, kit = g.kit;
    if (this.dead) {
      this.deadT -= dt;
      if (this.deadT <= 0) { this.respawn(true); g.toast('Yeniden doğdun', '#ffffff', 1.2); g.fx.ring(this.pos.clone().setY(this.pos.y + 0.1), new THREE.Vector3(0, 1, 0), 0.3, 3, 0.5, '#ffffff', 0.6); }
      return;
    }
    this.updateStatus(dt);

    // İstenen yön (kameraya göre)
    const f = (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0);
    const s = (input.isDown('KeyD') ? 1 : 0) - (input.isDown('KeyA') ? 1 : 0);
    this.forwardFlat(_f);
    this.wish.set(0, 0, 0).addScaledVector(_f, f).addScaledVector(g.cam.right, s);
    if (this.wish.lengthSq() > 1) this.wish.normalize();
    const sprint = input.isDown('ShiftLeft') && f > 0;
    const maxSpeed = (sprint ? C.sprint : C.walk) * this.speedMult * (this.status.frozen > 0 ? 0.35 : 1);
    this.speedMult = 1;

    const air = g.kits.air;
    if (air.flying) { air.flyUpdate(dt, input, this); this.dashT = 0; }
    if (air.flying) { /* uçuş hareketi devraldı */ }
    else {
    if (this.dashT > 0) {
      this.dashT -= dt;
      this.vel.x = this.dashVel.x; this.vel.z = this.dashVel.z;
      if (this.dashT <= 0) {
        const hs = Math.hypot(this.vel.x, this.vel.z);
        if (hs > this.dashEnd) { this.vel.x *= this.dashEnd / hs; this.vel.z *= this.dashEnd / hs; }
      }
    } else {
      const limit = this.gliding ? Math.max(maxSpeed, 9) : maxSpeed;
      _t.copy(this.wish).multiplyScalar(limit);
      const hasInput = this.wish.lengthSq() > 0.01;
      const accel = this.onGround ? C.groundAccel : C.airAccel * (hasInput ? 1 : 0.3);
      const dvx = _t.x - this.vel.x, dvz = _t.z - this.vel.z, dl = Math.hypot(dvx, dvz), step = accel * dt;
      if (dl > step) { this.vel.x += (dvx / dl) * step; this.vel.z += (dvz / dl) * step; }
      else { this.vel.x = _t.x; this.vel.z = _t.z; }
    }

    // Zıplama
    this.coyote = this.onGround ? C.coyote : this.coyote - dt;
    this.jumpBuf = input.wasPressed('Space') ? C.jumpBuffer : this.jumpBuf - dt;
    if (this.jumpBuf > 0 && this.coyote > 0) this._jump();
    else if (input.wasPressed('Space') && !this.onGround && kit.onAirJump(this)) this.jumpBuf = 0;
    if (this.jumping && !input.isDown('Space') && this.vel.y > 0) { this.vel.y *= 0.55; this.jumping = false; }
    if (this.vel.y <= 0) this.jumping = false;

    // Yerçekimi / süzülme
    this.gliding = !this.onGround && this.dashT <= 0 && kit.wantsGlide(input, this);
    if (this.dashT <= 0 || this.dashKeepY) {
      let gr = Config.physics.gravity * this.gravityScale;
      if (this.vel.y < 0) gr *= C.fallMult;
      this.vel.y -= gr * dt;
    }
    if (this.gliding) this.vel.y = Math.max(this.vel.y, -2.2);
    this.vel.y = Math.max(this.vel.y, -45);
    }

    this.pos.addScaledVector(this.vel, dt);

    // Engeller
    const n = g.world.pushCircle(this.pos, this.radius, this.height);
    if (n) { const vn = this.vel.x * n.x + this.vel.z * n.z; if (vn < 0) { this.vel.x -= n.x * vn; this.vel.z -= n.z * vn; } }
    for (const d of g.dummies) {
      if (d.dead || Math.abs(this.pos.y - d.pos.y) > 1.6) continue;
      const dx = this.pos.x - d.pos.x, dz = this.pos.z - d.pos.z, rr = this.radius + d.radius, d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-6) { const dd = Math.sqrt(d2); this.pos.x += (dx / dd) * (rr - dd); this.pos.z += (dz / dd) * (rr - dd); }
    }

    // Zemin
    const gh = g.world.groundHeight(this.pos.x, this.pos.z, this.pos.y);
    const snap = this.onGround && this.vel.y <= 0 && this.dashT <= 0 ? 0.45 : 0;
    const was = this.onGround;
    if (this.pos.y <= gh + snap && this.vel.y <= 0) {
      const impact = -this.vel.y;
      this.pos.y = gh; this.vel.y = 0; this.onGround = true;
      if (!was) this._land(impact);
    } else {
      if (this.pos.y < gh) this.pos.y = gh; // yükselen sütun altımızdan iterse
      this.onGround = false;
    }

    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > 94) { this.pos.x *= 94 / r; this.pos.z *= 94 / r; }
    if (this.pos.y < -30) this.respawn();

    // Bakış yönü: bükerken nişana, yürürken harekete
    let target = this.yaw;
    if (this.castFaceT > 0) { this.castFaceT -= dt; target = g.cam.yaw + Math.PI; }
    else if (Math.hypot(this.vel.x, this.vel.z) > 0.6) target = Math.atan2(this.vel.x, this.vel.z);
    this.yaw = dampAngle(this.yaw, target, 14, dt);

    // Çi
    if (this.regenDelay > 0) this.regenDelay -= dt;
    else this.chi = Math.min(C.maxChi, this.chi + C.chiRegen * (g.avatar?.regenMult ?? 1) * dt);

    if (this.onGround && Math.hypot(this.vel.x, this.vel.z) > 7 && Math.random() < dt * 12) g.fx.dust(this.pos, 1, 0.5);

    this.model.root.position.copy(this.pos);
    this.model.root.rotation.y = this.yaw;
    this.model.update(dt, this, g.cam.pitch);
  }

  // Can yenilenmesi ve durum etkileri (yanma, ıslaklık, donma)
  updateStatus(dt) {
    const g = this.game, S = this.status;
    if (this.invulnT > 0) this.invulnT -= dt;
    this.hurtT -= dt;
    if (this.hurtT <= 0 && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + 5 * dt);
    if (S.wet > 0) S.wet -= dt;
    if (S.frozen > 0) { S.frozen -= dt; if (Math.random() < 0.3) g.fx.soft.emit({ pos: this.center(), vel: this._t.set(rand(-1, 1), 0.5, rand(-1, 1)), life: 0.5, size: 0.15, color: '#e0f6ff', alpha: 0.6 }); }
    if (S.burn > 0) {
      S.burn -= dt; this.burnAcc += 5 * dt; this.hurtT = 5;
      if (this.burnAcc >= 1) { const d = Math.floor(this.burnAcc); this.burnAcc -= d; this.hp -= d; g.hud.hurt(0.15); if (this.hp <= 0) { this.die(); return; } }
      if (Math.random() < 0.5) g.fx.fire(this._c.copy(this.pos).setY(this.pos.y + rand(0.4, 1.6)), 1, 0.6);
      if (g.world.isInWater(this.pos)) S.burn = 0;
    }
  }

  _jump() {
    this.vel.y = Config.player.jumpVel;
    this.jumping = true; this.coyote = 0; this.jumpBuf = 0; this.onGround = false;
    this.model.squash = 1.12;
    this.game.fx.dust(this.pos, 4, 0.6);
  }

  _land(impact) {
    this.model.squash = 1 - clamp(impact / 40, 0, 0.25);
    if (impact > 6) this.game.fx.dust(this.pos, Math.round(impact / 3), 0.7);
    if (impact > 16) this.game.cam.addShake(Math.min(0.4, impact / 60));
    this.game.kit.onLand(impact);
  }
}
