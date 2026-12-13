import * as THREE from 'three';
import { clamp, damp } from '../core/utils.js';

// Bükme pozları: her biri eklem açılarının bir kısmını hedefler. pt = kamera eğimi (yukarı nişan +).
// Kol: shX < 0 öne kaldırır, shZ yana açar (sol +, sağ -). Dirsek: el < 0 öne büker.
const POSES = {
  punchR: (pt) => ({ shRx: -1.57 - pt, shRz: 0.05, elR: 0, shLx: 0.35, elL: -1.3, torsoY: -0.35 }),
  punchL: (pt) => ({ shLx: -1.57 - pt, shLz: -0.05, elL: 0, shRx: 0.35, elR: -1.3, torsoY: 0.35 }),
  push: (pt) => ({ shRx: -1.5 - pt, shLx: -1.5 - pt, shRz: 0.2, shLz: -0.2, elR: -0.1, elL: -0.1, torsoX: 0.2 }),
  lift: () => ({ shRx: -2.7, shLx: -2.7, shRz: -0.25, shLz: 0.25, elR: -0.3, elL: -0.3, torsoX: -0.15, hipL: -0.5, hipR: -0.5, kneeL: 0.8, kneeR: 0.8, hipsY: 0.82 }),
  carry: (pt) => ({ shRx: -2.4, shRz: -0.35, elR: -0.5, shLx: -1.3 - pt * 0.5, shLz: 0.1, elL: -0.6 }),
  throw: (pt) => ({ shRx: -1.3 - pt, shRz: 0.1, elR: 0, shLx: 0.5, elL: -0.8, torsoY: -0.6, torsoX: 0.25 }),
  raise: () => ({ shRx: -1.9, shLx: -1.9, elR: -0.9, elL: -0.9, torsoX: -0.1, shRz: -0.2, shLz: 0.2, kneeL: 0.5, kneeR: 0.5, hipL: -0.3, hipR: -0.3, hipsY: 0.88 }),
  stomp: () => ({ shRz: -1.0, shLz: 1.0, shRx: 0.2, shLx: 0.2, elR: -0.4, elL: -0.4, kneeL: 1.2, kneeR: 1.2, hipL: -0.8, hipR: -0.8, torsoX: 0.4, hipsY: 0.72 }),
  shield: () => ({ shRx: -1.2, shLx: -1.2, shRz: -0.9, shLz: 0.9, elR: -1.5, elL: -1.5 }),
  spout: () => ({ shRx: -3.0, shLx: -3.0, elR: 0, elL: 0, shRz: -0.3, shLz: 0.3 }),
  whip: (pt) => ({ shRx: -1.7 - pt, shRz: -0.5, elR: -0.2, shLx: 0.2, elL: -0.6, torsoY: -0.45 }),
  flame: (pt) => ({ shRx: -1.55 - pt, shLx: -1.45 - pt, shRz: 0.15, shLz: -0.15, elR: -0.05, elL: -0.25, torsoX: 0.1 }),
  charge: () => ({ shRx: -1.1, shLx: -1.1, shRz: 0.55, shLz: -0.55, elR: -1.2, elL: -1.2, torsoX: 0.1 }),
  surf: () => ({ shRz: -1.2, shLz: 1.2, shRx: -0.3, shLx: -0.3, hipL: -0.5, kneeL: 0.9, hipR: 0.2, kneeR: 0.4, torsoX: 0.3, hipsY: 0.85 }),
  wave: () => ({ shRx: -2.2, shLx: -2.2, shRz: -0.3, shLz: 0.3, elR: -0.2, elL: -0.2, torsoX: 0.25 }),
};

const KEYS = ['hipL', 'hipR', 'kneeL', 'kneeR', 'shLx', 'shLz', 'shRx', 'shRz', 'elL', 'elR', 'torsoX', 'torsoY', 'hipsY'];

