import * as THREE from 'three';
import { SETTINGS } from './settings.js';
import { clamp } from './utils.js';

// Shared geometry / materials — every soldier reuses these
const BODY_GEO = new THREE.CapsuleGeometry(0.26, 0.5, 4, 10);
const HEAD_GEO = new THREE.SphereGeometry(0.2, 12, 10);
const GUN_GEO = new THREE.BoxGeometry(0.08, 0.08, 0.5);
const BODY_MAT = new THREE.MeshStandardMaterial({ color: SETTINGS.colors.soldierBody, roughness: 0.6 });
const HEAD_MAT = new THREE.MeshStandardMaterial({ color: SETTINGS.colors.soldierHead, roughness: 0.8 });
const GUN_MAT = new THREE.MeshStandardMaterial({ color: SETTINGS.colors.soldierGun, roughness: 0.5 });

function buildSoldier() {
  const g = new THREE.Group();

  const body = new THREE.Mesh(BODY_GEO, BODY_MAT);
  body.position.y = 0.55;
  g.add(body);

  const head = new THREE.Mesh(HEAD_GEO, HEAD_MAT);
  head.position.y = 1.08;
  g.add(head);

  const gun = new THREE.Mesh(GUN_GEO, GUN_MAT);
  gun.position.set(0.18, 0.78, -0.28);
  g.add(gun);

  g.userData.spawnT = 0; // scale-in animation timer
  g.scale.setScalar(0.01);
  return g;
}

/**
 * Hexagonal ring packing: ring 0 = 1 slot at center, ring k = 6k slots on a
 * circle of radius k * spacing. Slots are filled ring by ring.
 */
function computeSlots(count, spacing) {
  const slots = [{ x: 0, z: 0 }];
  let ring = 1;
  while (slots.length < count) {
    const r = ring * spacing;
    const n = ring * 6;
    for (let i = 0; i < n && slots.length < count; i++) {
      const a = (i / n) * Math.PI * 2;
      slots.push({ x: Math.cos(a) * r, z: Math.sin(a) * r });
    }
    ring++;
  }
  return slots;
}

/**
 * Player squad: marches forward along -Z, steers laterally, keeps a tight
 * hexagonal formation, and auto-fires projectiles with a staggered cadence.
 */
export class Crowd {
  constructor(scene, projectiles, effects) {
    this.projectiles = projectiles;
    this.effects = effects;

    this.group = new THREE.Group();
    scene.add(this.group);

    this.center = new THREE.Vector3(0, 0, SETTINGS.crowd.startZ);
    this.targetX = 0;
    this.keyDir = 0; // -1 left, +1 right, 0 none (set by main.js input)
    this.zLimit = null; // forward stop line (e.g. in front of the boss)
    this.laneSide = 0; // locked lane inside divider sections: -1 left, 0 free, +1 right

    this.soldiers = [];
    this.slots = [];
    this.fireTimer = 0;
    this.fireCursor = 0;

    // Runtime weapon state (modified by barrel upgrade pickups)
    this.fireRateFactor = 1; // interval multiplier; < 1 = faster
    this.spreadCount = 1; // bullets per shot

    this.setCount(SETTINGS.crowd.initialSoldiers);
  }

  /** Dynamically grow/shrink the squad (gates call this). */
  setCount(n) {
    const c = SETTINGS.crowd;
    n = clamp(Math.round(n), 0, c.maxSoldiers);

    while (this.soldiers.length < n) {
      const s = buildSoldier();
      this.group.add(s);
      this.soldiers.push(s);
    }
    while (this.soldiers.length > n) {
      const s = this.soldiers.pop();
      this.group.remove(s);
    }
    this.slots = computeSlots(this.soldiers.length, c.soldierSpacing);
  }

  addSoldiers(n) {
    this.setCount(this.soldiers.length + n);
  }

  /** Number of soldiers on one side of the bridge centerline (x = 0). */
  countSide(isLeft) {
    let n = 0;
    for (const s of this.soldiers) {
      if ((s.position.x < 0) === isLeft) n++;
    }
    return n;
  }

  /** Multiply only the soldiers on one side (x2 gate panels). */
  multiplySide(isLeft, factor) {
    const n = this.countSide(isLeft);
    this.addSoldiers(Math.round(n * (factor - 1)));
  }

  /** Remove up to `n` soldiers, preferring the given side (-N gate panels). */
  removeSide(isLeft, n) {
    let removed = 0;
    for (let i = this.soldiers.length - 1; i >= 0 && removed < n; i--) {
      const s = this.soldiers[i];
      if ((s.position.x < 0) !== isLeft) continue;
      this.effects.burst(s.position, SETTINGS.colors.soldierBody, 4, 0.5);
      this.group.remove(s);
      this.soldiers.splice(i, 1);
      removed++;
    }
    if (removed > 0) {
      this.slots = computeSlots(this.soldiers.length, SETTINGS.crowd.soldierSpacing);
    }
  }

