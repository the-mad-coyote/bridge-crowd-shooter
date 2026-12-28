import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SETTINGS } from './settings.js';
import { clamp, inDividerSection } from './utils.js';
import { playShoot, playFootstep } from './sfx.js';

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
  body.castShadow = true;
  body.position.y = 0.55;
  g.add(body);

  const head = new THREE.Mesh(HEAD_GEO, HEAD_MAT);
  head.position.y = 1.08; // v1.8.0: only the main body casts a shadow
  g.add(head);

  const gun = new THREE.Mesh(GUN_GEO, GUN_MAT);
  gun.position.set(0.18, 0.78, -0.28);
  g.add(gun);

  g.userData.spawnT = 0; // scale-in animation timer
  g.scale.setScalar(0.01);
  return g;
}

// --- Animated 3D soldier model -------------------------------------------------
// Module-level template state, mirroring the alien pattern in enemies.js.
const soldierState = {
  template: null, // character-soldier.glb scene (skeleton root)
  weaponTemplate: null, // weapon-shooter.glb scene (grip at origin, barrel +Z)
  clips: [],
  walkClip: null, // walk/sprint clip with the arm tracks stripped
  scale: 1,
  baseY: 0,
  failed: false,
};

// Rifle grip point in arm-right bone space (measured from the glb: the mitten
// hand centroid sits at ≈ (-0.278, -0.176, 0.063); the grip is slightly inboard).
const WEAPON_GRIP = { x: -0.26, y: -0.176, z: 0.07 };
// Yaw that points the weapon's +Z barrel along the arm (-X in bone space).
const WEAPON_YAW = -Math.PI / 2;

function _loadGlb(url) {
  return new Promise((resolve, reject) => {
    new GLTFLoader().load(url, resolve, undefined, reject);
  });
}

/** Pick the first clip whose name matches, falling back to any clip. */
function _pickSoldierClip(names) {
  for (const n of names) {
    const c = soldierState.clips.find((c) => c.name === n);
    if (c) return c;
  }
  return soldierState.clips[0] || null;
}

/**
 * Strip the arm-* tracks from a locomotion clip so the walk animation never
 * fights the steady rifle-hold pose for the arms (the hold clip owns them).
 */
function _stripArmTracks(clip) {
  const tracks = clip.tracks.filter((t) => !t.name.startsWith('arm-'));
  if (tracks.length === 0 || tracks.length === clip.tracks.length) return clip;
  return new THREE.AnimationClip(clip.name + '-legs', clip.duration, tracks);
}

export const soldierReady = Promise.all([
  _loadGlb(SETTINGS.crowd.model.url),
  _loadGlb(SETTINGS.crowd.model.weaponUrl),
])
  .then(([soldierGltf, weaponGltf]) => {
    // Normalize the template so clones match the enemy alien height.
    const box = new THREE.Box3().setFromObject(soldierGltf.scene);
    const height = Math.max(box.max.y - box.min.y, 1e-4);
    soldierState.template = soldierGltf.scene;
    soldierState.weaponTemplate = weaponGltf.scene;
    soldierState.clips = soldierGltf.animations || [];
    soldierState.scale = SETTINGS.crowd.model.height / height;
    soldierState.baseY = -box.min.y * soldierState.scale;
    const cfg = SETTINGS.crowd.model;
    const walk = _pickSoldierClip([cfg.walkClip, cfg.sprintClip]);
    soldierState.walkClip = walk ? _stripArmTracks(walk) : null;
  })
  .catch(() => {
    soldierState.failed = true; // keep the blue primitive fallback
  });

let _weaponPartsCache = null;
/** Merge the rifle template's static meshes into one geometry per material
 *  (baked in template space; cached once, shared by every soldier). Falls
 *  back to the unmerged clone parts if any geometry cannot be merged. */
function _mergedWeaponParts() {
  if (_weaponPartsCache) return _weaponPartsCache;
  const tpl = soldierState.weaponTemplate;
  tpl.updateMatrixWorld(true);
  const byMat = new Map();
  tpl.traverse((o) => {
    if (!o.isMesh) return;
    let geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(geo);
  });
  const parts = [];
  for (const [material, geos] of byMat) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (merged) parts.push({ geometry: merged, material });
    else for (const g of geos) parts.push({ geometry: g, material });
  }
  _weaponPartsCache = parts;
  return parts;
}