// Prosedürel insan figürü + prosedürel animasyon (koşu, zıplama, süzülme ve bükme pozları).
export class PlayerModel {
  constructor(mats) {
    this.root = new THREE.Group();
    const std = (color, rough, map) => new THREE.MeshStandardMaterial({ color, roughness: rough, map: map || null });
    const skin = std('#c8946c', 0.55), cloth = std('#d8c9a8', 0.9, mats.detail), pants = std('#4a3b30', 0.9, mats.detail);
    const dark = std('#2b221c', 0.8), hair = std('#241913', 0.75);
    this.accent = std('#6f9a3c', 0.6);
    const M = (geo, mat, parent, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
      m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
    };
    const G = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

    this.hips = G(this.root, 0, 0.95, 0);
    M(new THREE.CapsuleGeometry(0.13, 0.12, 4, 10).rotateZ(Math.PI / 2), pants, this.hips);
    this.torso = G(this.hips, 0, 0.05, 0);
    M(new THREE.CylinderGeometry(0.2, 0.24, 0.62, 16), cloth, this.torso, 0, 0.3, 0).scale.set(1.12, 1, 0.8);
    M(new THREE.CylinderGeometry(0.245, 0.25, 0.09, 16), this.accent, this.torso, 0, 0.08, 0).scale.set(1.12, 1, 0.82);
    M(new THREE.SphereGeometry(0.21, 16, 10), cloth, this.torso, 0, 0.58, 0).scale.set(1.25, 0.45, 0.8);
    this.neck = G(this.torso, 0, 0.66, 0);
    M(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 8), skin, this.neck, 0, 0.03, 0);
    M(new THREE.SphereGeometry(0.115, 24, 18), skin, this.neck, 0, 0.15, 0).scale.set(0.92, 1.08, 1);
    M(new THREE.SphereGeometry(0.122, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, this.neck, 0, 0.165, -0.012);
    M(new THREE.TorusGeometry(0.117, 0.014, 8, 28).rotateX(Math.PI / 2), this.accent, this.neck, 0, 0.19, 0);
    this.eyeMat = new THREE.MeshStandardMaterial({ color: '#2b221c', roughness: 0.8, emissive: '#cfeeff', emissiveIntensity: 0 });
    for (const sx of [-0.04, 0.04]) M(new THREE.SphereGeometry(0.012, 8, 6), this.eyeMat, this.neck, sx, 0.165, 0.105);

    this.arms = {};
    for (const [side, s] of [['L', 1], ['R', -1]]) {
      const sh = G(this.torso, s * 0.27, 0.55, 0);
      M(new THREE.CapsuleGeometry(0.056, 0.22, 4, 10), cloth, sh, 0, -0.15, 0);
      const elbow = G(sh, 0, -0.3, 0);
      M(new THREE.CapsuleGeometry(0.048, 0.2, 4, 10), skin, elbow, 0, -0.13, 0);
      M(new THREE.CylinderGeometry(0.058, 0.055, 0.1, 10), this.accent, elbow, 0, -0.1, 0);
      const hand = M(new THREE.SphereGeometry(0.056, 12, 10), skin, elbow, 0, -0.28, 0);
      this.arms[side] = { sh, elbow, hand };
    }
    this.legs = {};
    for (const [side, s] of [['L', 1], ['R', -1]]) {
      const hip = G(this.hips, s * 0.11, -0.02, 0);
      M(new THREE.CapsuleGeometry(0.076, 0.3, 4, 10), pants, hip, 0, -0.2, 0);
      const knee = G(hip, 0, -0.44, 0);
      M(new THREE.CapsuleGeometry(0.062, 0.32, 4, 10), pants, knee, 0, -0.2, 0);
      M(new THREE.BoxGeometry(0.1, 0.07, 0.24), dark, knee, 0, -0.46, 0.05);
      this.legs[side] = { hip, knee };
    }

    this.phase = 0; this.time = 0;
    this.action = null;      // { name, t, dur }
    this.holdName = null;    // her kare kit tarafından tazelenir
    this.activeHold = null;
    this.holdW = 0;
    this.squash = 1;
    this.cur = Object.fromEntries(KEYS.map((k) => [k, k === 'hipsY' ? 0.95 : 0]));
  }

  setAccent(hex) { this.accent.color.set(hex); }

  // Avatar Durumu parıltısı: gözler ve süslemeler ışık saçar (0..1)
  setGlow(k) {
    this.eyeMat.emissiveIntensity = k * 6;
    this.eyeMat.color.set(k > 0.05 ? '#eaf8ff' : '#2b221c');
    this.accent.emissive.set('#9fd8ff');
    this.accent.emissiveIntensity = k * 1.6;
  }
  play(name, dur = 0.35) { this.action = { name, t: 0, dur }; }
  hold(name) { this.holdName = name; }

