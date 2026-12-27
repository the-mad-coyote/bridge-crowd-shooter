// EnemyManager core: constructor, wave spawning, debug elites, run lifecycle.
// The rendering/simulation methods live in sibling mixin modules and are
// attached to the prototype below (v1.1.5 split of the enemies.js monolith).
import * as THREE from 'three';
import { SETTINGS, bridgeLengthForStage } from '../settings.js';
import { DEBUG_CAPACITY, alienReady, shieldReady, shieldState, swordReady, swordState } from './enemyModels.js';
import { instancingMethods } from './enemyInstancing.js';
import { alienMethods } from './enemyAliens.js';
import { eliteMethods } from './enemyElites.js';
import { combatMethods } from './enemyCombat.js';
import { bossMethods } from './enemyBoss.js';
/**
 * Enemy horde + boss manager. The ENTIRE stage carpet is spawned and rendered
 * up front — the alien horde stretches from the squad all the way into the
 * horizon fog, visible from the first frame like the gates and barrels.
 *
 * Rendering (v0.9.2 two-tier alien LOD): once the alien .glb is loaded,
 *  - FAR tier (|Δz| > model.nearRange from the squad): every distant enemy is
 *    drawn by two shared InstancedMesh batches built from the glb's baked
 *    body-mesh + head-mesh geometries and its 'colormap' material — real 3D
 *    purple aliens in just 2 draw calls (never red cylinders),
 *  - NEAR tier (within model.nearRange): a small pool of ~poolSize animated
 *    SkeletonUtils.clone wrappers with AnimationMixers is assigned to the
 *    nearest enemies and recycled as they die or fall out of range,
 *  - the red instanced primitives are hidden and kept strictly as an error
 *    fallback for load failures.
 * Simulation (rotation-to-face, 1-to-1 clash) and bullet hit tests are
 * restricted to enemies within `SETTINGS.enemies.activeRange` of the squad,
 * keeping the CPU cheap over a long carpet run.
 */
export class EnemyManager {
  constructor(scene, effects, crowd, layout) {
    this.effects = effects;
    this.crowd = crowd;
    this.layout = layout;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.enemies = [];
    this._debugElites = []; // debug-spawned Super Soldiers (spawnDebugElite)
    this._debugSlotBase = 0; // first reserved debug instance slot (set by _spawnAllEnemies)
    this.bodyInst = null;
    this.headInst = null;
    this._matrixDirty = false;
    this._squadZ = crowd.center.z; // last known squad z (hit-test active range)
    this.boss = null;
    this.onVictory = null; // set by main.js
    this.onEnemyKilled = null; // set by main.js (scoring; bullet kills only)
    this._bossFlashTimer = 0;

    // Two-tier alien LOD: the far tier draws every distant enemy with two
    // InstancedMesh batches (alienBodyInst/alienHeadInst, created once the
    // .glb is available); the near tier is a small pool of animated
    // SkeletonUtils.clone wrappers assigned to the nearest enemies.
    this.modelGroup = new THREE.Group();
    this.group.add(this.modelGroup);
    this.alienBodyInst = null;
    this.alienHeadInst = null;
    this.alienEyeInst = null; // v1.3.0: far-tier glowing eye batch
    this.alienEyeGlowInst = null; // v1.4.2: far-tier additive halo glow batch
    this._eyesNight = false; // v1.3.0: night-mode eye visibility (setNight)
    this.pool = []; // near-tier slots: { wrap, body, mixer, enemy }
    this._elitePool = []; // v1.8.1: reusable 3x Super Soldier views (cap 6)
    this._assignBuf = []; // scratch list for near-tier assignment (no per-frame alloc)
    alienReady.then(() => {
      this._buildAlienPool();
      this._createAlienInstancedMeshes();
      this._applyPrimitiveVisibility();
      this._syncAlienModels(this._squadZ, 0);
    });
    // The shield glb arrives independently of the alien template — attach it
    // to any elite view already built without one.
    shieldReady.then(() => {
      if (shieldState.failed) return;
      for (const e of this.enemies) {
        if (e.elite && e._eliteView) this._attachShield(e);
      }
    });
    // v1.2.0: same for the 3x sword — attach it to any elite view already
    // built before the sword glb resolved.
    swordReady.then(() => {
      if (swordState.failed) return;
      for (const e of this.enemies) {
        if (e.elite && e._eliteView) this._attachSword(e);
      }
    });

    this._buildBoss();
    this._resetWaves();
    this._spawnAllEnemies();
    this._createInstancedMeshes();
  }

