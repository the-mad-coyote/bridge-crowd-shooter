// Two-tier alien LOD methods: near-tier SkeletonUtils clone pool + far-tier
// instanced batches, plus the per-frame `_syncAlienModels` tier manager.
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { SETTINGS } from '../settings.js';
import { DEBUG_CAPACITY, alienState, _mat4, _quat, _euler, _vPos, _vScale, _vZero } from './enemyModels.js';
import { attachAlienEyes } from './enemyEyes.js';

export const alienMethods = {

  /**
   * Build the near-tier pool: `poolSize` skeleton-safe alien clones (hidden,
   * unassigned) reused across the whole run. `SkeletonUtils.clone` deep-clones
   * the SkinnedMesh hierarchy (cloned bones + retargeted skeleton) while
   * sharing geometries/materials/textures with the template. Each clone is
   * scaled to the configured enemy height and stands on the deck. Called once
   * the .glb is available; the pool persists across reset()/rebuild() (only
   * the assignments are recycled).
   */
  _buildAlienPool() {
    if (!alienState.template || this.pool.length > 0) return;
    const cfg = SETTINGS.enemies.model;
    const size = Math.min(cfg.poolSize, Math.max(this.enemies.length, 1));
    for (let i = 0; i < size; i++) {
      const wrap = new THREE.Group();
      wrap.visible = false;
      const body = skeletonClone(alienState.template); // skeleton-safe deep clone
      body.scale.setScalar(alienState.scale);
      body.position.y = alienState.baseY;
      body.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      wrap.add(body);
      // v1.3.0: bone-bound glowing red eyes (night-only; setNight toggles).
      attachAlienEyes(body, alienState.eyeGeo, alienState.eyeMat, this._eyesNight);
      this.modelGroup.add(wrap);
      this.pool.push({ wrap, body, mixer: null, enemy: null });
    }
  },

  /**
   * Create the two far-tier InstancedMesh batches (alien body + head) from the
   * baked glb geometries and the shared 'colormap' material, and write every
   * enemy's matrix. Real 3D aliens in 2 draw calls for the whole distant
   * carpet. No-op while the .glb is still loading or if it failed.
   */
  /**
   * Zero the instance matrices of the reserved debug slots (v1.1.3).
   *
   * three.js initializes EVERY InstancedMesh matrix to the identity, so the
   * DEBUG_CAPACITY slots reserved beyond the carpet — never written until
   * `spawnDebugElite` claims one — would render full-size enemy models
   * stacked at the world origin: a "ghost soldier" sitting on top of the
   * player at run start (and after every reset/rebuild). Writing scale-0
   * matrices (the same trick `_hideEnemy` uses) keeps them invisible.
   */
  _zeroReservedSlots(inst) {
    if (!inst) return;
    _mat4.compose(_vPos.set(0, 0, 0), _quat.identity(), _vZero);
    for (let i = this._debugSlotBase; i < inst.count; i++) {
      inst.setMatrixAt(i, _mat4);
    }
  },

  _createAlienInstancedMeshes() {
    if (!alienState.bodyGeo || !alienState.headGeo || !alienState.material) return;
    if (this.alienBodyInst) return; // already built for the current carpet
    // Sized from the reserved debug base so debug-spawned elites always fit,
    // even if enemies were culled before the far tier was first built.
    const count = this._debugSlotBase + DEBUG_CAPACITY;
    this.alienBodyInst = new THREE.InstancedMesh(alienState.bodyGeo, alienState.material, count);
    this.alienHeadInst = new THREE.InstancedMesh(alienState.headGeo, alienState.material, count);
    this.alienBodyInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.alienHeadInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // v1.5.1: disable frustum culling on all far-tier batches — Three.js
    // culls an InstancedMesh by its initial origin boundingSphere, so as the
    // squad advances down -Z the whole batch gets culled and distant aliens
    // (and their glowing eyes) vanish.
    this.alienBodyInst.frustumCulled = false;
    this.alienHeadInst.frustumCulled = false;
    // v1.3.0: far-tier glowing red eye overlay (shares the head batch matrices).
    if (alienState.eyeGeoFar && alienState.eyeMat) {
      this.alienEyeInst = new THREE.InstancedMesh(alienState.eyeGeoFar, alienState.eyeMat, count);
      this.alienEyeInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.alienEyeInst.frustumCulled = false; // v1.5.1
      this.alienEyeInst.visible = this._eyesNight;
    }
    // v1.4.2: additive halo glow batch (shares the eye batch matrices).
    if (alienState.eyeGlowGeoFar && alienState.eyeGlowMat) {
      alienState.eyeGlowMat.depthTest = true; // v1.9.17: occluded by head when turned away
      this.alienEyeGlowInst = new THREE.InstancedMesh(alienState.eyeGlowGeoFar, alienState.eyeGlowMat, count);
      this.alienEyeGlowInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.alienEyeGlowInst.frustumCulled = false; // v1.5.1
      this.alienEyeGlowInst.visible = this._eyesNight;
    }
    for (const e of this.enemies) this._writeAlienMatrix(e);
    this._zeroReservedSlots(this.alienBodyInst); // v1.1.3: hide reserved debug slots
    this._zeroReservedSlots(this.alienHeadInst);
    this._zeroReservedSlots(this.alienEyeInst);
    this._zeroReservedSlots(this.alienEyeGlowInst);
    // Whole-horde bounding spheres keep frustum culling correct.
    this.alienBodyInst.computeBoundingSphere();
    this.alienHeadInst.computeBoundingSphere();
    this.group.add(this.alienBodyInst);
    this.group.add(this.alienHeadInst);
    if (this.alienEyeInst) this.group.add(this.alienEyeInst);
    if (this.alienEyeGlowInst) this.group.add(this.alienEyeGlowInst);
  },

  /**
   * Write one enemy's far-tier alien matrices at its COMPACT slot `e.index`
   * (v1.5.0). The far tier is a dense, fog-culled array: `_cullFarTier`
   * rebuilds it every frame from the living enemies inside the fog window,
   * so `e.index` is always a valid slot below `alienBodyInst.count` — no
   * gaps, no zero-scale padding, and all four batches (body/head/eyes/
   * halo) stay index-synced by construction.
   */
  _writeAlienMatrix(e, eyeIndex) {
    if (!this.alienBodyInst) return;
    const s = e.elite ? SETTINGS.enemies.elite.scale : 1;
    // v1.9.13: eyes/glow share the exact yaw (e.rotY) local space of body/head
    // — eyeGeoFar/eyeGlowGeoFar are baked in the same bind-pose frame — so
    // they face forward along the face and never lag or clip inside the head.
    const yaw = e.rotY ?? e.yaw ?? 0;
    _euler.set(0, yaw, 0);
    _quat.setFromEuler(_euler);
    _mat4.compose(_vPos.set(e.x, 0, e.z), _quat, _vScale.setScalar(s));
    this.alienBodyInst.setMatrixAt(e.index, _mat4);
    this.alienHeadInst.setMatrixAt(e.index, _mat4);
    // v1.9.17: skip eye/glow matrices when turned away (back-of-head bleed + fillrate).
    const facingCamera = Math.cos(e.yaw ?? yaw) > 0.28;
    if (facingCamera && this._eyesNight) { // v1.10.1: red eyes + glow night-only
      const ei = eyeIndex ?? e.index;
      if (this.alienEyeInst) this.alienEyeInst.setMatrixAt(ei, _mat4);
      if (this.alienEyeGlowInst) this.alienEyeGlowInst.setMatrixAt(ei, _mat4);
    }
    this._matrixDirty = true;
  },

  /**
   * Zero-scale one enemy's matrices in BOTH tiers (primitive fallback +
   * far-tier alien batches). Used when an enemy dies or is claimed by the
   * near pool; the compact far-tier rebuild (`_cullFarTier`) drops it from
   * the dense array on the next frame anyway.
   */
  _hideEnemy(e) {
    _mat4.compose(_vPos.set(e.x, 0, e.z), _quat.identity(), _vZero);
    if (this.bodyInst) {
      this.bodyInst.setMatrixAt(e.index, _mat4);
      this.headInst.setMatrixAt(e.index, _mat4);
    }
    if (this.alienBodyInst) {
      this.alienBodyInst.setMatrixAt(e.index, _mat4);
      this.alienHeadInst.setMatrixAt(e.index, _mat4);
      if (this.alienEyeInst) this.alienEyeInst.setMatrixAt(e.index, _mat4);
      if (this.alienEyeGlowInst) this.alienEyeGlowInst.setMatrixAt(e.index, _mat4);
    }
    this._matrixDirty = true;
  },

  /**
   * v1.5.0: fog-line culling for the far-tier instanced batches. Rebuilds
   * the dense instance array from the living, non-pooled enemies inside the
   * fog window [squadZ - fogCullAhead, squadZ + fogCullBehind] and shrinks
   * every batch's `.count` to the visible set, so distant carpet enemies
   * hidden by the fog cost zero vertex work. All four batches (body, head,
   * red eyes, night halo) are rewritten in lockstep — index i in one is
   * index i in all (v1.8.0: `_writeAlienMatrix` writes all four in lockstep).
   * Enemies outside the window keep their stale matrices but sit above
   * `.count`, so they are never drawn; re-entering the window re-compacts
   * them in via `_writeAlienMatrix`.
   *
   * Skipped from the dense array (each for a distinct reason):
   *  - `e._pooled` / `!e.alive` — drawn by the near-tier clone pool or dead;
   *  - `e._eliteShown` — a near-band elite renders as a dedicated 3x clone
   *    (_syncEliteModels), so an instance here would double-draw it;
   *  - `e._debug` — debug-spawned Super Soldiers keep their reserved
   *    instance slots (`_debugSlotBase + n`) and render via their near-band
   *    clone; compaction must never steal a reserved slot.
   */
  _cullFarTier(squadZ) {
    if (!this.alienBodyInst) return;
    const { fogCullAhead, fogCullBehind } = SETTINGS.enemies;
    const zMin = squadZ - fogCullAhead;
    const zMax = squadZ + fogCullBehind;
    let idx = 0;
    let eyeCount = 0;
    const [fLo, fHi] = this.getActiveEnemyRange(squadZ, fogCullAhead, fogCullBehind);
    for (let fi = fLo; fi < fHi; fi++) {
      const e = this.enemies[fi];
      if (!e.alive || e._pooled || e._debug || e._eliteShown) continue;
      if (e.z < zMin || e.z > zMax) continue;
      e.index = idx++;
      const facingCamera = Math.cos(e.yaw ?? e.rotY ?? 0) > 0.28 && this._eyesNight; // v1.10.1: night-only eye slots
      this._writeAlienMatrix(e, facingCamera ? eyeCount++ : undefined);
    }
    const glowCount = this._eyesNight ? eyeCount : 0;
    if (this.alienBodyInst.count !== idx || (this.alienEyeInst && this.alienEyeInst.count !== eyeCount) || (this.alienEyeGlowInst && this.alienEyeGlowInst.count !== glowCount)) {
      this.alienBodyInst.count = idx;
      this.alienHeadInst.count = idx;
      if (this.alienEyeInst) this.alienEyeInst.count = eyeCount;
      if (this.alienEyeGlowInst) this.alienEyeGlowInst.count = glowCount;
      this._matrixDirty = true;
    }
  },

  /**
   * Assign a free pool slot to an enemy: show the clone at the enemy's
   * position/facing, (re)start its idle animation from a fresh random offset,
   * and zero the far-tier matrices so the alien is not double-drawn.
   */
  _assignPoolSlot(slot, e) {
    slot.enemy = e;
    slot._charging = undefined; // v1.10.4: clear stale locomotion state so walk activates this frame
    e._pooled = true;
    slot.wrap.visible = true;
    slot.wrap.position.set(e.x, 0, e.z);
    slot.wrap.rotation.y = e.rotY;
    if (!slot.mixer) {
      slot.mixer = this._createAlienMixer(slot.body);
    } else {
      // Recycled slot: restart the idle action from a fresh random offset so
      // the ranks never animate in robotic unison.
      slot.mixer.stopAllAction();
      const clip = this._pickAlienClip();
      if (clip) {
        const action = slot.mixer.clipAction(clip);
        action.reset();
        action.play();
        action.time = Math.random() * clip.duration;
      }
    }
    this._hideEnemy(e); // zero the far-tier (and primitive) matrices
  },

  /**
   * Release a pool slot: hide the clone, stop its mixer and reset the skeleton
   * to the bind pose. Alive enemies that left the near band go back to the far
   * tier (matrix rewritten); dead ones stay hidden.
   */
  _releasePoolSlot(slot) {
    const e = slot.enemy;
    if (e) {
      e._pooled = false;
      if (e.alive) this._writeAlienMatrix(e); // back to the far tier
    }
    slot.enemy = null;
    slot._charging = undefined; // v1.10.4: recycled slot must not inherit previous enemy's locomotion
    slot.wrap.visible = false;
    // v1.9.17: reset recycled pool eye/glow so stale halos never flash on turned heads.
    slot.body.traverse((obj) => {
      if (obj.name === 'alien-eyes' || obj.name === 'alien-eyes-glow') obj.visible = false;
    });
    if (slot.mixer) slot.mixer.stopAllAction();
    this._resetAlienPose(slot.body);
  },

  /** Pick the idle clip (falling back to 'walk', then any clip); 'walk' prefers the walk clip. */
  _pickAlienClip(kind) {
    const cfg = SETTINGS.enemies.model;
    const primary = kind === 'walk' ? cfg.walkClip : cfg.idleClip;
    const fallback = kind === 'walk' ? cfg.idleClip : cfg.walkClip;
    return (
      alienState.clips.find((c) => c.name === primary) ||
      alienState.clips.find((c) => c.name === fallback) ||
      alienState.clips[0] || null
    );
  },

  /** v1.9.0: switch a pooled alien between idle and walk/sprint locomotion. */
  _setAlienLocomotion(slot, charging) {
    if (!slot.mixer) return;
    if (slot._charging === charging) {
      // v1.10.4: guarantee playback even if action was stopped on (re)assign.
      if (charging) { const clip = this._pickAlienClip('walk'); if (clip) { const a = slot.mixer.clipAction(clip); if (!a.isRunning()) { a.reset(); a.play(); } a.paused = false; a.timeScale = 1; } }
      return;
    }
    slot._charging = charging;
    slot.mixer.stopAllAction();
    const clip = this._pickAlienClip(charging ? 'walk' : 'idle');
    if (clip) { const a = slot.mixer.clipAction(clip); a.reset(); a.paused = false; a.timeScale = 1; a.play(); a.time = Math.random() * clip.duration; }
  },

  /**
   * Create an AnimationMixer playing the picked clip from a RANDOM time
   * offset so the ranks never animate in robotic unison.
   */
  _createAlienMixer(body) {
    const clip = this._pickAlienClip();
    if (!clip) return null;
    const mixer = new THREE.AnimationMixer(body);
    const action = mixer.clipAction(clip);
    action.play();
    action.time = Math.random() * clip.duration; // desynchronize the horde
    return mixer;
  },

  /** Reset a clone's skeleton to its bind (base) pose — used when an alien leaves the engagement range. */
  _resetAlienPose(body) {
    body.traverse((o) => {
      if (o.isSkinnedMesh && o.skeleton) o.skeleton.pose();
    });
  },

  /**
   * Keep the two alien tiers in sync with the living horde:
   *  1. release pool slots whose enemy died or left the near band
   *     (|Δz| >= model.nearRange) — alive enemies fall back to the far tier,
   *  2. assign free slots to the NEAREST unassigned living enemies within the
   *     band (sorted by distance; the pool is bounded, so the closest enemies
   *     always get the animated clones),
   *  3. advance the pooled mixers by `dt` and re-face the squad,
   *  4. rebuild the dense far-tier array (all four batches in lockstep).
   * Distant enemies are drawn by the far-tier InstancedMesh batches (their
   * matrices are written on spawn/rotation/kill), so the whole carpet always
   * renders as alien models — no red-cylinder pop-in at any distance.
   * While the .glb is still loading (or failed), this is a no-op and the red
   * instanced primitives render everything — the clean fallback path.
   */
  _syncAlienModels(squadZ, dt) {
    if (!alienState.template) return;
    const nearRange = SETTINGS.enemies.model.nearRange;

    // 1. Release slots whose enemy died or left the near band.
    for (const slot of this.pool) {
      if (!slot.enemy) continue;
      const e = slot.enemy;
      if (!e.alive || Math.abs(e.z - squadZ) >= nearRange) {
        this._releasePoolSlot(slot);
      }
    }

    // 2. Assign free slots to the nearest unassigned living enemies within
    //    the band. Only runs when a slot is actually free.
    let freeSlots = 0;
    for (const slot of this.pool) if (!slot.enemy) freeSlots++;
    if (true) { // v1.10.4: run even when full — stationary eviction may free slots for movers
      const buf = this._assignBuf;
      buf.length = 0;
      const [nLo, nHi] = this.getActiveEnemyRange(squadZ, nearRange, nearRange);
      for (let ni = nLo; ni < nHi; ni++) {
        const e = this.enemies[ni];
        // Elites are excluded: they render via dedicated 3x clones
        // (_syncEliteModels) so the regular pool never double-draws them.
        if (!e.alive || e._pooled || e.elite || e._debug) continue;
        if (Math.abs(e.z - squadZ) >= nearRange) continue;
        buf.push(e);
      }
      // v1.10.4: strictly prioritize moving enemies nearest-first; evict
      // farthest stationary pooled slots if movers would otherwise starve.
      const movingCount = buf.reduce((n, e) => n + (e.moving === true ? 1 : 0), 0);
      if (movingCount > freeSlots) {
        const victims = this.pool.filter((s) => s.enemy && s.enemy.alive && s.enemy.moving !== true)
          .sort((a, b) => Math.abs(b.enemy.z - squadZ) - Math.abs(a.enemy.z - squadZ));
        for (const v of victims) { if (freeSlots >= movingCount) break; this._releasePoolSlot(v); freeSlots++; }
      }
      buf.sort((a, b) => ((b.moving === true ? 1 : 0) - (a.moving === true ? 1 : 0)) || Math.abs(a.z - squadZ) - Math.abs(b.z - squadZ));
      let slotIdx = 0;
      for (const e of buf) {
        while (slotIdx < this.pool.length && this.pool[slotIdx].enemy) slotIdx++;
        if (slotIdx >= this.pool.length) break;
        this._assignPoolSlot(this.pool[slotIdx++], e);
      }
    }

    // 3. Advance the pooled mixers and keep the clones facing the squad.
    for (const slot of this.pool) {
      if (!slot.enemy) continue;
      const e = slot.enemy;
      this._setAlienLocomotion(slot, !!e.moving); // v1.10.3 walk/sprint whenever moving
      if (slot.mixer) slot.mixer.update(dt);
      slot.wrap.position.set(e.x, 0, e.z);
      slot.wrap.rotation.y = e.rotY;
      // v1.9.17: hide eyes/glow when turned away (positions untouched).
      const facingCamera = Math.cos(e.yaw ?? e.rotY ?? 0) > 0.28;
      slot.body.traverse((obj) => {
        if (obj.name === 'alien-eyes') obj.visible = this._eyesNight && facingCamera; // v1.10.1: night-only
        else if (obj.name === 'alien-eyes-glow') obj.visible = this._eyesNight && facingCamera;
      });
    }

    // 4. v1.5.0: fog-line culling — rebuild the dense far-tier instance
    //    array from the enemies inside the fog window and shrink every
    //    batch's count to the visible set.
    this._cullFarTier(squadZ);
    // v1.8.0: eye/glow batches are written in lockstep by _writeAlienMatrix
    // and flushed via the shared _matrixDirty flag — no second copy pass.
  },
};
