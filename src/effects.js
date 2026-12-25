import * as THREE from 'three';
import { makeGlowTexture } from './utils.js';

const POOL_SIZE = 80;
const GRAVITY = -6;

/**
 * Small additive sprite particle pool for muzzle flashes and (later) hit sparks.
 */
export class Effects {
  constructor(scene) {
    const tex = makeGlowTexture();
    this.particles = [];
    for (let i = 0; i < POOL_SIZE; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      scene.add(sprite);
      this.particles.push({
        sprite,
        active: false,
        velocity: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        baseScale: 1,
      });
    }
    this._cursor = 0;
  }

  /** Grab the next free particle from the pool, or null when exhausted. */
  _alloc() {
    for (let k = 0; k < POOL_SIZE; k++) {
      const cand = this.particles[(this._cursor + k) % POOL_SIZE];
      if (!cand.active) {
        this._cursor = (this._cursor + k + 1) % POOL_SIZE;
        return cand;
      }
    }
    return null;
  }

  /** Spawn `count` short-lived glowing particles at `position`. */
  burst(position, color, count = 4, scale = 0.5) {
    for (let n = 0; n < count; n++) {
      const p = this._alloc();
      if (!p) return; // pool exhausted; drop the effect

      p.active = true;
      p.sprite.visible = true;
      p.sprite.position.copy(position);
      p.sprite.material.color.set(color);
      p.sprite.material.opacity = 1;
      p.baseScale = scale * (0.7 + Math.random() * 0.6);
      p.sprite.scale.setScalar(p.baseScale);
      p.velocity.set(
        (Math.random() - 0.5) * 3,
        Math.random() * 2.2,
        (Math.random() - 0.5) * 3
      );
      p.maxLife = 0.22 + Math.random() * 0.15;
      p.life = p.maxLife;
    }
  }

  /**
   * Pickup pop: a tighter, upward-flying burst with a longer fade — used for
   * +1 pad collection so the pickup reads as a satisfying blue "pop".
   */
  pickupBurst(position, color, count = 12) {
    for (let n = 0; n < count; n++) {
      const p = this._alloc();
      if (!p) return; // pool exhausted; drop the effect

      p.active = true;
      p.sprite.visible = true;
      p.sprite.position.copy(position);
      p.sprite.material.color.set(color);
      p.sprite.material.opacity = 1;
      p.baseScale = 0.55 * (0.7 + Math.random() * 0.6);
      p.sprite.scale.setScalar(p.baseScale);
      p.velocity.set(
        (Math.random() - 0.5) * 1.6,
        2.6 + Math.random() * 2.0, // strong upward kick
        (Math.random() - 0.5) * 1.6
      );
      p.maxLife = 0.4 + Math.random() * 0.2;
      p.life = p.maxLife;
    }
  }

  /** Quick white hit flash — one big short-lived spark at `position`. */
  hitFlash(position) {
    this.burst(position, 0xffffff, 1, 0.9);
  }

  /** Deactivate every particle (used when resetting a run). */
  reset() {
    for (const p of this.particles) {
      p.active = false;
      p.sprite.visible = false;
    }
  }

  update(dt) {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      p.velocity.y += GRAVITY * dt;
      p.sprite.position.addScaledVector(p.velocity, dt);
      const t = p.life / p.maxLife;
      p.sprite.material.opacity = t;
      p.sprite.scale.setScalar(p.baseScale * (0.5 + 0.5 * t));
    }
  }
}