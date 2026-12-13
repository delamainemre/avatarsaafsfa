import { clamp } from '../core/utils.js';

// Döndürülmüş kutu (toprak duvarı) ve dikey silindir (sütun, ağaç, kaya) çarpışma yardımcıları.
// Duvar alanları: x, z, cos, sin, hw, hd, bottom, top. Yerel X = (cos,0,-sin), yerel Z = (sin,0,cos).

export function wallLocal(w, x, z) {
  const dx = x - w.x, dz = z - w.z;
  return [dx * w.cos - dz * w.sin, dx * w.sin + dz * w.cos];
}

export function insideWall2D(w, x, z, margin = 0) {
  const [lx, lz] = wallLocal(w, x, z);
  return Math.abs(lx) <= w.hw + margin && Math.abs(lz) <= w.hd + margin;
}

// Daire (oyuncu/kukla) — duvar: itme vektörü [px, pz] ya da null
export function circleVsWall(x, z, r, w) {
  const [lx, lz] = wallLocal(w, x, z);
  const cx = clamp(lx, -w.hw, w.hw), cz = clamp(lz, -w.hd, w.hd);
  const dx = lx - cx, dz = lz - cz, d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return null;
  let plx, plz;
  if (d2 > 1e-8) { const d = Math.sqrt(d2); plx = (dx / d) * (r - d); plz = (dz / d) * (r - d); }
  else {
    const ox = w.hw - Math.abs(lx), oz = w.hd - Math.abs(lz);
    if (ox < oz) { plx = Math.sign(lx || 1) * (ox + r); plz = 0; } else { plz = Math.sign(lz || 1) * (oz + r); plx = 0; }
  }
  return [plx * w.cos + plz * w.sin, -plx * w.sin + plz * w.cos];
}

// Küre — duvar: derinlik döndürür, outN'e dünya normalini yazar
export function sphereVsWall(p, r, w, outN) {
  const [lx, lz] = wallLocal(w, p.x, p.z);
  const cx = clamp(lx, -w.hw, w.hw), cz = clamp(lz, -w.hd, w.hd), cy = clamp(p.y, w.bottom, w.top);
  const dx = lx - cx, dy = p.y - cy, dz = lz - cz, d2 = dx * dx + dy * dy + dz * dz;
  if (d2 >= r * r) return 0;
  let nx, ny, nz, depth;
  if (d2 > 1e-8) { const d = Math.sqrt(d2); nx = dx / d; ny = dy / d; nz = dz / d; depth = r - d; }
  else {
    const ox = w.hw - Math.abs(lx), oz = w.hd - Math.abs(lz), oy = w.top - p.y;
    if (oy < ox && oy < oz) { nx = 0; ny = 1; nz = 0; depth = oy + r; }
    else if (ox < oz) { nx = Math.sign(lx || 1); ny = 0; nz = 0; depth = ox + r; }
    else { nx = 0; ny = 0; nz = Math.sign(lz || 1); depth = oz + r; }
  }
  outN.set(nx * w.cos + nz * w.sin, ny, -nx * w.sin + nz * w.cos);
  return depth;
}

// Işın — duvar (slab yöntemi), t ya da Infinity
export function rayVsWall(o, d, w) {
  const [lx, lz] = wallLocal(w, o.x, o.z);
  const midY = (w.bottom + w.top) / 2, hy = (w.top - w.bottom) / 2;
  const O = [lx, o.y - midY, lz];
  const D = [d.x * w.cos - d.z * w.sin, d.y, d.x * w.sin + d.z * w.cos];
  const E = [w.hw, hy, w.hd];
  let tmin = 0, tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(D[i]) < 1e-8) { if (Math.abs(O[i]) > E[i]) return Infinity; continue; }
    let t1 = (-E[i] - O[i]) / D[i], t2 = (E[i] - O[i]) / D[i];
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }
  return tmin;
}

// Işın — dikey silindir
export function rayVsCylinder(o, d, cx, cz, r, y0, y1) {
  const ox = o.x - cx, oz = o.z - cz;
  const a = d.x * d.x + d.z * d.z;
  if (a < 1e-8) return Infinity;
  const b = 2 * (ox * d.x + oz * d.z), c = ox * ox + oz * oz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return Infinity;
  const s = Math.sqrt(disc);
  let t = (-b - s) / (2 * a);
  if (t < 0) t = (-b + s) / (2 * a);
  if (t < 0) return Infinity;
  const y = o.y + d.y * t;
  return y >= y0 && y <= y1 ? t : Infinity;
}
