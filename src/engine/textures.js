import * as THREE from 'three';
import { makeNoise, clamp } from '../core/utils.js';

// Prosedürel dokular: dışarıdan görsel dosyası indirmeden yüzey detayı ve normal haritası üretir.

function canvasFrom(size, fill) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  fill(img.data, size);
  ctx.putImageData(img, 0, 0);
  return c;
}

function finish(tex, renderer, srgb) {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Gri tonlu detay dokusu (renk haritası olarak çarpılır)
export function detailTexture(renderer, seed = 5, size = 256) {
  const { fbm } = makeNoise(seed);
  const c = canvasFrom(size, (d, s) => {
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const n = fbm((x / s) * 8, (y / s) * 8, 5, 8);
      const v = clamp(Math.round(255 * (0.7 + 0.3 * n) - Math.random() * 24), 0, 255);
      const i = (y * s + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
    }
  });
  return finish(new THREE.CanvasTexture(c), renderer, true);
}

// Döşenebilir normal haritası (taş/toprak pürüzü, su dalgacıkları)
export function normalTexture(renderer, { seed = 9, size = 256, freq = 8, strength = 6, octaves = 5 } = {}) {
  const { fbm } = makeNoise(seed);
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    H[y * size + x] = fbm((x / size) * freq, (y / size) * freq, octaves, freq);
  }
  const c = canvasFrom(size, (d, s) => {
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const l = H[y * s + ((x - 1 + s) % s)], r = H[y * s + ((x + 1) % s)];
      const u = H[((y - 1 + s) % s) * s + x], dn = H[((y + 1) % s) * s + x];
      const nx = (l - r) * strength * (s / 64), ny = (u - dn) * strength * (s / 64), nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const i = (y * s + x) * 4;
      d[i] = (nx / len * 0.5 + 0.5) * 255;
      d[i + 1] = (ny / len * 0.5 + 0.5) * 255;
      d[i + 2] = (nz / len * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  });
  return finish(new THREE.CanvasTexture(c), renderer, false);
}
