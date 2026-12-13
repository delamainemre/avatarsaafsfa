import * as THREE from 'three';
import { Config } from '../config.js';
import { clamp, damp } from '../core/utils.js';

// Omuz üstü üçüncü şahıs kamera: fareyle dönüş, araziye girmeme, trauma tabanlı sarsıntı, FOV vuruşu.
export class ThirdPersonCamera {
  constructor(camera, world) {
    this.cam = camera;
    this.world = world;
    this.yaw = 0;
    this.pitch = -0.12;
    this.trauma = 0; this.time = 0; this.fovKick = 0;
    this.dist = Config.camera.distance;
    this.pivot = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this._init = false;
    this._dirs();
  }

  addShake(a) { if (Config.feedback.shake) this.trauma = Math.min(1, this.trauma + a); }
  kickFov(a) { this.fovKick = Math.max(this.fovKick, a); }

  rotate(input) {
    const s = Config.camera.sensitivity;
    this.yaw -= input.dx * s;
    this.pitch = clamp(this.pitch - input.dy * s, -1.2, 1.25);
    this._dirs();
  }

  _dirs() {
    const cp = Math.cos(this.pitch);
    this.look.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  update(dt, player) {
    const C = Config.camera;
    const t = player.pos;
    if (!this._init) { this.pivot.set(t.x, t.y + C.height, t.z); this._init = true; }
    this.pivot.x = t.x; this.pivot.z = t.z;
    this.pivot.y = damp(this.pivot.y, t.y + C.height, 14, dt);

    // Arazi çarpışması: pivottan geriye doğru örnekle
    const want = C.distance;
    let d = want;
    const terrain = this.world.terrain;
    for (let i = 1; i <= 14; i++) {
      const k = i / 14, tt = want * k;
      const px = this.pivot.x - this.look.x * tt + this.right.x * C.shoulder * k;
      const pz = this.pivot.z - this.look.z * tt + this.right.z * C.shoulder * k;
      const py = this.pivot.y - this.look.y * tt;
      if (py < terrain.getHeight(px, pz) + 0.35) { d = Math.max(0.8, tt - want / 14); break; }
    }
    this.dist = d < this.dist ? d : damp(this.dist, d, 6, dt);
    const sh = C.shoulder * (this.dist / want);

    // Sarsıntı
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - 1.5 * dt);
    const s = this.trauma * this.trauma * C.shake, T = this.time;
    const ox = s * (Math.sin(T * 61.3) + Math.sin(T * 37.1 + 1.3)) * 0.5;
    const oy = s * (Math.sin(T * 53.7 + 2.1) + Math.sin(T * 44.9)) * 0.5;
    const roll = s * 0.08 * Math.sin(T * 29.3);

    this.cam.position.set(
      this.pivot.x - this.look.x * this.dist + this.right.x * sh + this.right.x * ox,
      this.pivot.y - this.look.y * this.dist + oy,
      this.pivot.z - this.look.z * this.dist + this.right.z * sh + this.right.z * ox,
    );
    this.cam.rotation.set(this.pitch, this.yaw, roll, 'YXZ');

    this.fovKick = damp(this.fovKick, 0, 5, dt);
    const fov = C.fov + this.fovKick;
    if (Math.abs(this.cam.fov - fov) > 0.01) { this.cam.fov = fov; this.cam.updateProjectionMatrix(); }
  }
}