  /**
   * v1.3.0: toggle the glowing red alien eyes (night mode only): far-tier
   * batch + every 'alien-eyes' overlay (pool, elites, boss). _eyesNight is
   * stored so views built later start with the right visibility.
   */
  setNight(isNight) {
    this._eyesNight = !!isNight;
    if (this.alienEyeInst) this.alienEyeInst.visible = this._eyesNight;
    if (this.alienEyeGlowInst) this.alienEyeGlowInst.visible = this._eyesNight;
    this.modelGroup.traverse((obj) => {
      if (obj.name === 'alien-eyes') obj.visible = this._eyesNight;
    });
    if (this.boss && this.boss.mesh) this.boss.mesh.traverse((obj) => {
      if (obj.name === 'alien-eyes') obj.visible = this._eyesNight;
    });
  }

  _resetWaves() {
    this.waves = this.layout.waves.map((w) => ({ ...w }));
  }

  /**
   * Spawn every carpet block on the bridge up front (no delayed wave
   * activation): dense stationary grids at each wave's z spanning the usable
   * bridge width. The pad lane (x > carpet.xMax), center-divider strips,
   * gates and barrels stay clear, and each wave keeps its tactical gaps
   * (Z breathing row every `gapEvery` rows + lateral corridor `gapStyle`).
   *
   * Elite Super Soldiers (v1.1.2 deterministic cadence): the bridge runs
   * along -Z, so a wave's progress is |baseZ| / bridge length. Past
   * `elite.firstEliteProgress`, every `elite.everyNWaves`-th eligible wave
   * embeds AT MOST ONE elite (never a pair, never random) — a reliable
   * cadence so every stage fields dozens of Super Soldiers. Regular enemies
   * within `elite.clearanceRadius` (XZ) of the elite are dropped so nothing
   * clips into the 3x body + riot shield.
   */
  _spawnAllEnemies() {
    const cfg = SETTINGS.enemies;
    const carpet = cfg.carpet;
    const f = cfg.formation;
    const dividerKeepOut = SETTINGS.bridge.dividerHalfWidth + 0.35;
    const hp = cfg.hp + (this.layout.stage - 1) * SETTINGS.stage.enemyHpPerStage;
    const eliteCfg = cfg.elite;
    const eliteHp = Math.round(hp * eliteCfg.hpFactor);
    const bridgeLen = bridgeLengthForStage(this.layout.stage);
    const clearanceSq = eliteCfg.clearanceRadius * eliteCfg.clearanceRadius;
    // Deterministic elite cadence counter (v1.1.2): advanced only on waves
    // past `firstEliteProgress`; an elite is embedded every `everyNWaves`.
    let wavesSinceElite = 0;

    // v1.1.3: strict start safe zone — no enemy may spawn within
    // `startSafeRadius` (Z) of the player's start position.
    const safeRadius = cfg.startSafeRadius;
    const playerStartZ = SETTINGS.crowd.startZ;
    for (let wi = 0; wi < this.waves.length; wi++) {
      const wave = this.waves[wi];
      const baseZ = wave.triggerZ - cfg.waveLead;
      // v1.9.13: waves overlapping a divider spawn on ONE side only (never both).
      let dividerSide = wave.dividerSide ?? 0;
      if (!dividerSide) {
        for (let r = 0; r < wave.rows; r++) {
          if (this._inDividerSection(baseZ - r * f.rowSpacing)) { dividerSide = wi % 2 === 0 ? 1 : -1; break; }
        }
      }
      const waveEnemies = []; // this wave's formation slots (committed below)
      for (let r = 0; r < wave.rows; r++) {
        if (wave.gapEvery > 0 && r % wave.gapEvery === wave.gapEvery - 1) continue;
        const z = baseZ - r * f.rowSpacing;
        if (Math.abs(z - playerStartZ) < safeRadius) continue; // v1.1.3 safe zone
        const inDivider = this._inDividerSection(z);
        let colIdx = 0;
        for (let x = carpet.xMin; x <= carpet.xMax + 0.001; x += f.colSpacing, colIdx++) {
          if (inDivider && dividerSide && Math.sign(x) !== dividerSide) continue;
          if (inDivider && Math.abs(x) < dividerKeepOut) continue;
          if (this._inLateralGap(x, wave.gapStyle)) continue;
          if (this._nearObstacle(x, z)) continue;
          // v1.9.0: early left flank (x<0) thinned deterministically, ramping
          // from leftFactor to full density by the quarter mark.
          const ed = cfg.earlyDensity;
          const waveProgress = Math.abs(baseZ) / bridgeLen;
          if (x < 0 && waveProgress < ed.quarter) {
            const keepFactor = ed.leftFactor + (1 - ed.leftFactor) * (waveProgress / ed.quarter);
            if (((r * 7 + colIdx * 3) % 10) / 10 >= keepFactor) continue;
          }
          waveEnemies.push({
            x,
            z,
            rotY: 0, // faces +Z (toward the incoming squad) until it enters active range
            hpLeft: hp,
            alive: true,
            index: -1, // assigned when the wave is committed to this.enemies
          });
        }
      }
      // Embed at most ONE elite Super Soldier per wave (never a pair), and
      // only past the first quarter of the bridge so the player has time to
      // collect +1 tiles and upgrades before facing one. v1.1.2: the cadence
      // is deterministic (every `everyNWaves`-th eligible wave) instead of a
      // per-wave RNG roll, so Super Soldiers reliably appear.
      const progress = Math.abs(baseZ) / bridgeLen; // bridge runs along -Z
      let elite = null;
      if (waveEnemies.length > 0 && progress >= eliteCfg.firstEliteProgress) {
        wavesSinceElite += 1;
        if (wavesSinceElite >= eliteCfg.everyNWaves) {
          wavesSinceElite = 0;
          elite = waveEnemies.splice(Math.floor(Math.random() * waveEnemies.length), 1)[0];
          elite.elite = true;
          elite.hpLeft = eliteHp;
          elite.hpMax = eliteHp;
        }
      }
      // Clear personal space: drop regular enemies inside the elite's
      // clearance radius so they never clip into the 3x body + shield.
      const kept = elite
        ? waveEnemies.filter((e) => {
            const dx = e.x - elite.x;
            const dz = e.z - elite.z;
            return dx * dx + dz * dz >= clearanceSq;
          })
        : waveEnemies;
      for (const e of kept) {
        e.index = this.enemies.length; // fixed slot in the instanced meshes
        this.enemies.push(e);
      }
      // v1.1.2 fix: commit the spliced elite too. v1.1.1 dropped it here —
      // `splice` removed it from `waveEnemies`, so `kept` never contained it
      // and ZERO Super Soldiers ever spawned despite the gate firing.
      if (elite) {
        elite.index = this.enemies.length;
        this.enemies.push(elite);
      }
    }

    // Reserve DEBUG_CAPACITY instance slots beyond the carpet for
    // developer-debug spawns (spawnDebugElite); the instanced batches are
    // sized from this base so the `0` key can never overflow them.
    this._debugSlotBase = this.enemies.length;
  }
  /** Wipe the run clean: respawn the full carpet and the boss. */
  reset() {
    this._clearEnemies();
    this._resetWaves();
    this._spawnAllEnemies();
    this._createInstancedMeshes();
    this._bossFlashTimer = 0;

    if (!this.boss.alive) {
      this._buildBoss(); // rebuild the defeated boss
    } else {
      this.boss.hpLeft = this.boss.hpMax;
      this.boss.dmgTimer = this.boss.contactInterval;
      this.boss.hp.set(String(this.boss.hpLeft));
    }
  }

  /** Swap in a new stage layout: fresh waves, new boss variant, full reset. */
  rebuild(layout) {
    this.layout = layout;
    this._clearEnemies();
    this._resetWaves();
    this._spawnAllEnemies();
    this._createInstancedMeshes();
    this._bossFlashTimer = 0;
    if (this.boss.alive) this._disposeBoss();
    this._buildBoss();
  }
}

Object.assign(
  EnemyManager.prototype,
  instancingMethods,
  alienMethods,
  eliteMethods,
  combatMethods,
  bossMethods
);