/**
 * Build one animated 3D soldier: a SkeletonUtils.clone of the soldier glb
 * (scaled to world height, ground-aligned, turned to face the -Z march
 * direction) carrying a cloned rifle gripped in the right hand, plus a
 * per-soldier AnimationMixer: the legs-only walk clip loops at a random
 * phase while the 'holding-right' rifle-hold pose layers over the arms.
 */
function buildModelSoldier() {
  const g = new THREE.Group();

  const body = skeletonClone(soldierState.template);
  body.scale.setScalar(soldierState.scale);
  body.position.y = soldierState.baseY;
  body.rotation.y = Math.PI; // the model natively faces +Z; the squad marches -Z
  g.add(body);

  // Rifle: grip at the measured hand point, barrel rotated onto the arm axis.
  // v1.8.0: merged static sub-geometries (one mesh per material, cached from
  // the template) instead of a multi-mesh clone — same grip/yaw/muzzle.
  const weapon = new THREE.Group();
  weapon.position.set(WEAPON_GRIP.x, WEAPON_GRIP.y, WEAPON_GRIP.z);
  weapon.rotation.y = WEAPON_YAW;
  for (const part of _mergedWeaponParts()) weapon.add(new THREE.Mesh(part.geometry, part.material));
  const armRight = body.getObjectByName('arm-right');
  (armRight || body).add(weapon);

  // v1.8.0: only the main (first) SkinnedMesh casts a shadow; submeshes and
  // the rifle do not. Walk/sprint mixers and the arm-right rifle are untouched.
  let mainBody = true;
  body.traverse((o) => {
    if (o.isSkinnedMesh) {
      o.castShadow = mainBody;
      mainBody = false;
    } else if (o.isMesh) {
      o.castShadow = false;
    }
  });

  // Muzzle marker just past the barrel tip — bullets spawn from the rifle.
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.02, 0.24);
  weapon.add(muzzle);

  if (soldierState.clips.length > 0) {
    const mixer = new THREE.AnimationMixer(body);
    if (soldierState.walkClip) {
      const walk = mixer.clipAction(soldierState.walkClip);
      walk.play();
      walk.time = Math.random() * soldierState.walkClip.duration; // desync the march
    }
    // Exact-name hold pose only — never fall back to another clip here, or a
    // full-body locomotion clip would fight the stripped walk for the arms.
    const holdClip = soldierState.clips.find((c) => c.name === SETTINGS.crowd.model.holdClip);
    if (holdClip) {
      const hold = mixer.clipAction(holdClip);
      hold.play();
    }
    // One-shot recoil overlay, restarted per shot from _updateFiring. Bound
    // after the hold action so it wins the bone blend while playing; LoopOnce
    // without clamping lets the hold pose take back over when it finishes.
    const shootClip = soldierState.clips.find((c) => c.name === SETTINGS.crowd.model.shootClip);
    if (shootClip) {
      const shoot = mixer.clipAction(shootClip);
      shoot.loop = THREE.LoopOnce;
      shoot.clampWhenFinished = false;
      g.userData.shootAction = shoot;
    }
    // v1.9.3: optional die/fall clip (case-insensitive); fallback is the
    // procedural collapse in _spawnDeath / updateDying.
    const dieClip = soldierState.clips.find((c) => /^(die|fall|death)/i.test(c.name));
    if (dieClip) {
      const die = mixer.clipAction(dieClip);
      die.loop = THREE.LoopOnce;
      die.clampWhenFinished = true;
      g.userData.dieAction = die;
    }
    g.userData.mixer = mixer;
  }

  g.userData.muzzle = muzzle;
  g.userData.body = body; // v1.10.0: yaw applied here (native +Z, PI = -Z)
  g.userData.model = true;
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

// Scratch muzzle position for firing — zero per-frame allocation
// (effects.burst copies the position, projectiles.fire takes scalars).
const _muzzle = new THREE.Vector3();

