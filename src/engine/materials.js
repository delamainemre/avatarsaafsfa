import * as THREE from 'three';
import { detailTexture, normalTexture } from './textures.js';

// Paylaşılan PBR malzemeleri. Kuklalar kendi kopyalarını alır (yanma/ıslanma tonu için).
export function makeMaterials(renderer) {
  const detail = detailTexture(renderer, 5);
  const nrm = normalTexture(renderer, { seed: 9, strength: 5 });
  const std = (o) => new THREE.MeshStandardMaterial(o);

  return {
    detail, nrm,
    rock: std({ color: '#8b867d', roughness: 0.92, map: detail, normalMap: nrm }),
    rockVC: std({ vertexColors: true, roughness: 0.95, map: detail, normalMap: nrm }),
    wood: std({ color: '#6b4a31', roughness: 0.85, map: detail }),
    straw: std({ color: '#c9a24f', roughness: 1, map: detail, normalMap: nrm }),
    burlap: std({ color: '#b39770', roughness: 1, map: detail }),
    rope: std({ color: '#8a6a3c', roughness: 1 }),
    stone: std({ color: '#8e8a82', roughness: 0.85, map: detail, normalMap: nrm }),
    red: std({ color: '#a8332a', roughness: 0.7 }),
    ice: new THREE.MeshPhysicalMaterial({
      color: '#d6f2ff', roughness: 0.06, metalness: 0, transparent: true, opacity: 0.62,
      clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.6,
    }),
    water: new THREE.MeshPhysicalMaterial({
      color: '#3a9bd8', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.8,
      clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.5, side: THREE.DoubleSide,
    }),
    fireCore: new THREE.MeshBasicMaterial({
      color: '#ffd889', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false,
    }),
  };
}
