import * as THREE from 'three';
import { Config } from '../config.js';
import { clamp, damp, rand, approach } from '../core/utils.js';

const _v = new THREE.Vector3();
const TYPES = {
  straw: { mass: 1.0, hp: 120, r: 0.38 },
  stone: { mass: 3.5, hp: 320, r: 0.46 },
  enemy: { mass: 1.4, hp: 140, r: 0.38 },
};

// Antrenman kuklası: kütleye göre savrulur, devrilip doğrulur, durum etkileri alır:
// yanma (zamanla hasar) · ıslanma (ateşi söndürür, donmaya açık) · donma (hareketsiz, kaya/ateşle kırılır)
export class Dummy {
  constructor(game, x, z, type = 'straw') {
    this.game = game; this.type = type;
    const T = TYPES[type];
    this.mass = T.mass; this.maxHp = T.hp; this.radius = T.r;
    this.spawn = new THREE.Vector3(x, 0, z);
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.center = new THREE.Vector3();
    this.mats = [];
    this._build(game.mats);
    game.scene.add(this.root);
    this.reset();
  }

  _build(M) {
    const mat = (m) => { const c = m.clone(); this.mats.push(c); return c; };
    const mesh = (geo, m, parent, x = 0, y = 0, z = 0) => {
      const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; parent.add(o); return o;
    };
    this.root = new THREE.Group();
    this.tilt = new THREE.Group(); this.root.add(this.tilt);
    this.body = new THREE.Group(); this.tilt.add(this.body);
    this.body.rotation.y = Math.atan2(-this.spawn.x, -this.spawn.z + 4) + rand(-0.3, 0.3);
    const B = this.body;
    if (this.type === 'straw') {
      const wood = mat(M.wood), straw = mat(M.straw), burlap = mat(M.burlap), rope = mat(M.rope);
      mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.1, 18), wood, B, 0, 0.05, 0);
      mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.95, 10), wood, B, 0, 0.975, 0);
      const tg = new THREE.CylinderGeometry(0.25, 0.28, 0.74, 18, 6);
      const p = tg.attributes.position;
      for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = 1 + Math.cos((y / 0.74) * Math.PI) * 0.12; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
      tg.computeVertexNormals();
      mesh(tg, straw, B, 0, 1.22, 0);
      for (const y of [0.95, 1.5]) mesh(new THREE.TorusGeometry(0.27, 0.025, 6, 24).rotateX(Math.PI / 2), rope, B, 0, y, 0);
      mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.2, 8).rotateZ(Math.PI / 2), wood, B, 0, 1.5, 0);
      for (const s of [-1, 1]) mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.28, 10).rotateZ(Math.PI / 2), straw, B, s * 0.52, 1.5, 0);
      mesh(new THREE.SphereGeometry(0.17, 20, 16), burlap, B, 0, 1.8, 0);
      mesh(new THREE.TorusGeometry(0.09, 0.018, 8, 24), mat(M.red), B, 0, 1.3, 0.285);
    } else {
      const stone = mat(M.stone), dark = mat(M.rock);
      mesh(new THREE.CylinderGeometry(0.48, 0.55, 0.22, 10), dark, B, 0, 0.11, 0);
      mesh(new THREE.BoxGeometry(0.62, 0.95, 0.44), stone, B, 0, 0.75, 0);
      mesh(new THREE.BoxGeometry(1.0, 0.2, 0.34), stone, B, 0, 1.32, 0);
      mesh(new THREE.BoxGeometry(0.34, 0.34, 0.32), dark, B, 0, 1.6, 0);
      mesh(new THREE.TorusGeometry(0.1, 0.02, 8, 24), mat(M.red), B, 0, 0.95, 0.23);
    }
    this.ice = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 2.1, 12, 3), M.ice);
    this.ice.position.y = 1.0; this.ice.visible = false;
    this.root.add(this.ice);
  }

  reset() {
    this.suspended = false;
    this.pos.copy(this.spawn); this.pos.y = this.game.world.groundHeight(this.pos.x, this.pos.z);
    this.vel.set(0, 0, 0);
    this.hp = this.maxHp; this.dead = false; this.respawnT = 0;
    this.tx = 0; this.tz = 0; this.vtx = 0; this.vtz = 0;
    this.status = { burn: 0, wet: 0, frozen: 0, stun: 0 };
    this.flash = 0; this.hpShow = 0; this.burnTick = 0; this.burnAcc = 0;
    this.onGround = true;
    this.root.visible = true;
    this._sync();
  }

  get alive() { return !this.dead; }

  addVelocity(v) { if (this.status.frozen > 0) v = _v.copy(v).multiplyScalar(0.25); this.vel.addScaledVector(v, 1 / this.mass); }

  takeHit(o, game) {
    const S = this.status, fx = game.fx;
    let dmg = o.damage || 0;
    // Donmuş hedef: kaya veya ateş buzu kırar (bonus hasar)
    if (S.frozen > 0 && (o.element === 'earth' || o.element === 'fire')) {
      dmg = Math.round(dmg * 1.6 + 10);
      S.frozen = 0;
      fx.debris(this.center, 14, '#cfefff', 6, 0.7);
      if (o.element === 'fire') fx.steam(this.center, 20, 1.2);
      game.hud.floatText(this.center, 'BUZ KIRILDI!', '#cfefff');
    }
    if (o.wet) {
      if (S.burn > 0) { S.burn = 0; fx.steam(this.center, 18); game.hud.floatText(this.center, 'SÖNDÜ', '#e0f4ff'); }
      S.wet = Math.max(S.wet, o.wet);
    }
    if (o.burn) {
      if (S.wet > 0) { S.wet = Math.max(0, S.wet - 3); fx.steam(this.center, 12); }
      else if (S.frozen <= 0) S.burn = Math.max(S.burn, o.burn);
    }
    if (o.freeze) {
      if (S.wet > 0 || S.frozen > 0) {
        if (S.frozen <= 0) game.hud.floatText(this.center, 'DONDU!', '#bfe9ff');
        S.frozen = Math.max(S.frozen, o.freeze); S.wet = 0; S.burn = 0; this.vel.set(0, 0, 0);
      } else S.stun = Math.max(S.stun, 0.6);
    }
    this.hp -= dmg;
    if (o.impulse) {
      this.addVelocity(o.impulse);
      const k = (S.frozen > 0 ? 0.2 : 1) / this.mass;
      this.vtx += o.impulse.x * 0.45 * k; this.vtz += o.impulse.z * 0.45 * k;
    }
    S.stun = Math.max(S.stun, o.stun || 0);
    this.flash = 0.1; this.hpShow = 3;
    if (this.hp <= 0) this.die();
    return dmg;
  }

  die() {
    if (this.dead) return;
    const g = this.game;
    this.dead = true; this.respawnT = Config.dummy.respawn; this.root.visible = false;
    g.fx.debris(this.center, 22, this.type === 'straw' ? '#c9a24f' : '#8e8a82', 7, this.type === 'straw' ? 0.8 : 1.3);
    g.fx.dust(this.center, 14, 1.2);
    g.hud.floatText(this.center, 'KO!', '#ffe066', 1.4);
    g.cam.addShake(0.3);
  }

  update(dt) {
    const g = this.game, S = this.status;
    if (this.dead) {
      this.respawnT -= dt;
      if (this.respawnT <= 0) { this.reset(); g.fx.dust(this.pos, 12, 1); }
      return;
    }
    for (const k of ['wet', 'frozen', 'stun']) if (S[k] > 0) S[k] -= dt;
    if (S.burn > 0) {
      S.burn -= dt;
      this.burnAcc += 7 * dt; this.burnTick -= dt;
      if (this.burnTick <= 0) {
        this.burnTick = 0.5;
        const d = Math.round(this.burnAcc); this.burnAcc -= d;
        if (d > 0) { this.hp -= d; g.hud.damageNumber(this.center, d, '#ff9a4a', 0.8); this.hpShow = 2; }
        if (this.hp <= 0) { this.die(); return; }
      }
      _v.copy(this.pos); _v.y += rand(0.6, 1.8);
      g.fx.fire(_v, 2, 0.8, new THREE.Vector3(0, 2, 0));
      if (Math.random() < 0.3) g.fx.smoke(_v.setY(this.pos.y + 2), 1, 0.6);
    }

    // Fizik
    const frozen = S.frozen > 0;
    if (!this.suspended) this.vel.y -= Config.physics.gravity * dt;   // su hapsi / hortum taşırken yerçekimi yok
    this.pos.addScaledVector(this.vel, dt);
    const hs = Math.hypot(this.vel.x, this.vel.z);
    const n = g.world.pushCircle(this.pos, this.radius, 1.8);
    if (n) {
      const vn = this.vel.x * n.x + this.vel.z * n.z;
      if (vn < -9) { // duvara/kayaya sert çarpma
        const dmg = Math.round(-vn * 0.9);
        this.hp -= dmg; g.hud.damageNumber(this.center, dmg, '#ffd9a0'); this.hpShow = 3;
        g.cam.addShake(0.15); g.fx.dust(this.center, 8, 0.9);
        this.vel.x -= n.x * vn * 1.3; this.vel.z -= n.z * vn * 1.3;
        if (this.hp <= 0) { this.die(); return; }
      } else if (vn < 0) { this.vel.x -= n.x * vn; this.vel.z -= n.z * vn; }
    }
    const gh = g.world.groundHeight(this.pos.x, this.pos.z, this.pos.y);
    const wasGround = this.onGround;
    if (this.pos.y <= gh) {
      if (!wasGround && this.vel.y < -8) { g.fx.dust(this.pos, 8, 0.9); this.vtz += rand(-2, 2); }
      this.pos.y = gh; this.vel.y = 0; this.onGround = true;
      const fr = (frozen ? 3 : 14) * dt;
      const nh = approach(hs, 0, fr * (hs > 0 ? 1 : 0));
      if (hs > 1e-4 && !this.driving) { this.vel.x *= nh / hs; this.vel.z *= nh / hs; }
      if (frozen && hs > 3 && Math.random() < 0.4) g.fx.splash(this.pos, 1, 0.5);
    } else this.onGround = false;

    if (g.world.isInWater(_v.copy(this.pos).setY(this.pos.y + 0.3))) {
      S.wet = 5; if (S.burn > 0) { S.burn = 0; g.fx.steam(this.center, 12); }
      this.vel.multiplyScalar(Math.exp(-3 * dt));
    }
    for (const o of g.dummies) {
      if (o === this || o.dead) continue;
      const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z, rr = this.radius + o.radius, d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-6) { const d = Math.sqrt(d2), k = (rr - d) * 0.5; this.pos.x += (dx / d) * k; this.pos.z += (dz / d) * k; }
    }
    if (this.pos.y < -20) this.reset();

    // Görsel devrilme yayı
    const tgtX = this.onGround ? 0 : clamp(this.vel.x * 0.05, -1, 1), tgtZ = this.onGround ? 0 : clamp(this.vel.z * 0.05, -1, 1);
    const k = frozen ? 0.15 : 1;
    this.vtx += (-(this.tx - tgtX) * 55 - this.vtx * 5.5) * dt * k;
    this.vtz += (-(this.tz - tgtZ) * 55 - this.vtz * 5.5) * dt * k;
    this.tx = clamp(this.tx + this.vtx * dt, -1.2, 1.2);
    this.tz = clamp(this.tz + this.vtz * dt, -1.2, 1.2);

    this.flash = Math.max(0, this.flash - dt);
    if (this.hpShow > 0) this.hpShow -= dt;
    this._sync();
  }

  _sync() {
    this.root.position.copy(this.pos);
    this.tilt.rotation.set(this.tz, 0, -this.tx);
    this.center.copy(this.pos); this.center.y += 1.1;
    const S = this.status;
    this.ice.visible = S.frozen > 0;
    const t = performance.now() / 1000;
    for (const m of this.mats) {
      if (!m.userData.base) m.userData.base = m.color.clone();
      m.color.copy(m.userData.base);
      if (S.wet > 0) m.color.multiplyScalar(0.62);
      if (S.frozen > 0) m.color.lerp(new THREE.Color('#bfe6ff'), 0.45);
      if (this.flash > 0) m.emissive.setRGB(1, 1, 1), (m.emissiveIntensity = 0.8);
      else if (S.burn > 0) m.emissive.setRGB(1, 0.35, 0.05), (m.emissiveIntensity = 0.35 + 0.25 * Math.sin(t * 20));
      else m.emissiveIntensity = 0;
      m.roughness = S.wet > 0 ? 0.35 : 0.95;
    }
  }
}