/**
 * Player squad: marches forward along -Z, steers laterally, keeps a tight
 * hexagonal formation, and auto-fires projectiles with a staggered cadence.
 * Once character-soldier.glb loads, every soldier is an animated 3D model
 * carrying a rifle (see buildModelSoldier); the blue primitive capsules are
 * kept strictly as an error fallback for load failures.
 */
export class Crowd {
  constructor(scene, projectiles, effects) {
    this.projectiles = projectiles;
    this.effects = effects;

    this.group = new THREE.Group();
    scene.add(this.group);

    this.holdLine = false; // v1.10.0: retained for compat; squad never halts for it
    this.targetProvider = null; // v1.10.0: () => [{x,z}] set by main.js (EnemyManager)
    this.center = new THREE.Vector3(0, 0, SETTINGS.crowd.startZ);
    this.targetX = 0;
    this.keyDir = 0; // -1 left, +1 right, 0 none (set by main.js input)
    this.zLimit = null; // forward stop line (e.g. in front of the boss)
    this.laneSide = 0; // locked lane inside divider sections: -1 left, 0 free, +1 right
    this.clashDrag = 0; // v1.11.0: smoothed 0..clash.maxDrag, set by EnemyManager
    this.clashContacts = 0; // distinct alive enemies in physical contact
    this.godMode = false; // v1.11.2: dev-mode invulnerability (0 key)

    this.soldiers = [];
    this.dying = []; // v1.9.3: collapsing meshes, kept in scene until fall ends
    this.slots = [];
    this.fireTimer = 0;
    this.fireCursor = 0;
    this._stepTimer = 0; // v1.6.1: running footstep cadence

    // Runtime weapon state (modified by barrel upgrade pickups)
    this.fireRateFactor = 1; // interval multiplier; < 1 = faster
    this.spreadCount = 1; // bullets per shot

    this.setCount(SETTINGS.crowd.initialSoldiers);

    // Upgrade any primitive soldiers built before the glb finished loading.
    soldierReady.then(() => this._upgradeSoldiersToModel());
  }

  /** Dynamically grow/shrink the squad (gates call this). */
  setCount(n) {
    const c = SETTINGS.crowd;
    n = clamp(Math.round(n), 0, c.maxSoldiers);

    while (this.soldiers.length < n) {
      const s = soldierState.template ? buildModelSoldier() : buildSoldier();
      this.group.add(s);
      this.soldiers.push(s);
    }
    while (this.soldiers.length > n) {
      this._spawnDeath(this.soldiers.pop());
    }
    this.slots = computeSlots(this.soldiers.length, c.soldierSpacing);
    // Place every soldier on its formation slot immediately. Newly added
    // soldiers (gate +N panels, +1 pads) would otherwise sit at the origin
    // until the next update() — and x = 0 counts as the RIGHT side, so a
    // `sub` panel on the same gate would subtract the just-added soldiers
    // instead of the squad's real right-side soldiers (v1.1.4 red-gate fix).
    for (let i = 0; i < this.soldiers.length; i++) {
      const slot = this.slots[i];
      this.soldiers[i].position.set(this.center.x + slot.x, 0, this.center.z + slot.z);
    }
  }

