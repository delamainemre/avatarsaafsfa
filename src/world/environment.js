import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Config } from '../config.js';
import { seeded, makeNoise, rand } from '../core/utils.js';
import { normalTexture } from '../engine/textures.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _n = new THREE.Vector3();
const noise = makeNoise(77);

// Gürültüyle bozulmuş kaya geometrisi (dekor kayaları ve kaldırılan toprak parçaları için)
export function makeRockGeometry(seed = 1, detail = 3, squash = 0.75) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    _p.fromBufferAttribute(p, i);
    const n = noise.fbm(_p.x * 1.3 + seed * 7, _p.z * 1.3 + _p.y * 0.9 + seed * 3, 4);
    _p.multiplyScalar(0.72 + n * 0.6);
    _p.y *= squash;
    p.setXYZ(i, _p.x, _p.y, _p.z);
  }
  g.computeVertexNormals();
  // küresel izdüşümle uv
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { _p.fromBufferAttribute(p, i); uv[i * 2] = _p.x * 0.5; uv[i * 2 + 1] = (_p.y + _p.z) * 0.5; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// Ağaçlar, dekor kayaları, rüzgârda salınan çimen ve yansımalı göl.
export class Environment {
  constructor(game, terrain) {
    this.game = game; this.terrain = terrain; this.colliders = [];
    this.rnd = seeded(42);
    this.time = 0;
    this._trees();
    this._rocks();
    this._grass();
    this._water();
    terrain.listeners.push((x, z, r) => this._onDeform(x, z, r));
  }

  _spot(rMin, rMax, { minH = 0.8, maxH = 22, maxSlope = 0.3 } = {}) {
    const P = Config.world.pond;
    for (let tries = 0; tries < 40; tries++) {
      const a = this.rnd() * Math.PI * 2, r = rMin + Math.sqrt(this.rnd()) * (rMax - rMin);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.hypot(x - P.x, z - P.z) < P.r * 1.3) continue;
      const h = this.terrain.getHeight(x, z);
      if (h < minH || h > maxH) continue;
      if (1 - this.terrain.getNormal(x, z, _n).y > maxSlope) continue;
      return { x, z, h };
    }
    return null;
  }

  _trees() {
    const mats = this.game.mats;
    const trunkGeo = new THREE.CylinderGeometry(0.15, 0.3, 3, 7).translate(0, 1.5, 0);
    const parts = [[1.7, 2.6, 2.6], [1.3, 2.3, 3.8], [0.9, 1.9, 4.9]].map(([r, h, y]) =>
      new THREE.ConeGeometry(r, h, 9, 3).translate(0, y, 0));
    let canopy = mergeGeometries(parts);
    const p = canopy.attributes.position;
    for (let i = 0; i < p.count; i++) {
      _p.fromBufferAttribute(p, i);
      const j = noise.hash(Math.round(_p.x * 50), Math.round(_p.y * 50 + _p.z * 31)) - 0.5;
      p.setXYZ(i, _p.x * (1 + j * 0.25), _p.y + j * 0.15, _p.z * (1 + j * 0.25));
    }
    canopy.computeVertexNormals();
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#4a3526', roughness: 0.9, map: mats.detail });
    const leafMat = new THREE.MeshStandardMaterial({ color: '#2e4a28', roughness: 0.85, map: mats.detail });
    const N = 80;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, N);
    const leaves = new THREE.InstancedMesh(canopy, leafMat, N);
    let k = 0;
    for (let i = 0; i < N * 2 && k < N; i++) {
      const s = this._spot(34, 88, { maxH: 26 });
      if (!s) continue;
      const sc = rand(0.85, 1.6);
      _q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, this.rnd() * 6.28);
      _m.compose(_p.set(s.x, s.h - 0.2, s.z), _q, _s.set(sc, sc * rand(0.9, 1.25), sc));
      trunks.setMatrixAt(k, _m); leaves.setMatrixAt(k, _m);
      leaves.setColorAt(k, new THREE.Color().setHSL(0.27 + rand(-0.03, 0.03), 0.35, rand(0.55, 0.8)));
      this.colliders.push({ x: s.x, z: s.z, r: 0.35 * sc, bottom: s.h - 1, top: s.h + 6 * sc });
      k++;
    }
    trunks.count = leaves.count = k;
    for (const m of [trunks, leaves]) { m.castShadow = true; m.receiveShadow = true; this.game.scene.add(m); }
  }

  _rocks() {
    const N = 45;
    const geo = makeRockGeometry(3);
    const mesh = new THREE.InstancedMesh(geo, this.game.mats.rock, N);
    let k = 0;
    for (let i = 0; i < N * 3 && k < N; i++) {
      const s = this._spot(16, 90, { maxSlope: 0.45, maxH: 30 });
      if (!s) continue;
      const sc = rand(0.5, 2.3);
      _q.setFromEuler(new THREE.Euler(rand(-0.3, 0.3), this.rnd() * 6.28, rand(-0.3, 0.3)));
      _m.compose(_p.set(s.x, s.h - 0.2 * sc, s.z), _q, _s.set(sc, sc, sc));
      mesh.setMatrixAt(k++, _m);
      if (sc > 0.8) this.colliders.push({ x: s.x, z: s.z, r: 0.8 * sc, bottom: s.h - 1, top: s.h + 0.5 * sc });
    }
    mesh.count = k;
    mesh.castShadow = true; mesh.receiveShadow = true;
    this.game.scene.add(mesh);
  }

  _grass() {
    const H = 0.55;
    const geo = new THREE.PlaneGeometry(0.075, H, 1, 3).translate(0, H / 2, 0);
    const p = geo.attributes.position, colors = new Float32Array(p.count * 3), nor = geo.attributes.normal;
    const base = new THREE.Color('#2d4a1c'), tip = new THREE.Color('#9aad52'), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const t = p.getY(i) / H;
      p.setX(i, p.getX(i) * (1 - t * 0.85));
      c.copy(base).lerp(tip, t);
      colors.set([c.r, c.g, c.b], i * 3);
      nor.setXYZ(i, 0, 1, 0); // zeminle aynı ışık alsın
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 });
    this.grassTime = { value: 0 };
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.grassTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        float gh = position.y / ${H.toFixed(2)};
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float w = sin(uTime * 1.7 + ip.x * 0.35 + ip.z * 0.25) * 0.6 + sin(uTime * 3.3 + ip.x * 0.9 + ip.z * 0.4) * 0.25;
        transformed.x += w * gh * gh * 0.2;
        transformed.z += w * gh * gh * 0.08;`);
    };

    const N = 28000, P = Config.world.pond;
    const mesh = new THREE.InstancedMesh(geo, mat, N);
    this.grass = { mesh, x: new Float32Array(N), z: new Float32Array(N), rot: new Float32Array(N), sc: new Float32Array(N), cells: new Map() };
    const G = this.grass;
    let k = 0;
    for (let i = 0; i < N * 2 && k < N; i++) {
      const a = this.rnd() * 6.28, r = Math.sqrt(this.rnd()) * 70;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.hypot(x - P.x, z - P.z) < P.r * 1.05) continue;
      const h = this.terrain.getHeight(x, z);
      if (h < 0.5 || 1 - this.terrain.getNormal(x, z, _n).y > 0.3) continue;
      G.x[k] = x; G.z[k] = z; G.rot[k] = this.rnd() * 6.28; G.sc[k] = rand(0.45, 1.0);
      this._setBlade(k, h);
      const key = this._cellKey(x, z);
      if (!G.cells.has(key)) G.cells.set(key, []);
      G.cells.get(key).push(k);
      k++;
    }
    mesh.count = k;
    mesh.receiveShadow = true;
    this.game.scene.add(mesh);
  }

  _cellKey(x, z) { return Math.floor(x / 4) * 1000 + Math.floor(z / 4); }

  _setBlade(i, h, hidden = false) {
    const G = this.grass, s = hidden ? 0 : G.sc[i];
    _q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, G.rot[i]);
    _m.compose(_p.set(G.x[i], h - 0.02, G.z[i]), _q, _s.set(s, s, s));
    G.mesh.setMatrixAt(i, _m);
  }

  // Kazılan yerde çimen yok olur, yükselen yerde çimen yükselir
  _onDeform(x, z, r) {
    const G = this.grass;
    let touched = false;
    for (let cx = Math.floor((x - r) / 4); cx <= Math.floor((x + r) / 4); cx++) {
      for (let cz = Math.floor((z - r) / 4); cz <= Math.floor((z + r) / 4); cz++) {
        const list = G.cells.get(cx * 1000 + cz);
        if (!list) continue;
        for (const i of list) {
          if (Math.hypot(G.x[i] - x, G.z[i] - z) > r + 0.5) continue;
          this._setBlade(i, this.terrain.getHeight(G.x[i], G.z[i]), this.terrain.dirtAt(G.x[i], G.z[i]) > 0.3);
          touched = true;
        }
      }
    }
    if (touched) G.mesh.instanceMatrix.needsUpdate = true;
  }

  _water() {
    const P = Config.world.pond, g = this.game;
    const tex = normalTexture(g.renderer, { seed: 21, size: 256, freq: 6, strength: 9, octaves: 4 });
    this.water = new Water(new THREE.CircleGeometry(P.r * 1.35, 64), {
      textureWidth: 512, textureHeight: 512, waterNormals: tex,
      sunDirection: g.sunDir.clone(), sunColor: 0xfff4e0, waterColor: 0x0d3a44,
      distortionScale: 2.4, fog: true, alpha: 0.95,
    });
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.set(P.x, Config.world.waterLevel, P.z);
    g.scene.add(this.water);
  }

  update(dt) {
    this.time += dt;
    this.grassTime.value = this.time;
    this.water.material.uniforms.time.value += dt * 0.45;
  }
}