  /** Remove one soldier at random (1-to-1 clash with an enemy). */
  loseSoldier() {
    if (this.soldiers.length === 0) return;
    const i = Math.floor(Math.random() * this.soldiers.length);
    const s = this.soldiers[i];
    this.effects.burst(s.position, SETTINGS.colors.soldierBody, 4, 0.5);
    this.group.remove(s);
    this.soldiers.splice(i, 1);
    this.slots = computeSlots(this.soldiers.length, SETTINGS.crowd.soldierSpacing);
  }

  /** Reset the squad to its initial state for a fresh run. */
  reset() {
    this.center.set(0, 0, SETTINGS.crowd.startZ);
    this.targetX = 0;
    this.keyDir = 0;
    this.zLimit = null;
    this.laneSide = 0;
    this.fireRateFactor = 1;
    this.spreadCount = 1;
    this.fireTimer = 0;
    this.fireCursor = 0;
    this.setCount(SETTINGS.crowd.initialSoldiers);
  }

  /** Apply a weapon upgrade dropped by a destroyed barrel. */
  applyUpgrade(type) {
    const u = SETTINGS.upgrades;
    if (type === 'fireRate') {
      this.fireRateFactor = Math.max(u.minFireRateFactor, this.fireRateFactor * u.fireRateFactor);
    } else if (type === 'spread') {
      this.spreadCount = Math.min(u.maxSpread, this.spreadCount + 1);
    }
  }

  /** Horizontal drag in screen pixels. */
  steerByDrag(dxPixels) {
    this.targetX += dxPixels * SETTINGS.crowd.dragSensitivity;
    // Clamp immediately on every pointer move: overshoot past a railing must
    // never accumulate, or steering away from the railing would spend ~1s
    // unwinding the stale overshoot (dead-zone lag).
    const bounds = this._laneBoundsAt(this.center.z);
    this.targetX = clamp(this.targetX, bounds.minX, bounds.maxX);
  }

  update(dt) {
    const c = SETTINGS.crowd;
    const prevZ = this.center.z;

    // Keyboard steering feeds into the same target position
    if (this.keyDir !== 0) {
      this.targetX += this.keyDir * c.keySteerSpeed * dt;
    }
    // Clamp the steering target to the active lane bounds every frame (and in
    // steerByDrag) so dragging past a railing never accumulates overshoot —
    // steering away from a railing responds instantaneously, with zero
    // dead-zone lag.
    let bounds = this._laneBoundsAt(this.center.z);
    this.targetX = clamp(this.targetX, bounds.minX, bounds.maxX);

    // Smoothly slide the squad center toward the target
    const lerp = 1 - Math.exp(-10 * dt);
    this.center.x += (this.targetX - this.center.x) * lerp;
    this.center.z -= c.speed * dt;
    if (this.zLimit !== null && this.center.z < this.zLimit) {
      this.center.z = this.zLimit; // stopped in front of the boss
    }

    // Lane dividers: lock into the entered lane, block clipping through
    this._updateLaneLock(prevZ);

    // Re-read the bounds after the lane lock (laneSide may have just changed).
    // Generalized lane bounds: the outer railings always apply; inside a
    // divider section the locked lane's divider side closes the other edge.
    // These are soldier-center limits — the rail inner face ∓ soldierRadius.
    bounds = this._laneBoundsAt(this.center.z);
    const avail = Math.max(0.001, bounds.maxX - bounds.minX);
    let fMinX = 0;
    let fMaxX = 0;
    for (const slot of this.slots) {
      if (slot.x < fMinX) fMinX = slot.x;
      if (slot.x > fMaxX) fMaxX = slot.x;
    }
    const squeeze = Math.min(1, avail / Math.max(0.001, fMaxX - fMinX));
    const zStretch = squeeze < 1 ? Math.min(c.maxZStretch, 1 / squeeze) : 1;

    // Position soldiers on their formation slots (with scale-in pop).
    // Visual wall squish: the formation is anchored at the squad center and
    // every soldier's world X (center.x + slot.x) is clamped inside the
    // active lane [minX + soldierRadius, maxX - soldierRadius] — the bounds
    // above already include the radius. Whenever a soldier gets pushed
    // inward against a wall, its Z offset is redistributed proportionally to
    // the push (capped by crowd.maxZStretch) so the circular squad visibly
    // flattens into a dense vertical column along the railing / divider.
    const half = SETTINGS.bridge.dividerHalfWidth;
    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      const slot = this.slots[i];
      const rawX = this.center.x + slot.x;
      let sx = clamp(rawX, bounds.minX, bounds.maxX);
      const baseSz = this.center.z + slot.z * zStretch;
      // Safety clamp: keep soldiers out of the center divider while their own
      // z is inside a divider section (the formation can straddle section edges).
      if (this._inDividerSection(baseSz)) {
        const side = this.laneSide !== 0 ? this.laneSide : (sx < 0 ? -1 : 1);
        sx = side < 0 ? Math.min(sx, -half) : Math.max(sx, half);
      }
      // Proportional Z redistribution for wall-pressed soldiers: the deeper
      // the inward push against the wall, the further the slot spreads along Z.
      const push = Math.abs(rawX - sx);
      const zScale = push > 1e-4 ? clamp(1 + push / c.soldierSpacing, 1, c.maxZStretch) : 1;
      const sz = this.center.z + slot.z * zStretch * zScale;
      s.position.set(sx, 0, sz);

      if (s.userData.spawnT < 1) {
        s.userData.spawnT = Math.min(1, s.userData.spawnT + dt * 4);
        const t = s.userData.spawnT;
        s.scale.setScalar(0.01 + 0.99 * (1 - (1 - t) * (1 - t))); // ease-out
      }
    }

