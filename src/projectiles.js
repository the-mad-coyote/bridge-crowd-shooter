import * as THREE from 'three';
import { SETTINGS } from './settings.js';

/**
 * Pooled bullet system. Bullets travel forward (-Z); no allocations at runtime.
 */
export class ProjectileSystem {
  constructor(scene) {
    const p = SETTINGS.projectiles;
    this.speed = p.speed;
    this.maxDistance = p.maxDistance;

    const geo = new THREE.SphereGeometry(0.09, 6, 6);
    const mat = new THREE.MeshBasicMaterial({ color: SETTINGS.colors.bullet });
    // v1.8.0: one InstancedMesh for the whole pool; inactive slots are
    // zero-scale matrices. Pool semantics / round-robin cursor unchanged.
    this.inst = new THREE.InstancedMesh(geo, mat, p.poolSize);
    this.inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.inst.frustumCulled = false;
    scene.add(this.inst);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._hitPos = new THREE.Vector3();
    this.pool = [];
    for (let i = 0; i < p.poolSize; i++) {
      this._write(i, 0, 0, 0, 0);
      this.pool.push({ active: false, traveled: 0, x: 0, y: 0, z: 0, dx: 0, dz: -1, dmgMult: 1 });
    }
    this.inst.instanceMatrix.needsUpdate = true;
    this._cursor = 0;

    /** Optional callback: (position) => boolean. Return true to consume the bullet. */
    this.onHit = null;
  }

  _write(i, x, y, z, scale) {
    this._m.compose(this._hitPos.set(x, y, z), this._q.identity(), this._s.setScalar(scale));
    this.inst.setMatrixAt(i, this._m);
  }

  _deactivate(i, b) {
    b.active = false;
    this._write(i, b.x, b.y, b.z, 0);
    this.inst.instanceMatrix.needsUpdate = true;
  }

  /** Fire a bullet from (x, y, z) along (dirX, dirZ) (default -Z). Silently skips if pool is exhausted. */
  fire(x, y, z, dirX = 0, dirZ = -1, dmgMult = 1) {
    // Round-robin scan so all pool entries get used evenly
    for (let n = 0; n < this.pool.length; n++) {
      const i = (this._cursor + n) % this.pool.length;
      const b = this.pool[i];
      if (b.active) continue;
      this._cursor = (i + 1) % this.pool.length;
      b.active = true;
      b.traveled = 0;
      b.x = x; b.y = y; b.z = z;
      const len = Math.hypot(dirX, dirZ) || 1; b.dx = dirX / len; b.dz = dirZ / len; b.dmgMult = dmgMult;
      this._write(i, x, y, z, 1);
      this.inst.instanceMatrix.needsUpdate = true;
      return;
    }
  }

  /** Deactivate every pooled bullet (used when resetting a run). */
  reset() {
    for (let i = 0; i < this.pool.length; i++) {
      this.pool[i].active = false;
      this._write(i, 0, 0, 0, 0);
    }
    this.inst.instanceMatrix.needsUpdate = true;
  }

  update(dt) {
    for (let i = 0; i < this.pool.length; i++) {
      const b = this.pool[i];
      if (!b.active) continue;
      const step = this.speed * dt;
      b.x += b.dx * step; b.z += b.dz * step;
      b.traveled += step;
      this._hitPos.set(b.x, b.y, b.z);
      if (this.onHit && this.onHit(this._hitPos, b.dmgMult)) {
        this._deactivate(i, b);
        continue;
      }
      if (b.traveled >= this.maxDistance) {
        this._deactivate(i, b);
        continue;
      }
      this._write(i, b.x, b.y, b.z, 1);
      this.inst.instanceMatrix.needsUpdate = true;
    }
  }
}