import * as THREE from 'three';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
// Kare hızından bağımsız yumuşak takip
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];
export const approach = (v, t, d) => (v < t ? Math.min(v + d, t) : Math.max(v - d, t));

export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function dampAngle(a, b, k, dt) {
  let d = (b - a + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  d -= Math.PI;
  return a + d * (1 - Math.exp(-k * dt));
}

export function seeded(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Değer gürültüsü (value noise) + fBm. period > 0 ise döşenebilir (tileable).
export function makeNoise(seed = 1) {
  const h = (i, j) => {
    let n = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 1442695041)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967295;
  };
  const noise = (x, y, period = 0) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const w = period
      ? (a, b) => h(((a % period) + period) % period, ((b % period) + period) % period)
      : h;
    return lerp(lerp(w(xi, yi), w(xi + 1, yi), u), lerp(w(xi, yi + 1), w(xi + 1, yi + 1), u), v);
  };
  const fbm = (x, y, oct = 5, period = 0) => {
    let a = 0.5, f = 1, s = 0, n = 0;
    for (let i = 0; i < oct; i++) {
      s += a * noise(x * f, y * f, period ? period * f : 0);
      n += a; a *= 0.5; f *= 2;
    }
    return s / n;
  };
  return { noise, fbm, hash: h };
}

export class Cooldown {
  constructor(duration) { this.duration = duration; this.t = 0; }
  get ready() { return this.t <= 0; }
  get ratio() { return this.duration > 0 ? Math.max(0, this.t / this.duration) : 0; }
  trigger(d) { this.t = d ?? this.duration; }
  update(dt) { if (this.t > 0) this.t -= dt; }
}

export const UP = new THREE.Vector3(0, 1, 0);

export function randomInSphere(out, r = 1) {
  do { out.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1); } while (out.lengthSq() > 1);
  return out.multiplyScalar(r);
}

export const easeOutBack = (t) => { const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
