import * as THREE from 'three';
import { Config } from '../config.js';

const N = 26;
const _v = new THREE.Vector3();

// Atış yörüngesi önizlemesi: noktalı yay + hedef halkası. Tüm kitler ortak kullanır.
// update(from, speed, gravityScale, { size, hot, arc }) → arc:false ise yalnız halka çizilir.
export class AimPreview {
  constructor(game, color = '#ffdca0') {
    this.game = game; this.color = color;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({ color, size: 0.13, transparent: true, opacity: 0.75, depthWrite: false }));
    this.points.frustumCulled = false;
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.5, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
    game.scene.add(this.points, this.marker);
    this.hide();
  }

  hide() { this.points.visible = this.marker.visible = false; }

  update(from, speed, gravityScale, { size = 1, hot = null, arc = true, ground = false } = {}) {
    const g = this.game, G = Config.physics.gravity;
    this.points.visible = arc; this.marker.visible = true;
    const target = _v.copy(g.aim.point);
    if (ground) target.y = g.world.terrain.getHeight(target.x, target.z);
    if (arc) {
      const vel = g.ballisticVel(from, speed, gravityScale, new THREE.Vector3());
      const T = g.aim.point.distanceTo(from) / speed;
      const arr = this.points.geometry.attributes.position;
      for (let i = 0; i < N; i++) {
        const t = (i / (N - 1)) * T;
        arr.setXYZ(i, from.x + vel.x * t, from.y + vel.y * t - 0.5 * G * gravityScale * t * t, from.z + vel.z * t);
      }
      arr.needsUpdate = true;
    }
    this.marker.position.copy(target).y += 0.06;
    this.marker.scale.set(size, 1, size);
    this.marker.material.color.set(hot ?? (g.aim.type === 'dummy' ? '#ff9a6a' : this.color));
  }
}
