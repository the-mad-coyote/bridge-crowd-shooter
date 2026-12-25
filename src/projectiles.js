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

    this.pool = [];
    for (let i = 0; i < p.poolSize; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.pool.push({ mesh, active: false, traveled: 0 });
    }
    this._cursor = 0;

    /** Optional callback: (position) => boolean. Return true to consume the bullet. */
    this.onHit = null;
  }

  /** Fire a bullet from (x, y, z) toward -Z. Silently skips if pool is exhausted. */
  fire(x, y, z) {
    // Round-robin scan so all pool entries get used evenly
    for (let n = 0; n < this.pool.length; n++) {
      const i = (this._cursor + n) % this.pool.length;
      const b = this.pool[i];
      if (b.active) continue;
      this._cursor = (i + 1) % this.pool.length;
      b.active = true;
      b.traveled = 0;
      b.mesh.visible = true;
      b.mesh.position.set(x, y, z);
      return;
    }
  }

  /** Deactivate every pooled bullet (used when resetting a run). */
  reset() {
    for (const b of this.pool) {
      b.active = false;
      b.mesh.visible = false;
    }
  }

  update(dt) {
    for (const b of this.pool) {
      if (!b.active) continue;
      const step = this.speed * dt;
      b.mesh.position.z -= step;
      b.traveled += step;
      if (this.onHit && this.onHit(b.mesh.position)) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }
      if (b.traveled >= this.maxDistance) {
        b.active = false;
        b.mesh.visible = false;
      }
    }
  }
}