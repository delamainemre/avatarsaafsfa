import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

// Renderer, fiziksel gökyüzü, güneş (gölgeli), ortam aydınlatması (PBR yansımaları için) ve sis.
export function createRenderer(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.62;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 1500);
  camera.rotation.order = 'YXZ';

  const sunDir = new THREE.Vector3().setFromSphericalCoords(
    1, THREE.MathUtils.degToRad(90 - 34), THREE.MathUtils.degToRad(215));

  const makeSky = (scale) => {
    const s = new Sky();
    s.scale.setScalar(scale);
    const u = s.material.uniforms;
    u.turbidity.value = 4.5;
    u.rayleigh.value = 1.3;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.82;
    u.sunPosition.value.copy(sunDir);
    return s;
  };
  scene.add(makeSky(4000));

  // Gökyüzünden ortam haritası: metal/ıslak/buz yüzeylerde gerçekçi yansıma
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(makeSky(10));
  scene.environment = pmrem.fromScene(envScene, 0.02, 0.1, 100).texture;
  scene.environmentIntensity = 0.7;

  scene.fog = new THREE.FogExp2(0xb4c6d4, 0.0052);

  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x5b4a33, 0.35));

  const sun = new THREE.DirectionalLight(0xfff0d8, 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 300;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  // Gölge kutusu oyuncuyu takip eder
  const updateSun = (focus) => {
    sun.position.copy(focus).addScaledVector(sunDir, 120);
    sun.target.position.copy(focus);
  };

  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  });

  return { renderer, scene, camera, sun, sunDir, updateSun };
}