  /** v1.9.1: remove up to n soldiers (barrel contact detonation). */
  remove(n) { if (this.godMode) return; this.setCount(this.soldiers.length - Math.max(0, Math.round(n))); }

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
    // Oldest-first: subtract the squad's established soldiers on this side,
    // not the newest arrivals (v1.1.4: end-iteration let a `sub` panel eat
    // soldiers added by the +N panel of the same gate).
    for (let i = 0; i < this.soldiers.length && removed < n; i++) {
      const s = this.soldiers[i];
      if ((s.position.x < 0) !== isLeft) continue;
      this._spawnDeath(s);
      this.soldiers.splice(i, 1);
      i--; // the array shifted left after the splice
      removed++;
    }
    if (removed > 0) {
      this.slots = computeSlots(this.soldiers.length, SETTINGS.crowd.soldierSpacing);
    }
  }

  /** Remove one soldier at random (1-to-1 clash with an enemy). */
  loseSoldier() {
    if (this.godMode || this.soldiers.length === 0) return; // v1.11.2: God Mode
    const i = Math.floor(Math.random() * this.soldiers.length);
    const s = this.soldiers[i];
    this._spawnDeath(s);
    this.soldiers.splice(i, 1);
    this.slots = computeSlots(this.soldiers.length, SETTINGS.crowd.soldierSpacing);
  }

  /** v1.9.6: barrel blast kills nearest `n` soldiers with radial knockback. */
  blastKill(n, ox, oz) {
    if (this.godMode) return; // v1.11.2: God Mode
    const sorted = [...this.soldiers].sort((a, b) =>
      ((a.position.x - ox) ** 2 + (a.position.z - oz) ** 2) - ((b.position.x - ox) ** 2 + (b.position.z - oz) ** 2));
    for (const s of sorted.slice(0, Math.max(0, Math.round(n)))) {
      this._spawnDeath(s, { blastFrom: { x: ox, z: oz } });
      this.soldiers.splice(this.soldiers.indexOf(s), 1);
    }
    if (n > 0) this.slots = computeSlots(this.soldiers.length, SETTINGS.crowd.soldierSpacing);
  }

  /** v1.9.3: keep a dying mesh in the scene and collapse it over ~0.55s. */
  _spawnDeath(s, { blastFrom = null } = {}) {
    if (!s) return;
    this.effects.burst(s.position, SETTINGS.colors.soldierBody, 4, 0.5);
    if (s.userData.mixer) { s.userData.mixer.stopAllAction(); s.userData.mixer.timeScale = 0; }
    s.userData.frozen = true;
    // v1.9.6: fall away from blast origin, else radially outward from squad center.
    const ox = blastFrom ? blastFrom.x : this.center.x, oz = blastFrom ? blastFrom.z : this.center.z;
    let dx = s.position.x - ox, dz = s.position.z - oz;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) { const a = Math.random() * Math.PI * 2; dx = Math.cos(a); dz = Math.sin(a); }
    else { dx /= len; dz /= len; }
    const blast = Boolean(blastFrom);
    this.dying.push({
      mesh: s, t: 0, dir: Math.random() < 0.5 ? -1 : 1,
      yaw: Math.atan2(dx, dz), vx: dx * (blast ? SETTINGS.crowd.fallenKnockback : 0.6),
      vz: dz * (blast ? SETTINGS.crowd.fallenKnockback : 0.6),
      vy: blast ? SETTINGS.crowd.fallenKnockbackVy : 0, airborne: blast,
    });
  }

  updateDying(dt) {
    const rail = SETTINGS.bridge.width / 2 - SETTINGS.bridge.railInnerX - SETTINGS.crowd.soldierRadius;
    for (const d of this.dying) {
      d.t = Math.min(1, d.t + dt / 0.55);
      const e = 1 - (1 - d.t) * (1 - d.t);
      d.mesh.rotation.x = -Math.PI / 2 * e;
      d.mesh.rotation.z = 0.35 * d.dir * e;
      d.mesh.rotation.y = d.yaw;
      if (d.airborne) {
        d.vy -= 9.8 * dt; d.mesh.position.x += d.vx * dt; d.mesh.position.z += d.vz * dt;
        d.mesh.position.y += d.vy * dt;
        if (d.mesh.position.y <= 0.30 * e) { d.mesh.position.y = 0.30 * e; d.airborne = false; d.vx = d.vz = 0; }
      } else {
        d.mesh.position.x += d.vx * dt; d.mesh.position.z += d.vz * dt;
        d.vx *= Math.exp(-6 * dt); d.vz *= Math.exp(-6 * dt);
        d.mesh.position.y = 0.30 * e;
      }
      d.mesh.position.x = clamp(d.mesh.position.x, -rail, rail);
    }
    // v1.9.6: 2D separation so fallen bodies never clip/stack.
    const minDist = SETTINGS.crowd.fallenMinDist;
    for (let i = 0; i < this.dying.length; i++) for (let j = i + 1; j < this.dying.length; j++) {
      const a = this.dying[i].mesh.position, b = this.dying[j].mesh.position;
      let dx = b.x - a.x, dz = b.z - a.z; const dist = Math.hypot(dx, dz);
      if (dist >= minDist) continue;
      if (dist < 1e-4) { dx = 1; dz = 0; } else { dx /= dist; dz /= dist; }
      const push = (minDist - dist) / 2;
      a.x = clamp(a.x - dx * push, -rail, rail); a.z -= dz * push;
      b.x = clamp(b.x + dx * push, -rail, rail); b.z += dz * push;
    }
  }

  /** Reset the squad to its initial state for a fresh run. */
  reset() {
    for (const d of this.dying) this.group.remove(d.mesh);
    this.dying = [];
    this.holdLine = false;
    this.center.set(0, 0, SETTINGS.crowd.startZ);
    this.targetX = 0;
    this.keyDir = 0;
    this.zLimit = null;
    this.laneSide = 0;
    this.clashDrag = 0;
    this.clashContacts = 0;
    this.godMode = false; // v1.11.2: fresh run starts vulnerable
    this.fireRateFactor = 1;
    this.spreadCount = 1;
    this.fireTimer = 0;
    this.fireCursor = 0;
    this._stepTimer = 0;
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

  /**
   * Swap any primitive soldiers built before the glb finished loading for
   * animated model soldiers, preserving position and scale-in progress.
   * Called once when soldierReady resolves (no-op on load failure).
   */
  _upgradeSoldiersToModel() {
    if (soldierState.failed || !soldierState.template) return;
    for (let i = 0; i < this.soldiers.length; i++) {
      const old = this.soldiers[i];
      if (old.userData.model) continue;
      const m = buildModelSoldier();
      m.position.copy(old.position);
      m.userData.spawnT = old.userData.spawnT;
      m.scale.setScalar(old.scale.x);
      this.group.remove(old);
      this.group.add(m);
      this.soldiers[i] = m;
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

    // v1.11.0: viscous drag — sticky lateral disengagement while in a clinch.
    const dragFrac = c.clash.maxDrag > 0 ? Math.min(1, this.clashDrag / c.clash.maxDrag) : 0;
    const lateralFactor = 1 - (1 - c.clash.lateralMin) * dragFrac;
    const forwardFactor = 1 - (1 - c.clash.forwardMin) * dragFrac;
    // Keyboard steering feeds into the same target position
    if (this.keyDir !== 0) {
      this.targetX += this.keyDir * c.keySteerSpeed * lateralFactor * dt;
    }
    // Clamp the steering target to the active lane bounds every frame (and in
    // steerByDrag) so dragging past a railing never accumulates overshoot —
    // steering away from a railing responds instantaneously, with zero
    // dead-zone lag.
    let bounds = this._laneBoundsAt(this.center.z);
    this.targetX = clamp(this.targetX, bounds.minX, bounds.maxX);

    // Smoothly slide the squad center toward the target
    const lerp = 1 - Math.exp(-10 * lateralFactor * dt);
    this.center.x += (this.targetX - this.center.x) * lerp;
    this.center.z -= c.speed * forwardFactor * dt; // v1.11.0: viscous forward drag
    const stopped = this.zLimit !== null && this.center.z < this.zLimit;
    if (stopped) {
      this.center.z = this.zLimit; // stopped in front of the boss
    }

    // v1.6.1: subtle running footsteps while the squad is actually marching
    // (sfx.js throttles to 120ms and varies pitch/pan/gain per step).
    if (!stopped && this.soldiers.length > 0) {
      this._stepTimer += dt;
      if (this._stepTimer >= 0.26) {
        this._stepTimer = 0;
        playFootstep();
      }
    } else {
      this._stepTimer = 0.13; // resume mid-cadence after a stop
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

      if (s.userData.mixer) s.userData.mixer.update(dt);

      if (s.userData.spawnT < 1) {
        s.userData.spawnT = Math.min(1, s.userData.spawnT + dt * 4);
        const t = s.userData.spawnT;
        s.scale.setScalar(0.01 + 0.99 * (1 - (1 - t) * (1 - t))); // ease-out
      }
    }

    this._assignPerimeterTargets(dt);
    this._updateFiring(dt);
    this.updateDying(dt); // v1.9.3: falls continue while squad still marches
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

  _inDividerSection(z) {
    return inDividerSection(z); // v1.8.0: shared helper (see utils.js)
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

  /** v1.10.0: classify outer/inner, distribute outer soldiers over distinct
   *  nearby (<=24, 360°) targets, smooth yaw toward target or forward (PI). */
  _assignPerimeterTargets(dt) {
    const p = SETTINGS.crowd.perimeter;
    let radius = 0;
    for (const s of this.slots) radius = Math.max(radius, Math.hypot(s.x, s.z));
    const targets = this.targetProvider ? this.targetProvider() : [];
    const used = new Set();
    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      const outer = this.soldiers.length <= p.smallSquadMax || Math.hypot(this.slots[i].x, this.slots[i].z) >= radius * p.outerThreshold;
      s.userData.isOuter = outer;
      let dirX = 0, dirZ = -1;
      let turnRate = p.turnRate;
      if (outer) {
        // v1.11.1: flank/rear threats (dz>0 or lateral-dominant) within
        // flankRearRange get top priority for the nearest outer soldiers.
        const isFlankRear = (t) => { const dx = t.x - s.position.x, dz = t.z - s.position.z; return dz > 0 || Math.abs(dx) > Math.abs(dz); };
        const pick = (filter) => { let b = null, bd = Infinity; for (const t of targets) { if (used.has(t) || !filter(t)) continue; const d = Math.hypot(t.x - s.position.x, t.z - s.position.z); if (d < bd) { bd = d; b = t; } } return [b, bd]; };
        let [best, bestD] = pick((t) => isFlankRear(t) && Math.hypot(t.x - s.position.x, t.z - s.position.z) <= p.flankRearRange);
        if (best) turnRate = p.flankTurnRate;
        else [best, bestD] = pick((t) => Math.hypot(t.x - s.position.x, t.z - s.position.z) <= p.range);
        if (best) { used.add(best); const l = bestD || 1; dirX = (best.x - s.position.x) / l; dirZ = (best.z - s.position.z) / l; }
      }
      s.userData.dirX = dirX; s.userData.dirZ = dirZ;
      s.userData.dmgMult = outer ? p.outerDamage : p.innerDamage;
      const desired = Math.atan2(dirX, dirZ); // body native +Z: PI faces -Z
      const cur = s.userData.body ? s.userData.body.rotation.y : s.rotation.y;
      let diff = desired - cur;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const next = cur + diff * (1 - Math.exp(-turnRate * dt));
      if (s.userData.body) s.userData.body.rotation.y = next; else s.rotation.y = Math.atan2(-dirX, -dirZ);
    }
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

      // Model soldiers play their one-shot recoil overlay on every shot.
      if (s.userData.shootAction) s.userData.shootAction.reset().play();

      // Model soldiers fire from their rifle muzzle (world space, follows the
      // animated arm); primitive fallbacks use the fixed offset formula.
      const muzzle = _muzzle;
      if (s.userData.muzzle) {
        s.userData.muzzle.getWorldPosition(muzzle);
      } else {
        muzzle.set(s.position.x + 0.18, SETTINGS.projectiles.muzzleY, s.position.z - 0.55);
      }

      // v1.11.1: fire along the ACTUAL aimed muzzle direction (body yaw),
      // so bullets never hit enemies the soldier isn't facing.
      let dirX = s.userData.dirX ?? 0, dirZ = s.userData.dirZ ?? -1;
      if (s.userData.body) { const yaw = s.userData.body.rotation.y; dirX = Math.sin(yaw); dirZ = Math.cos(yaw); }
      const n = this.spreadCount;
      for (let k = 0; k < n; k++) {
        const off = (k - (n - 1) / 2) * u.spreadOffset;
        this.projectiles.fire(muzzle.x - dirZ * off, muzzle.y, muzzle.z + dirX * off, dirX, dirZ, s.userData.dmgMult ?? 1);
      }
      this.effects.burst(muzzle, SETTINGS.colors.bullet, 2, 0.35);
      playShoot(); // v1.6.0: procedural rifle crack (55ms throttle inside sfx)
    }
  }
}