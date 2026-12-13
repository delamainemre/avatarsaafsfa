// Tüm ayar değerleri tek yerde (birim: metre, saniye). "Game feel" ayarı için önce buraya bak.
export const Config = {
  world: {
    size: 200,          // arazi kenar uzunluğu
    segments: 240,      // arazi çözünürlüğü (≈0.83 m hücre) — kazma/kaldırma hassasiyeti
    waterLevel: 0,
    pond: { x: 30, z: -34, r: 15 },
  },
  physics: { gravity: 24 },
  player: {
    radius: 0.4, height: 1.8,
    walk: 5.5, sprint: 9.5,
    groundAccel: 48, airAccel: 14,
    jumpVel: 8.2, fallMult: 1.45,
    coyote: 0.12, jumpBuffer: 0.12,
    maxChi: 100, chiRegen: 22, chiDelay: 0.7,
    maxWater: 100,
  },
  camera: { distance: 4.8, height: 1.6, shoulder: 0.7, fov: 70, sensitivity: 0.0022, shake: 0.35 },
  feedback: { shake: true, hitstop: true, hitstopScale: 0.06 },
  dummy: { respawn: 3 },
};

export const ELEMENTS = {
  order: ['air', 'earth', 'fire', 'water'],
  defs: {
    air:   { name: 'Hava',   color: '#dff1ff', accent: '#8cc8ff' },
    earth: { name: 'Toprak', color: '#d9b27a', accent: '#6f9a3c' },
    fire:  { name: 'Ateş',   color: '#ffb347', accent: '#e8462a' },
    water: { name: 'Su',     color: '#7fd3ff', accent: '#2a7fd0' },
  },
};