    this._updateFiring(dt);
  }

  /**
   * Lane-divider collision. When the squad center crosses into a divider
   * section it locks to the side of the centerline (x = 0) it entered from:
   * the left lane is clamped to x <= -dividerHalfWidth, the right lane to
   * x >= +dividerHalfWidth, so neither the squad nor its soldiers can clip
   * through the center railing. The lock releases after the last section.
   */
  _updateLaneLock(prevZ) {
    const secs = SETTINGS.bridge.dividerSections;
    let inside = false;

    for (const sec of secs) {
      if (prevZ > sec.zStart && this.center.z <= sec.zStart) {
        this.laneSide = this.center.x < 0 ? -1 : 1; // entered: lock current side
      }
      if (this.center.z <= sec.zStart && this.center.z >= sec.zEnd) {
        inside = true;
        if (this.laneSide === 0) this.laneSide = this.center.x < 0 ? -1 : 1;
      }
    }

    if (!inside) this.laneSide = 0; // before or past every divider section

    if (this.laneSide === 0) return;
    const half = SETTINGS.bridge.dividerHalfWidth;
    if (this.laneSide < 0) {
      this.targetX = Math.min(this.targetX, -half);
      this.center.x = Math.min(this.center.x, -half);
    } else {
      this.targetX = Math.max(this.targetX, half);
      this.center.x = Math.max(this.center.x, half);
    }
  }

  /** True when a z coordinate falls inside one of the bridge divider sections. */
  _inDividerSection(z) {
    for (const sec of SETTINGS.bridge.dividerSections) {
      if (z <= sec.zStart && z >= sec.zEnd) return true;
    }
    return false;
  }

  /**
   * Generalized lateral lane bounds `{ minX, maxX }` for soldier centers at a
   * given z: the outer railings always apply (rail inner face + soldier
   * radius), and inside a divider section the locked lane's divider side
   * closes the edge facing the center rail.
   */
  _laneBoundsAt(z) {
    const b = SETTINGS.bridge;
    const rail = b.width / 2 - b.railInnerX - SETTINGS.crowd.soldierRadius;
    let minX = -rail;
    let maxX = rail;
    if (this._inDividerSection(z)) {
      const side = this.laneSide !== 0 ? this.laneSide : (this.center.x < 0 ? -1 : 1);
      if (side < 0) maxX = Math.min(maxX, -b.dividerHalfWidth);
      else minX = Math.max(minX, b.dividerHalfWidth);
    }
    return { minX, maxX };
  }

  _updateFiring(dt) {
    if (this.soldiers.length === 0) return;
    const c = SETTINGS.crowd;
    const u = SETTINGS.upgrades;
    const interval = this.fireRateFactor / (c.fireRate * this.soldiers.length); // round-robin cadence

    this.fireTimer += dt;
    while (this.fireTimer >= interval) {
      this.fireTimer -= interval;
      const s = this.soldiers[this.fireCursor];
      this.fireCursor = (this.fireCursor + 1) % this.soldiers.length;

      const muzzle = new THREE.Vector3(
        s.position.x + 0.18,
        SETTINGS.projectiles.muzzleY,
        s.position.z - 0.55
      );

      // Spread shot: fan of bullets with lateral offsets
      const n = this.spreadCount;
      for (let k = 0; k < n; k++) {
        const off = (k - (n - 1) / 2) * u.spreadOffset;
        this.projectiles.fire(muzzle.x + off, muzzle.y, muzzle.z);
      }
      this.effects.burst(muzzle, SETTINGS.colors.bullet, 2, 0.35);
    }
  }
}