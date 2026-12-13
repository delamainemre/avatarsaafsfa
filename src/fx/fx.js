import * as THREE from 'three';
import { ParticleSystem, toColor } from './particles.js';
import { rand, randomInSphere } from '../core/utils.js';
import { Config } from '../config.js';

const _v = new THREE.Vector3(), _p = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();

// Fiziksel kaya kırıntıları (InstancedMesh) — kaya parçalanınca, duvar çökünce
class Debris {
  constructor(game, max = 320) {
    this.game = game; this.max = max; this.list = [];
    const geo = new THREE.DodecahedronGeometry(0.17, 0);
    const mat = game.mats.rock.clone(); mat.color.set('#ffffff');
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    for (let i = 0; i < max; i++) this.mesh.setColorAt(i, toColor('#888'));
    this.mesh.frustumCulled = false;
    game.scene.add(this.mesh);
  }

  spawn(p, vel, color, size) {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({ p: p.clone(), v: vel.clone(), rot: new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6)),
      spin: new THREE.Vector3(rand(-10, 10), rand(-10, 10), rand(-10, 10)), life: rand(2.2, 3.5), size, color: toColor(color) });
  }

  update(dt) {
    const t = this.game.world.terrain, g = Config.physics.gravity;
    let k = 0;
    for (const d of this.list) {
      d.life -= dt;
      if (d.life <= 0) continue;
      d.v.y -= g * dt;
      d.p.addScaledVector(d.v, dt);
      const h = t.getHeight(d.p.x, d.p.z) + d.size * 0.12;
      if (d.p.y < h) { d.p.y = h; d.v.y *= -0.3; d.v.x *= 0.6; d.v.z *= 0.6; d.spin.multiplyScalar(0.6); }
      d.rot.x += d.spin.x * dt; d.rot.y += d.spin.y * dt; d.rot.z += d.spin.z * dt;
      const sc = d.size * Math.min(1, d.life / 0.6);
      _m.compose(d.p, _q.setFromEuler(d.rot), _s.set(sc, sc, sc));
      this.mesh.setMatrixAt(k, _m);
      this.mesh.setColorAt(k, d.color);
      k++;
    }
    this.list = this.list.filter((d) => d.life > 0);
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

// Tüm görsel efektlerin tek giriş noktası.
export class FX {
  constructor(game) {
    this.game = game;
    const scene = game.scene;
    this.glow = new ParticleSystem(scene, { max: 6000, additive: true, soft: 0.0 });
    this.soft = new ParticleSystem(scene, { max: 5000, additive: false, soft: 0.15 });
    this.debrisSys = new Debris(game);
    this.rings = [];
    this.ringGeo = new THREE.RingGeometry(0.86, 1, 56);
    this.lights = [];
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 14, 2);
      l.userData = { t: 0, dur: 1, peak: 0 };
      scene.add(l);
      this.lights.push(l);
    }
  }

  // Genel patlama: n parçacık, temel hız + küresel rastgele saçılma
  burst(sys, p, n, o) {
    for (let i = 0; i < n; i++) {
      randomInSphere(_v, o.spread ?? 1);
      if (o.vel) _v.add(o.vel);
      _p.copy(p);
      if (o.jitter) _p.add(randomInSphere(_s, o.jitter));
      sys.emit({ ...o, pos: _p, vel: _v, life: rand(o.lifeMin ?? 0.4, o.lifeMax ?? 0.8),
        size: (o.size ?? 0.3) * rand(0.7, 1.3), sizeEnd: (o.sizeEnd ?? 0) * rand(0.7, 1.3) });
    }
  }

  dust(p, n = 10, s = 1) {
    this.burst(this.soft, p, n, { spread: 2.2 * s, vel: _s.set(0, 1.2 * s, 0).clone(), jitter: 0.3 * s,
      color: '#b8a585', colorEnd: '#9a8a72', size: 0.5 * s, sizeEnd: 1.8 * s, lifeMin: 0.8, lifeMax: 1.5,
      alpha: 0.5, drag: 2.2, gravity: -0.4 });
  }

  debris(p, n, color = '#6e5a46', speed = 6, size = 1) {
    for (let i = 0; i < n; i++) {
      randomInSphere(_v, speed);
      _v.y = Math.abs(_v.y) + speed * 0.4;
      this.debrisSys.spawn(p, _v, color, size * rand(0.5, 1.5));
    }
  }

  sparks(p, dir, color, n = 10) {
    this.burst(this.glow, p, n, { spread: 5, vel: dir ? _s.copy(dir).setLength(4).clone() : null,
      color, colorEnd: color, size: 0.14, sizeEnd: 0.02, lifeMin: 0.15, lifeMax: 0.35, drag: 3, gravity: 6 });
  }

  fire(p, n, s = 1, vel = null) {
    this.burst(this.glow, p, n, { spread: 2.2 * s, vel, jitter: 0.15 * s, color: '#ffe7a0', colorEnd: '#ff3a0a',
      size: 0.55 * s, sizeEnd: 0.1, lifeMin: 0.25, lifeMax: 0.55, drag: 2, gravity: -4 });
  }

  smoke(p, n, s = 1) {
    this.burst(this.soft, p, n, { spread: 1.2 * s, vel: _s.set(0, 1.6, 0).clone(), jitter: 0.3 * s,
      color: '#3b3632', colorEnd: '#6d6863', size: 0.6 * s, sizeEnd: 2.4 * s, lifeMin: 1, lifeMax: 1.8, alpha: 0.4, drag: 1.5, gravity: -0.6 });
  }

  steam(p, n = 14, s = 1) {
    this.burst(this.soft, p, n, { spread: 2 * s, vel: _s.set(0, 2.5, 0).clone(), jitter: 0.4 * s,
      color: '#ffffff', colorEnd: '#d8e2e8', size: 0.5 * s, sizeEnd: 2.2 * s, lifeMin: 0.9, lifeMax: 1.6, alpha: 0.55, drag: 1.8, gravity: -1 });
  }

  splash(p, n = 16, s = 1, vel = null) {
    this.burst(this.soft, p, n, { spread: 4 * s, vel: vel || _s.set(0, 4 * s, 0).clone(), jitter: 0.2,
      color: '#d9f2ff', colorEnd: '#6fbfe8', size: 0.16 * s, sizeEnd: 0.06, lifeMin: 0.4, lifeMax: 0.9, alpha: 0.85, gravity: 16 });
  }

  wind(p, dir, n = 20, speed = 18) {
    this.burst(this.soft, p, n, { spread: 2.6, vel: _s.copy(dir).multiplyScalar(speed).clone(), jitter: 0.3,
      color: '#ffffff', colorEnd: '#e4f2ff', size: 0.25, sizeEnd: 1.3, lifeMin: 0.3, lifeMax: 0.55, alpha: 0.22, drag: 3 });
  }

  // Yayılan halka: şok dalgası (zeminde) ya da rüzgar halkası (havada, hızla ilerler)
  ring(pos, normal, r0, r1, dur, color, opacity = 0.6, vel = null, additive = false) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: true });
    const m = new THREE.Mesh(this.ringGeo, mat);
    m.position.copy(pos);
    m.lookAt(_p.copy(pos).add(normal));
    m.scale.setScalar(r0);
    this.game.scene.add(m);
    this.rings.push({ m, r0, r1, t: 0, dur, opacity, vel: vel ? vel.clone() : null });
  }

  flash(pos, color = '#ffaa55', intensity = 60, dur = 0.15, distance = 14) {
    let l = this.lights[0];
    for (const x of this.lights) if (x.intensity < l.intensity) l = x;
    l.position.copy(pos); l.color.set(color); l.distance = distance;
    l.userData.t = 0; l.userData.dur = dur; l.userData.peak = intensity;
    l.intensity = intensity;
  }

  update(dt) {
    this.glow.update(dt);
    this.soft.update(dt);
    this.debrisSys.update(dt);
    for (const r of this.rings) {
      r.t += dt;
      const k = Math.min(1, r.t / r.dur);
      r.m.scale.setScalar(r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - k, 2)));
      r.m.material.opacity = r.opacity * (1 - k);
      if (r.vel) r.m.position.addScaledVector(r.vel, dt);
      if (k >= 1) { r.m.removeFromParent(); r.m.material.dispose(); }
    }
    this.rings = this.rings.filter((r) => r.t < r.dur);
    for (const l of this.lights) {
      if (l.intensity <= 0) continue;
      l.userData.t += dt;
      l.intensity = Math.max(0, l.userData.peak * (1 - l.userData.t / l.userData.dur));
    }
  }

  setViewport(height, fov) {
    const s = height / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    this.glow.setScale(s); this.soft.setScale(s);
  }
}