  update(dt, p, pitch) {
    this.time += dt;
    const speed = Math.hypot(p.vel.x, p.vel.z);
    const k = clamp(speed / 6, 0, 1.4);
    const P = {};
    if (p.onGround) {
      this.phase += dt * (3 + speed * 1.35);
      const s = Math.sin(this.phase), ph = this.phase;
      P.hipL = s * 0.7 * k; P.hipR = -s * 0.7 * k;
      P.kneeL = Math.max(0, Math.sin(ph - 1.2)) * 1.1 * k + 0.05;
      P.kneeR = Math.max(0, Math.sin(ph + Math.PI - 1.2)) * 1.1 * k + 0.05;
      P.shLx = -s * 0.55 * k; P.shRx = s * 0.55 * k;
      P.shLz = 0.1; P.shRz = -0.1;
      P.elL = P.elR = -0.25 - 0.45 * k;
      P.torsoX = 0.12 * k; P.torsoY = 0;
      P.hipsY = 0.95 - 0.04 * k + Math.abs(Math.cos(ph)) * 0.05 * k + Math.sin(this.time * 2) * 0.006;
    } else if (p.gliding) {
      Object.assign(P, { hipL: 0.15, hipR: 0.25, kneeL: 0.3, kneeR: 0.4, shLx: -0.1, shRx: -0.1, shLz: 1.45, shRz: -1.45, elL: -0.1, elR: -0.1, torsoX: 0.35, torsoY: 0, hipsY: 0.95 });
    } else {
      Object.assign(P, { hipL: -0.6, hipR: -0.15, kneeL: 1.1, kneeR: 0.5, shLx: -0.4, shRx: -0.2, shLz: 0.5, shRz: -0.5, elL: -0.6, elR: -0.6, torsoX: 0.05, torsoY: 0, hipsY: 0.95 });
    }
    if (p.dashT > 0) Object.assign(P, { torsoX: 0.45, shLx: 0.9, shRx: 0.9, shLz: 0.3, shRz: -0.3, elL: -0.2, elR: -0.2 });

    // Bükme tutma pozu (alevle yakma, kaya taşıma...)
    if (this.holdName) this.activeHold = this.holdName;
    this.holdW = damp(this.holdW, this.holdName ? 1 : 0, 16, dt);
    if (this.activeHold && this.holdW > 0.01) this._blend(P, POSES[this.activeHold](pitch), this.holdW);
    this.holdName = null;

    // Tek seferlik bükme hareketi
    if (this.action) {
      const a = this.action;
      a.t += dt;
      const t = a.t / a.dur;
      const w = t < 0.15 ? t / 0.15 : t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1;
      this._blend(P, POSES[a.name](pitch), clamp(w, 0, 1));
      if (t >= 1) this.action = null;
    }

    for (const key of KEYS) this.cur[key] = damp(this.cur[key], P[key] ?? this.cur[key], 20, dt);
    const c = this.cur;
    this.legs.L.hip.rotation.x = c.hipL; this.legs.R.hip.rotation.x = c.hipR;
    this.legs.L.knee.rotation.x = c.kneeL; this.legs.R.knee.rotation.x = c.kneeR;
    this.arms.L.sh.rotation.set(c.shLx, 0, c.shLz); this.arms.R.sh.rotation.set(c.shRx, 0, c.shRz);
    this.arms.L.elbow.rotation.x = c.elL; this.arms.R.elbow.rotation.x = c.elR;
    this.torso.rotation.set(c.torsoX, c.torsoY, 0);
    this.neck.rotation.set(-c.torsoX * 0.6 - pitch * 0.3, -c.torsoY * 0.5, 0);
    this.hips.position.y = c.hipsY;

    this.squash = damp(this.squash, 1, 10, dt);
    const sq = this.squash;
    this.root.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
  }

  _blend(P, T, w) {
    for (const key in T) P[key] = (P[key] ?? this.cur[key]) + (T[key] - (P[key] ?? this.cur[key])) * w;
  }
}
