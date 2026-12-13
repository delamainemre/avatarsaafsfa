import * as THREE from 'three';
import { Config } from '../config.js';
import { clamp, lerp, smoothstep, makeNoise } from '../core/utils.js';

const COL = {
  grassA: new THREE.Color('#4a6a2a'), grassB: new THREE.Color('#6e7e36'), dry: new THREE.Color('#8a8248'),
  sand: new THREE.Color('#b9a57a'), mud: new THREE.Color('#4d4434'), rock: new THREE.Color('#77726a'),
  snow: new THREE.Color('#e9eef2'), dirt: new THREE.Color('#5e4430'), scorch: new THREE.Color('#1c1612'),
};
const _c = new THREE.Color();

// Yükseklik haritası tabanlı, oyun sırasında deforme edilebilen arazi.
// deform(): kaya kaldırınca çukur, yer darbesinde tümsek; dirt[]: kazılan yer toprak rengine döner;
// scorch[]: ateşin yaktığı yer kararır. listeners: çimen gibi sistemler değişimden haberdar olur.
export class Terrain {
  constructor(game) {
    const W = Config.world;
    this.size = W.size; this.n = W.segments; this.cell = this.size / this.n; this.half = this.size / 2;
    const N1 = this.n + 1, count = N1 * N1;
    this.N1 = N1;
    this.h = new Float32Array(count);
    this.dirt = new Float32Array(count);
    this.burn = new Float32Array(count);
    this.vari = new Float32Array(count);
    this.noise = makeNoise(1337);
    this.listeners = [];

    for (let iz = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++) {
      const x = -this.half + ix * this.cell, z = -this.half + iz * this.cell, i = iz * N1 + ix;
      this.h[i] = this._heightFn(x, z);
      this.vari[i] = this.noise.fbm(x * 0.08 + 10, z * 0.08, 3);
    }

    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3), uv = new Float32Array(count * 2);
    for (let iz = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++) {
      const i = iz * N1 + ix, x = -this.half + ix * this.cell, z = -this.half + iz * this.cell;
      pos[i * 3] = x; pos[i * 3 + 2] = z;
      uv[i * 2] = x / 3.5; uv[i * 2 + 1] = z / 3.5;
    }
    const idx = new Uint32Array(this.n * this.n * 6);
    let k = 0;
    for (let iz = 0; iz < this.n; iz++) for (let ix = 0; ix < this.n; ix++) {
      const a = iz * N1 + ix, b = a + N1, c = a + 1, d = b + 1;
      idx[k++] = a; idx[k++] = b; idx[k++] = c;
      idx[k++] = c; idx[k++] = b; idx[k++] = d;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.geo = geo;
    this._refresh(0, this.n, 0, this.n);
    geo.computeBoundingSphere();

    const m = game.mats;
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true, map: m.detail, normalMap: m.nrm, normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.96, metalness: 0,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    game.scene.add(this.mesh);
  }

  _heightFn(x, z) {
    const { fbm } = this.noise;
    let h = (fbm(x * 0.011 + 50, z * 0.011 + 50, 5) - 0.45) * 22;
    h += (fbm(x * 0.05, z * 0.05, 3) - 0.5) * 1.6;
    if (h < 0.6) h = 0.6 + (h - 0.6) * 0.12;
    const r = Math.hypot(x, z);
    h = lerp(1.0 + (fbm(x * 0.08, z * 0.08, 2) - 0.5) * 0.7, h, smoothstep(22, 50, r)); // düz arena
    h += smoothstep(70, 96, r) * (18 + fbm(x * 0.03, z * 0.03, 4) * 26);                // dağ halkası
    const P = Config.world.pond, d = Math.hypot(x - P.x, z - P.z);
    h = lerp(h, -3.0, 1 - smoothstep(P.r * 0.45, P.r * 1.25, d));                       // göl çanağı
    return h;
  }

  idx(ix, iz) { return iz * this.N1 + ix; }

  getHeight(x, z) {
    const fx = clamp((x + this.half) / this.cell, 0, this.n - 1e-4);
    const fz = clamp((z + this.half) / this.cell, 0, this.n - 1e-4);
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz;
    const i = iz * this.N1 + ix, H = this.h;
    return lerp(lerp(H[i], H[i + 1], tx), lerp(H[i + this.N1], H[i + this.N1 + 1], tx), tz);
  }

  getNormal(x, z, out) {
    const e = this.cell;
    return out.set(this.getHeight(x - e, z) - this.getHeight(x + e, z), 2 * e,
      this.getHeight(x, z - e) - this.getHeight(x, z + e)).normalize();
  }

  dirtAt(x, z) {
    const ix = clamp(Math.round((x + this.half) / this.cell), 0, this.n);
    const iz = clamp(Math.round((z + this.half) / this.cell), 0, this.n);
    return this.dirt[this.idx(ix, iz)];
  }

  // Işın - arazi kesişimi (adımlı + ikili arama)
  raycast(o, dir, maxDist = 120) {
    const step = 0.6;
    let prev = 0;
    for (let t = step; t <= maxDist; t += step) {
      const y = o.y + dir.y * t;
      if (y < this.getHeight(o.x + dir.x * t, o.z + dir.z * t)) {
        let a = prev, b = t;
        for (let i = 0; i < 10; i++) {
          const m = (a + b) / 2;
          if (o.y + dir.y * m < this.getHeight(o.x + dir.x * m, o.z + dir.z * m)) b = m; else a = m;
        }
        return b;
      }
      prev = t;
    }
    return Infinity;
  }

  _range(x, z, r) {
    return [
      clamp(Math.floor((x - r + this.half) / this.cell), 0, this.n), clamp(Math.ceil((x + r + this.half) / this.cell), 0, this.n),
      clamp(Math.floor((z - r + this.half) / this.cell), 0, this.n), clamp(Math.ceil((z + r + this.half) / this.cell), 0, this.n),
    ];
  }

  // amount > 0 yükseltir, < 0 kazar. Yumuşak (kosinüs) kenarlı.
  deform(x, z, radius, amount, { dirt = 1 } = {}) {
    const [x0, x1, z0, z1] = this._range(x, z, radius);
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
      const wx = -this.half + ix * this.cell, wz = -this.half + iz * this.cell;
      const d = Math.hypot(wx - x, wz - z);
      if (d >= radius) continue;
      const f = 0.5 * (1 + Math.cos(Math.PI * d / radius)), i = this.idx(ix, iz);
      this.h[i] += amount * f;
      this.dirt[i] = Math.max(this.dirt[i], clamp(f * 1.4, 0, 1) * dirt);
    }
    this._refresh(x0 - 1, x1 + 1, z0 - 1, z1 + 1);
    for (const fn of this.listeners) fn(x, z, radius);
  }

  scorch(x, z, radius, amount) {
    const [x0, x1, z0, z1] = this._range(x, z, radius);
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
      const d = Math.hypot(-this.half + ix * this.cell - x, -this.half + iz * this.cell - z);
      if (d >= radius) continue;
      const i = this.idx(ix, iz);
      this.burn[i] = Math.min(1, this.burn[i] + amount * (1 - d / radius));
    }
    this._refresh(x0, x1, z0, z1, false);
  }

  _refresh(x0, x1, z0, z1, geometry = true) {
    x0 = clamp(x0, 0, this.n); x1 = clamp(x1, 0, this.n); z0 = clamp(z0, 0, this.n); z1 = clamp(z1, 0, this.n);
    const pos = this.geo.attributes.position.array, nor = this.geo.attributes.normal.array, col = this.geo.attributes.color.array;
    const H = this.h, n = this.n, c2 = 2 * this.cell;
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
      const i = this.idx(ix, iz);
      if (geometry) {
        pos[i * 3 + 1] = H[i];
        const hl = H[this.idx(Math.max(0, ix - 1), iz)], hr = H[this.idx(Math.min(n, ix + 1), iz)];
        const hd = H[this.idx(ix, Math.max(0, iz - 1))], hu = H[this.idx(ix, Math.min(n, iz + 1))];
        let nx = hl - hr, ny = c2, nz = hd - hu;
        const l = Math.hypot(nx, ny, nz);
        nor[i * 3] = nx / l; nor[i * 3 + 1] = ny / l; nor[i * 3 + 2] = nz / l;
      }
      this._color(i, nor[i * 3 + 1]);
      col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
    }
    if (geometry) { this.geo.attributes.position.needsUpdate = true; this.geo.attributes.normal.needsUpdate = true; }
    this.geo.attributes.color.needsUpdate = true;
  }

  _color(i, ny) {
    const h = this.h[i], slope = 1 - ny;
    _c.copy(COL.grassA).lerp(COL.grassB, this.vari[i]);
    _c.lerp(COL.dry, smoothstep(6, 14, h) * 0.6);
    _c.lerp(COL.sand, smoothstep(1.2, 0.45, h));
    _c.lerp(COL.mud, smoothstep(0.1, -0.8, h));
    _c.lerp(COL.rock, smoothstep(0.2, 0.4, slope));
    _c.lerp(COL.snow, smoothstep(30, 38, h) * smoothstep(0.5, 0.2, slope));
    _c.lerp(COL.dirt, this.dirt[i]);
    _c.lerp(COL.scorch, this.burn[i] * 0.85);
  }
}
