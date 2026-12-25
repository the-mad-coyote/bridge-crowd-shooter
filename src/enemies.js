import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { SETTINGS, bridgeLengthForStage } from './settings.js';
import { makeBarrelTexture, makeTextSprite } from './utils.js';

// --- Shared barrel / pickup resources -----------------------------------------
const BARREL_TEX = makeBarrelTexture();
const BARREL_MAT = new THREE.MeshStandardMaterial({ map: BARREL_TEX, roughness: 0.85 });
const PICKUP_GEO = new THREE.OctahedronGeometry(0.42);
const PICKUP_COLORS = { fireRate: 0xffd23f, spread: 0x7bed5a };
const PICKUP_LABELS = { fireRate: 'RATE UP', spread: 'SPREAD' };

// Instance slots reserved beyond the stage carpet for developer-debug-spawned
// Super Soldiers (EnemyManager.spawnDebugElite, the `0` key in debug mode),
// so on-demand elites can never overflow the instanced batches.
const DEBUG_CAPACITY = 32;

/**
 * Floating HP counter backed by a CanvasTexture. The canvas is only redrawn
 * when the value actually changes (never per frame).
 */
function makeHpLabel(worldHeight = 0.85) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(worldHeight * 2, worldHeight, 1);

  let current = null;
  function set(text) {
    if (text === current) return;
    current = text;
    ctx.clearRect(0, 0, 128, 64);
    ctx.font = '800 44px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 8;
    ctx.strokeText(text, 64, 34);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, 64, 34);
    tex.needsUpdate = true;
  }
  return { sprite, set };
}

/**
 * Destructible barrels with floating HP counters. Destroying a barrel drops a
 * spinning weapon-upgrade pickup (fire rate or spread shot) that the squad
 * collects by moving close to it.
 */
export class BarrelManager {
  constructor(scene, effects, crowd, layout) {
    this.effects = effects;
    this.layout = layout;
    this.crowd = crowd;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.barrels = [];
    this.pickups = [];
    this.onBarrelDestroyed = null; // set by main.js (scoring)

    const cfg = SETTINGS.barrels;
    this.barrelGeo = new THREE.CylinderGeometry(cfg.radius, cfg.radius * 1.08, cfg.height, 14);
    for (const p of layout.barrels) this._spawnBarrel(p.x, p.z);
  }

  /** Barrel HP scales with the current stage. */
  _barrelHp() {
    const cfg = SETTINGS.barrels;
    return Math.round(cfg.hp * (1 + (this.layout.stage - 1) * SETTINGS.stage.barrelHpPerStage));
  }

  _spawnBarrel(x, z) {
    const cfg = SETTINGS.barrels;
    const mesh = new THREE.Mesh(this.barrelGeo, BARREL_MAT);
    mesh.position.set(x, cfg.height / 2, z);
    mesh.rotation.y = Math.random() * Math.PI;
    this.group.add(mesh);

    const hp = this._barrelHp();
    const hpLabel = makeHpLabel();
    hpLabel.set(String(hp));
    hpLabel.sprite.position.set(x, cfg.height + 0.75, z);
    this.group.add(hpLabel.sprite);

    this.barrels.push({ mesh, hp: hpLabel, hpLeft: hp, alive: true });
  }

  /** Bullet hit test. Returns true (and consumes the bullet) on a hit. */
  hitTest(pos) {
    const cfg = SETTINGS.barrels;
    const r = cfg.radius + 0.25;
    for (const b of this.barrels) {
      if (!b.alive) continue;
      const dx = pos.x - b.mesh.position.x;
      const dz = pos.z - b.mesh.position.z;
      if (dx * dx + dz * dz > r * r) continue;
      if (pos.y < 0 || pos.y > cfg.height + 0.3) continue;
      this._damage(b, cfg.bulletDamage);
      return true;
    }
    return false;
  }

  _damage(b, amount) {
    b.hpLeft -= amount;
    this.effects.burst(b.mesh.position, 0xffcc66, 3, 0.4);
    if (b.hpLeft <= 0) {
      this._destroy(b);
    } else {
      b.hp.set(String(b.hpLeft)); // texture redraws only here
    }
  }

  _destroy(b) {
    b.alive = false;
    if (this.onBarrelDestroyed) this.onBarrelDestroyed();
    this.effects.burst(b.mesh.position, 0xff8844, 10, 0.8);
    this.group.remove(b.mesh);
    this.group.remove(b.hp.sprite);
    b.hp.sprite.material.map.dispose();
    b.hp.sprite.material.dispose();
    this._spawnPickup(b.mesh.position.x, b.mesh.position.z);
  }

  _spawnPickup(x, z) {
    const type = Math.random() < 0.5 ? 'fireRate' : 'spread';
    const mat = new THREE.MeshStandardMaterial({
      color: PICKUP_COLORS[type],
      emissive: PICKUP_COLORS[type],
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });
    const mesh = new THREE.Mesh(PICKUP_GEO, mat);
    mesh.position.set(x, 1.0, z);
    this.group.add(mesh);

    const label = makeTextSprite(PICKUP_LABELS[type], {
      worldHeight: 0.45,
      color: type === 'fireRate' ? '#ffd23f' : '#a9ff8e',
    });
    label.position.set(x, 1.9, z);
    this.group.add(label);

    this.pickups.push({ mesh, mat, label, type, taken: false, t: Math.random() * 6 });
  }

  /** Remove all barrels/pickups and respawn the full set for a fresh run. */
  reset() {
    this._clearAll();
    this._spawnAll();
  }

  /** Swap in a new stage layout and respawn everything with scaled HP. */
  rebuild(layout) {
    this.layout = layout;
    this._clearAll();
    this._spawnAll();
  }

  _clearAll() {
    for (const b of this.barrels) {
      this.group.remove(b.mesh);
      this.group.remove(b.hp.sprite);
      b.hp.sprite.material.map.dispose();
      b.hp.sprite.material.dispose();
    }
    for (const p of this.pickups) {
      this.group.remove(p.mesh);
      this.group.remove(p.label);
      p.mat.dispose();
      p.label.material.map.dispose();
      p.label.material.dispose();
    }
    this.barrels = [];
    this.pickups = [];
  }

  _spawnAll() {
    for (const p of this.layout.barrels) this._spawnBarrel(p.x, p.z);
  }

  update(dt, crowdCenter) {
    const u = SETTINGS.upgrades;
    for (const p of this.pickups) {
      if (p.taken) continue;
      p.t += dt;
      p.mesh.rotation.y += u.spinSpeed * dt;
      p.mesh.position.y = 1.0 + Math.sin(p.t * 2.2) * 0.15;
      p.label.position.y = p.mesh.position.y + 0.9;

      const dx = crowdCenter.x - p.mesh.position.x;
      const dz = crowdCenter.z - p.mesh.position.z;
      if (dx * dx + dz * dz < u.pickupRadius * u.pickupRadius) {
        p.taken = true;
        this.crowd.applyUpgrade(p.type);
        this.effects.burst(p.mesh.position, PICKUP_COLORS[p.type], 8, 0.6);
        this.group.remove(p.mesh);
        this.group.remove(p.label);
        p.mat.dispose();
        p.label.material.map.dispose();
        p.label.material.dispose();
      }
    }
  }
}

// Shared enemy resources
const ENEMY_BODY_GEO = new THREE.CapsuleGeometry(0.26, 0.5, 4, 10);
const ENEMY_HEAD_GEO = new THREE.SphereGeometry(0.2, 12, 10);
const ENEMY_SPIKE_GEO = new THREE.ConeGeometry(0.12, 0.45, 8);
const ENEMY_BODY_MAT = new THREE.MeshStandardMaterial({ color: SETTINGS.enemies.bodyColor, roughness: 0.6 });
const ENEMY_HEAD_MAT = new THREE.MeshStandardMaterial({ color: SETTINGS.enemies.headColor, roughness: 0.8 });

// Local Y offsets of the body / head capsules within one enemy soldier
const ENEMY_BODY_Y = 0.55;
const ENEMY_HEAD_Y = 1.08;

// --- Animated alien enemy model (loaded ONCE at startup) -------------------------
// The .glb references Textures/colormap.png relative to /models/ (resolved by
// GLTFLoader against the glb URL) and contains SkinnedMesh parts with 'idle'
// and 'walk' animation clips. If the load fails, `alienState.failed` flips and
// the game falls back cleanly to the existing red primitive instanced meshes.
const alienState = {
  template: null, // loaded scene (never added to the render graph directly)
  clips: [], // animation clips ('idle', 'walk', ...)
  scale: 1, // uniform scale matching the primitive enemy height
  baseY: 0, // y offset so the model stands on the deck (y = 0)
  failed: false,
  // Far-tier LOD assets: static bind-pose geometries (body-mesh + head-mesh)
  // baked into template space and the shared 'colormap' material, used by the
  // two InstancedMesh batches that draw every distant alien in 2 draw calls.
  bodyGeo: null,
  headGeo: null,
  material: null,
};

/** Find a skinned mesh by name inside the loaded template. */
function _findSkinnedMesh(root, name) {
  let found = null;
  root.traverse((o) => {
    if (!found && o.isSkinnedMesh && o.name === name) found = o;
  });
  return found;
}

/**
 * Clone a skinned mesh's geometry, strip the (unused) skinning attributes and
 * bake its world transform + the template scale/ground offset into it, so the
 * result renders as a static bind-pose alien part via a plain InstancedMesh.
 */
function _bakeAlienGeometry(mesh) {
  const geo = mesh.geometry.clone();
  geo.deleteAttribute('skinIndex');
  geo.deleteAttribute('skinWeight');
  geo.applyMatrix4(mesh.matrixWorld);
  geo.scale(alienState.scale, alienState.scale, alienState.scale);
  geo.translate(0, alienState.baseY, 0);
  return geo;
}

const alienReady = new Promise((resolve) => {
  new GLTFLoader().load(
    SETTINGS.enemies.model.url,
    (gltf) => {
      // Normalize the template so clones match the existing enemy size.
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const height = Math.max(box.max.y - box.min.y, 1e-4);
      alienState.template = gltf.scene;
      alienState.clips = gltf.animations || [];
      alienState.scale = SETTINGS.enemies.model.height / height;
      alienState.baseY = -box.min.y * alienState.scale;
      // Extract the far-tier LOD assets: static bind-pose geometries for the
      // body-mesh + head-mesh parts and the shared 'colormap' material, so
      // distant aliens render as real 3D purple aliens via 2 InstancedMeshes.
      gltf.scene.updateMatrixWorld(true);
      const bodyMesh = _findSkinnedMesh(gltf.scene, 'body-mesh');
      const headMesh = _findSkinnedMesh(gltf.scene, 'head-mesh');
      if (bodyMesh && headMesh && bodyMesh.material) {
        alienState.bodyGeo = _bakeAlienGeometry(bodyMesh);
        alienState.headGeo = _bakeAlienGeometry(headMesh);
        alienState.material = bodyMesh.material;
      }
      resolve();
    },
    undefined,
    () => {
      alienState.failed = true; // keep the red primitive fallback
      resolve();
    }
  );
});

// --- Shield model for the elite Super Soldiers (v1.1.0) ------------------------
// /models/shield-rectangle.glb references Textures/colormap.png relative to
// /models/ (resolved by GLTFLoader against the glb URL). On load failure the
// elites simply fight without a shield.
const shieldState = {
  template: null,
  failed: false,
};

const shieldReady = new Promise((resolve) => {
  new GLTFLoader().load(
    SETTINGS.enemies.elite.shieldUrl,
    (gltf) => {
      gltf.scene.updateMatrixWorld(true);
      shieldState.template = gltf.scene;
      resolve();
    },
    undefined,
    () => {
      shieldState.failed = true;
      resolve();
    }
  );
});

// Scratch objects for instanced matrix writes — zero per-frame allocation
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _vPos = new THREE.Vector3();
const _vUnit = new THREE.Vector3(1, 1, 1);
const _vZero = new THREE.Vector3(0, 0, 0);
const _vScale = new THREE.Vector3(1, 1, 1);
const _enemyPos = new THREE.Vector3(); // passed to effects.burst (copied)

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
    this.pool = []; // near-tier slots: { wrap, body, mixer, enemy }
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

    this._buildBoss();
    this._resetWaves();
    this._spawnAllEnemies();
    this._createInstancedMeshes();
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
    for (const wave of this.waves) {
      const baseZ = wave.triggerZ - cfg.waveLead;
      const waveEnemies = []; // this wave's formation slots (committed below)
      for (let r = 0; r < wave.rows; r++) {
        if (wave.gapEvery > 0 && r % wave.gapEvery === wave.gapEvery - 1) continue;
        const z = baseZ - r * f.rowSpacing;
        if (Math.abs(z - playerStartZ) < safeRadius) continue; // v1.1.3 safe zone
        const inDivider = this._inDividerSection(z);
        for (let x = carpet.xMin; x <= carpet.xMax + 0.001; x += f.colSpacing) {
          if (inDivider && Math.abs(x) < dividerKeepOut) continue;
          if (this._inLateralGap(x, wave.gapStyle)) continue;
          if (this._nearObstacle(x, z)) continue;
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

  /**
   * Developer-debug spawn (debug mode `0` key): embed a single Super Soldier
   * at (x, z) so the elite pipeline (3x body, riot shield, floating HP bar,
   * wide hit radius, 3-soldier clash) can be tested instantly. Draws from
   * the DEBUG_CAPACITY instance slots reserved beyond the carpet; when the
   * reserve is exhausted the oldest debug elite is recycled. Returns the
   * elite enemy record.
   */
  spawnDebugElite(x, z) {
    const cfg = SETTINGS.enemies;
    const eliteCfg = cfg.elite;
    const hp = cfg.hp + (this.layout.stage - 1) * SETTINGS.stage.enemyHpPerStage;
    const eliteHp = Math.round(hp * eliteCfg.hpFactor);

    let index;
    if (this._debugElites.length < DEBUG_CAPACITY) {
      index = this._debugSlotBase + this._debugElites.length;
    } else {
      const oldest = this._debugElites.shift();
      if (oldest.alive) this._removeEnemy(oldest);
      index = oldest.index; // reuse the freed reserved slot
    }

    const e = {
      x,
      z,
      rotY: 0, // faces +Z, toward the incoming squad
      hpLeft: eliteHp,
      hpMax: eliteHp,
      alive: true,
      index,
      elite: true,
    };
    this.enemies.push(e);
    this._debugElites.push(e);
    this._writeEnemyMatrix(e);
    return e;
  }

  /** Create the two instanced meshes (body + head) and write all matrices. */
  _createInstancedMeshes() {
    // +DEBUG_CAPACITY reserved slots for debug-spawned Super Soldiers.
    const count = this._debugSlotBase + DEBUG_CAPACITY;
    this.bodyInst = new THREE.InstancedMesh(ENEMY_BODY_GEO, ENEMY_BODY_MAT, count);
    this.headInst = new THREE.InstancedMesh(ENEMY_HEAD_GEO, ENEMY_HEAD_MAT, count);
    this.bodyInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.headInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (const e of this.enemies) this._writeEnemyMatrix(e);
    // v1.1.3: three.js initializes every instance matrix to the identity, so
    // the reserved debug slots would render full-size enemies stacked at the
    // origin — a "ghost soldier" on top of the player at run start. Zero them.
    this._zeroReservedSlots(this.bodyInst);
    this._zeroReservedSlots(this.headInst);
    // Whole-horde bounding spheres keep frustum culling correct for the
    // instanced meshes (geometry bounding spheres would sit at the origin).
    this.bodyInst.computeBoundingSphere();
    this.headInst.computeBoundingSphere();
    this.group.add(this.bodyInst);
    this.group.add(this.headInst);
    this._createAlienInstancedMeshes();
    this._applyPrimitiveVisibility();
    this._matrixDirty = false;
  }

  /**
   * The red instanced primitives are strictly an error fallback: they are
   * hidden as soon as the alien .glb is available (every enemy then renders
   * as an alien model) and shown again only while the model is still loading
   * or when the load failed. Called from `_createInstancedMeshes()` (so
   * reset()/rebuild() re-applies the right state) and from the `alienReady`
   * promise in the constructor.
   */
  _applyPrimitiveVisibility() {
    const visible = !alienState.template;
    if (this.bodyInst) this.bodyInst.visible = visible;
    if (this.headInst) this.headInst.visible = visible;
  }

  /**
   * Remove all instanced meshes and release the near-tier pool. Pool wrappers
   * are reused across stages (geometries/materials/textures are template-
   * shared and never disposed); only the four InstancedMesh instance buffers
   * are freed here.
   */
  _clearEnemies() {
    for (const e of this.enemies) {
      if (e._eliteView) this._removeEliteView(e);
    }
    for (const slot of this.pool) {
      if (slot.enemy) {
        slot.enemy._pooled = false;
        slot.enemy = null;
      }
      slot.wrap.visible = false;
      if (slot.mixer) slot.mixer.stopAllAction();
      this._resetAlienPose(slot.body);
    }
    for (const inst of [this.bodyInst, this.headInst, this.alienBodyInst, this.alienHeadInst]) {
      if (!inst) continue;
      this.group.remove(inst);
      inst.dispose(); // frees the instance buffers only
    }
    this.bodyInst = null;
    this.headInst = null;
    this.alienBodyInst = null;
    this.alienHeadInst = null;
    this.enemies = [];
    this._debugElites = []; // debug elites belonged to the cleared carpet
  }

  /** Write one enemy's body + head instance matrices (position + facing). */
  _writeEnemyMatrix(e) {
    if (e._eliteShown) return; // the dedicated elite clone draws this enemy
    const s = e.elite ? SETTINGS.enemies.elite.scale : 1;
    _euler.set(0, e.rotY, 0);
    _quat.setFromEuler(_euler);
    _mat4.compose(_vPos.set(e.x, ENEMY_BODY_Y * s, e.z), _quat, _vScale.setScalar(s));
    this.bodyInst.setMatrixAt(e.index, _mat4);
    _mat4.compose(_vPos.set(e.x, ENEMY_HEAD_Y * s, e.z), _quat, _vScale.setScalar(s));
    this.headInst.setMatrixAt(e.index, _mat4);
    // Keep the far-tier alien batch in sync for enemies NOT drawn by the
    // near-tier pool (pooled enemies are hidden in the far tier instead).
    if (this.alienBodyInst && !e._pooled) this._writeAlienMatrix(e);
    this._matrixDirty = true;
  }

  /** Hide an enemy instantly by writing its instance matrices at scale 0. */
  _hideEnemy(e) {
    _mat4.compose(_vPos.set(e.x, 0, e.z), _quat.identity(), _vZero);
    this.bodyInst.setMatrixAt(e.index, _mat4);
    this.headInst.setMatrixAt(e.index, _mat4);
    if (this.alienBodyInst) {
      this.alienBodyInst.setMatrixAt(e.index, _mat4);
      this.alienHeadInst.setMatrixAt(e.index, _mat4);
    }
    this._matrixDirty = true;
  }

  _removeEnemy(e) {
    e.alive = false;
    if (e._eliteView) this._removeEliteView(e);
    this._hideEnemy(e);
  }

  // --- Animated alien model management ------------------------------------------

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
      wrap.add(body);
      this.modelGroup.add(wrap);
      this.pool.push({ wrap, body, mixer: null, enemy: null });
    }
  }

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
  }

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
    for (const e of this.enemies) this._writeAlienMatrix(e);
    this._zeroReservedSlots(this.alienBodyInst); // v1.1.3: hide reserved debug slots
    this._zeroReservedSlots(this.alienHeadInst);
    // Whole-horde bounding spheres keep frustum culling correct.
    this.alienBodyInst.computeBoundingSphere();
    this.alienHeadInst.computeBoundingSphere();
    this.group.add(this.alienBodyInst);
    this.group.add(this.alienHeadInst);
  }

  /**
   * Write one enemy's far-tier alien matrices (position + facing). The baked
   * geometries already include the template scale + ground offset, so the
   * instance matrix is a plain position + Y-rotation at y = 0 — elites are
   * scaled up by `elite.scale` (the baked offset scales with it, keeping them
   * standing on the deck).
   */
  _writeAlienMatrix(e) {
    if (!this.alienBodyInst) return;
    const s = e.elite ? SETTINGS.enemies.elite.scale : 1;
    _euler.set(0, e.rotY, 0);
    _quat.setFromEuler(_euler);
    _mat4.compose(_vPos.set(e.x, 0, e.z), _quat, _vScale.setScalar(s));
    this.alienBodyInst.setMatrixAt(e.index, _mat4);
    this.alienHeadInst.setMatrixAt(e.index, _mat4);
    this._matrixDirty = true;
  }

  /**
   * Assign a free pool slot to an enemy: show the clone at the enemy's
   * position/facing, (re)start its idle animation from a fresh random offset,
   * and zero the far-tier matrices so the alien is not double-drawn.
   */
  _assignPoolSlot(slot, e) {
    slot.enemy = e;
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
  }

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
    slot.wrap.visible = false;
    if (slot.mixer) slot.mixer.stopAllAction();
    this._resetAlienPose(slot.body);
  }

  /** Pick the idle clip (falling back to 'walk', then any clip). */
  _pickAlienClip() {
    const cfg = SETTINGS.enemies.model;
    return (
      alienState.clips.find((c) => c.name === cfg.idleClip) ||
      alienState.clips.find((c) => c.name === cfg.walkClip) ||
      alienState.clips[0] ||
      null
    );
  }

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
  }

  /** Reset a clone's skeleton to its bind (base) pose — used when an alien leaves the engagement range. */
  _resetAlienPose(body) {
    body.traverse((o) => {
      if (o.isSkinnedMesh && o.skeleton) o.skeleton.pose();
    });
  }

  // --- Elite Super Soldier views (v1.1.0) ----------------------------------------

  /**
   * Lazily build the near-tier view for an elite: a dedicated 3x
   * SkeletonUtils.clone of the alien template + a cloned shield + a floating
   * HP bar (the boss's makeHpLabel component, scaled down). Called on demand
   * from `_syncEliteModels()` once the .glb is available; destroyed by
   * `_removeEliteView()` on death/cull/reset. Geometries/materials are
   * template-shared and never disposed here.
   */
  _buildEliteView(e) {
    if (!alienState.template || e._eliteView) return;
    const eliteCfg = SETTINGS.enemies.elite;
    const wrap = new THREE.Group();
    wrap.visible = false;
    const body = skeletonClone(alienState.template); // skeleton-safe deep clone
    body.scale.setScalar(alienState.scale * eliteCfg.scale);
    body.position.y = alienState.baseY * eliteCfg.scale;
    wrap.add(body);
    this.modelGroup.add(wrap);
    const mixer = this._createAlienMixer(body);
    const hpLabel = makeHpLabel(eliteCfg.labelHeight);
    hpLabel.set(String(Math.ceil(e.hpLeft)));
    hpLabel.sprite.position.set(
      e.x,
      SETTINGS.enemies.model.height * eliteCfg.scale + 0.55,
      e.z
    );
    this.group.add(hpLabel.sprite);
    e._eliteView = { wrap, body, mixer, hpLabel, shield: null };
    this._attachShield(e);
  }

  /**
   * Attach a cloned shield-rectangle mesh to an elite view. Preferred: parent
   * it to the 'arm-left' bone so the shield rides the idle animation — the
   * local matrix is solved so the shield sits in front of the torso, facing
   * the squad (+Z) at a slight grip tilt (v1.1.4), at the bind pose. Fallback:
   * a plain torso-front placement on the wrap when the bone or the shield glb
   * is unavailable.
   */
  _attachShield(e) {
    const view = e._eliteView;
    if (!view || view.shield || !shieldState.template) return;
    const eliteCfg = SETTINGS.enemies.elite;
    const shield = shieldState.template.clone(true); // shares geometry/material
    const box = new THREE.Box3().setFromObject(shieldState.template);
    // v1.1.4: grip the shield at `shieldScale` (1.25x) the v1.1.3 torso-cover
    // size. The v1.1.3 centering math still applies: the glb's origin sits at
    // its BOTTOM edge, so drop the origin by half the scaled geometry height
    // to keep the slab centered on the torso instead of towering over the
    // 3x head.
    const s =
      (eliteCfg.shieldHeight / Math.max(box.max.y - box.min.y, 1e-4)) *
      (eliteCfg.shieldScale ?? 1);
    const torsoY = SETTINGS.enemies.model.height * eliteCfg.scale * 0.5;
    const originDrop = ((box.max.y + box.min.y) / 2) * s; // geometry center above the glb origin
    // v1.1.4: slight backward lean (top edge toward the body) around the
    // bottom-edge origin so the 3x elite reads as gripping the slab.
    const SHIELD_TILT = -0.1;
    const desired = new THREE.Matrix4().compose(
      new THREE.Vector3(0, torsoY - originDrop, 0.85),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(SHIELD_TILT, 0, 0)),
      new THREE.Vector3(s, s, s)
    );
    let bone = null;
    view.body.traverse((o) => {
      if (!bone && o.name === 'arm-left') bone = o;
    });
    if (bone) {
      view.wrap.updateMatrixWorld(true);
      const desiredWorld = view.wrap.matrixWorld.clone().multiply(desired);
      shield.matrixAutoUpdate = false;
      shield.matrix.copy(bone.matrixWorld).invert().multiply(desiredWorld);
      bone.add(shield);
    } else {
      shield.position.setFromMatrixPosition(desired);
      shield.scale.setScalar(s);
      shield.rotation.x = SHIELD_TILT;
      view.wrap.add(shield);
    }
    view.shield = shield;
  }

  /** Destroy an elite's near-tier view (clone + shield + HP bar sprite). */
  _removeEliteView(e) {
    const view = e._eliteView;
    if (!view) return;
    if (view.mixer) view.mixer.stopAllAction();
    view.wrap.removeFromParent();
    view.hpLabel.sprite.removeFromParent();
    view.hpLabel.sprite.material.map.dispose(); // per-view canvas texture only
    view.hpLabel.sprite.material.dispose();
    e._eliteView = null;
  }

  /**
   * Keep elite Super Soldier views in sync with the living horde: within the
   * near band an elite renders as a dedicated 3x animated clone (its instanced
   * matrices are zeroed to avoid double-draw); outside the band — or while the
   * alien .glb is unavailable — it falls back to the 3x-scaled instanced
   * batches. Elites are excluded from the regular pool assignment.
   */
  _syncEliteModels(squadZ, dt) {
    if (!alienState.template) return;
    const nearRange = SETTINGS.enemies.model.nearRange;
    for (const e of this.enemies) {
      if (!e.elite || !e.alive) continue;
      if (Math.abs(e.z - squadZ) < nearRange) {
        if (!e._eliteView) this._buildEliteView(e);
        const v = e._eliteView;
        if (!v) continue; // .glb failed/still loading — instanced tiers render
        v.wrap.visible = true;
        v.wrap.position.set(e.x, 0, e.z);
        v.wrap.rotation.y = e.rotY;
        if (v.mixer) v.mixer.update(dt);
        if (!e._eliteShown) {
          e._eliteShown = true;
          this._hideEnemy(e); // zero the instanced matrices (no double-draw)
        }
      } else {
        if (e._eliteView) e._eliteView.wrap.visible = false;
        if (e._eliteShown) {
          e._eliteShown = false;
          this._writeEnemyMatrix(e); // back to the instanced tiers (3x scale)
        }
      }
    }
  }

  /**
   * Keep the two alien tiers in sync with the living horde:
   *  1. release pool slots whose enemy died or left the near band
   *     (|Δz| >= model.nearRange) — alive enemies fall back to the far tier,
   *  2. assign free slots to the NEAREST unassigned living enemies within the
   *     band (sorted by distance; the pool is bounded, so the closest enemies
   *     always get the animated clones),
   *  3. advance the pooled mixers by `dt` and re-face the squad.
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
    if (freeSlots > 0) {
      const buf = this._assignBuf;
      buf.length = 0;
      for (const e of this.enemies) {
        // Elites are excluded: they render via dedicated 3x clones
        // (_syncEliteModels) so the regular pool never double-draws them.
        if (!e.alive || e._pooled || e.elite) continue;
        if (Math.abs(e.z - squadZ) >= nearRange) continue;
        buf.push(e);
      }
      // Nearest-first so the bounded pool always covers the closest enemies.
      buf.sort((a, b) => Math.abs(a.z - squadZ) - Math.abs(b.z - squadZ));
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
      if (slot.mixer) slot.mixer.update(dt);
      const e = slot.enemy;
      slot.wrap.position.set(e.x, 0, e.z);
      slot.wrap.rotation.y = e.rotY;
    }
  }

  /**
   * Build the stage boss. Visual variant and stats scale with the stage:
   * 1 = red brute, 2 = armored twin-turret giant (wider engage range, 2-unit
   * melee), 3+ = mega boss (bigger, crown + horns, faster unit drain).
   */
  _buildBoss() {
    const cfg = SETTINGS.boss;
    const stage = this.layout.stage;
    const g = new THREE.Group();

    // Stage scaling for HP and combat stats
    const hp = Math.round(cfg.hp * (1 + (stage - 1) * SETTINGS.stage.bossHpPerStage));
    let scale = cfg.scale;
    let engageRadius = cfg.engageRadius;
    let contactInterval = cfg.contactInterval;
    let contactDamage = cfg.contactDamage;
    let dps = cfg.dps;

    // Visual variant per stage
    const variant = stage === 1 ? 'brute' : stage === 2 ? 'twinTurret' : 'mega';
    let mat;
    if (variant === 'twinTurret') {
      mat = new THREE.MeshStandardMaterial({ color: 0x7a1f2b, roughness: 0.35, metalness: 0.75 });
      engageRadius *= SETTINGS.stage.twinTurretEngageFactor;
      contactDamage = SETTINGS.stage.twinTurretContactDamage;
    } else if (variant === 'mega') {
      mat = new THREE.MeshStandardMaterial({ color: 0x8f1d1d, roughness: 0.5, metalness: 0.4 });
      scale *= SETTINGS.stage.megaScaleFactor;
      contactInterval *= SETTINGS.stage.megaContactIntervalFactor;
      dps *= SETTINGS.stage.megaDpsFactor;
    } else {
      mat = new THREE.MeshStandardMaterial({ color: 0xc22b2b, roughness: 0.55 });
    }

    const body = new THREE.Mesh(ENEMY_BODY_GEO, mat);
    body.position.y = 0.55;
    g.add(body);
    const head = new THREE.Mesh(ENEMY_HEAD_GEO, mat);
    head.position.y = 1.18;
    g.add(head);

    if (variant === 'brute') {
      for (const x of [-0.34, 0.34]) {
        const spike = new THREE.Mesh(ENEMY_SPIKE_GEO, mat);
        spike.position.set(x, 0.95, 0);
        g.add(spike);
      }
    } else if (variant === 'twinTurret') {
      // Dark armor plates on the chest and shoulders
      const plateMat = new THREE.MeshStandardMaterial({ color: 0x3a3a44, roughness: 0.3, metalness: 0.85 });
      const chest = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.4, 0.3), plateMat);
      chest.position.set(0, 0.6, -0.18);
      g.add(chest);
      // Twin turrets: two cannons mounted on the shoulders, aimed forward
      const turretGeo = new THREE.CylinderGeometry(0.09, 0.11, 0.7, 10);
      turretGeo.rotateX(Math.PI / 2);
      for (const x of [-0.4, 0.4]) {
        const pad = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.28), plateMat);
        pad.position.set(x, 1.0, 0);
        g.add(pad);
        const turret = new THREE.Mesh(turretGeo, plateMat);
        turret.position.set(x, 1.05, -0.3);
        g.add(turret);
      }
    } else {
      // Mega boss: horns plus a golden crown
      const hornMat = new THREE.MeshStandardMaterial({ color: 0x2b2b33, roughness: 0.4, metalness: 0.6 });
      for (const x of [-0.3, 0.3]) {
        const horn = new THREE.Mesh(ENEMY_SPIKE_GEO, hornMat);
        horn.position.set(x, 1.35, 0);
        horn.rotation.z = x > 0 ? -0.5 : 0.5;
        g.add(horn);
      }
      const crownMat = new THREE.MeshStandardMaterial({
        color: 0xffc93c,
        roughness: 0.25,
        metalness: 0.9,
        emissive: 0x7a5a00,
        emissiveIntensity: 0.35,
      });
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.045, 8, 18), crownMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 1.36;
      g.add(band);
      const crownSpikeGeo = new THREE.ConeGeometry(0.05, 0.16, 6);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const spike = new THREE.Mesh(crownSpikeGeo, crownMat);
        spike.position.set(Math.cos(a) * 0.2, 1.45, Math.sin(a) * 0.2);
        g.add(spike);
      }
    }

    g.scale.setScalar(scale);
    g.position.set(0, 0, this.layout.bossZ);
    this.group.add(g);

    const hpLabel = makeHpLabel(1.5);
    hpLabel.set(String(hp));
    hpLabel.sprite.position.set(0, 1.4 * scale + 1.0, this.layout.bossZ);
    this.group.add(hpLabel.sprite);

    this.boss = {
      mesh: g,
      mat,
      variant,
      hp: hpLabel,
      hpLeft: hp,
      hpMax: hp,
      alive: true,
      dmgTimer: contactInterval, // countdown to the next melee hit
      engageRadius,
      contactInterval,
      contactDamage,
      dps,
      hitRadius: 1.6 * (scale / cfg.scale), // generous hit radius around the giant body
      hitMaxY: 6 * (scale / cfg.scale),
    };
  }

  /** True when a z coordinate falls inside one of the bridge divider sections. */
  _inDividerSection(z) {
    for (const sec of SETTINGS.bridge.dividerSections) {
      if (z <= sec.zStart && z >= sec.zEnd) return true;
    }
    return false;
  }

  /** True when (x, z) overlaps a gate panel or barrel — keep the carpet clear. */
  _nearObstacle(x, z) {
    for (const g of this.layout.gates) {
      if (Math.abs(z - g.z) < 1.4) return true;
    }
    for (const b of this.layout.barrels) {
      const dx = x - b.x;
      const dz = z - b.z;
      if (dx * dx + dz * dz < 1.0) return true;
    }
    return false;
  }

  /** True when x falls in the wave's lateral gap band (tactical corridor). */
  _inLateralGap(x, style) {
    if (!style) return false;
    const w = SETTINGS.enemies.gaps.width;
    const carpet = SETTINGS.enemies.carpet;
    if (style === 'left') return x < carpet.xMin + w;
    if (style === 'right') return x > carpet.xMax - w;
    if (style === 'center') return Math.abs(x) < w / 2;
    return false;
  }

  /** Bullet hit test against enemy soldiers. Consumes the bullet on a hit. */
  hitTest(pos) {
    const cfg = SETTINGS.enemies;
    const eliteCfg = cfg.elite;
    // Active-range culling: bullets only ever travel ~maxRange ahead of the
    // squad, so enemies farther than activeRange away can never be hit.
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (Math.abs(e.z - this._squadZ) >= cfg.activeRange) continue;
      const dx = pos.x - e.x;
      const dz = pos.z - e.z;
      // Elites have a wider hit radius matching their 3x body.
      const r = e.elite ? eliteCfg.hitRadius : 0.55;
      if (dx * dx + dz * dz > r * r) continue;
      if (pos.y < 0 || pos.y > (e.elite ? eliteCfg.hitMaxY : 1.3)) continue;
      // v1.1.4: frontal shield armor. Bullets landing on the elite's facing
      // hemisphere (the squad side — rotY tracks the squad every frame) are
      // deflected by the riot shield and deal only `damageMultiplier` (~30%)
      // damage with metallic ricochet sparks; flank/rear hits bypass the
      // shield and deal full damage.
      let dmg = cfg.bulletDamage;
      let shielded = false;
      if (e.elite) {
        const frontal = dx * Math.sin(e.rotY) + dz * Math.cos(e.rotY);
        if (frontal > 0) {
          dmg *= eliteCfg.damageMultiplier;
          shielded = true;
        }
      }
      e.hpLeft -= dmg;
      if (shielded) {
        this.effects.burst(pos, 0xcfd8e6, 2, 0.45); // metallic shield sparks
      } else {
        this.effects.hitFlash(pos);
      }
      if (e.hpLeft <= 0) {
        this.effects.burst(
          _enemyPos.set(e.x, e.elite ? 2.4 : 0.8, e.z),
          0xff6655,
          e.elite ? 16 : 8,
          e.elite ? 1.1 : 0.6
        );
        this._removeEnemy(e);
        if (this.onEnemyKilled) this.onEnemyKilled();
      } else if (e.elite && e._eliteView) {
        e._eliteView.hpLabel.set(String(Math.ceil(e.hpLeft))); // redraw only on change
      }
      return true;
    }

    // The boss takes bullet damage too (weapon upgrades matter in the fight)
    const boss = this.boss;
    if (boss && boss.alive) {
      const bdx = pos.x - boss.mesh.position.x;
      const bdz = pos.z - boss.mesh.position.z;
      if (bdx * bdx + bdz * bdz < boss.hitRadius * boss.hitRadius && pos.y > 0 && pos.y < boss.hitMaxY) {
        boss.hpLeft -= cfg.bulletDamage;
        this.effects.hitFlash(pos);
        if (boss.hpLeft <= 0) {
          this._defeatBoss();
        } else {
          boss.hp.set(String(Math.ceil(boss.hpLeft)));
        }
        return true;
      }
    }
    return false;
  }

  update(dt, crowdCenter) {
    const cfg = SETTINGS.enemies;
    this._squadZ = crowdCenter.z;

    // Cull dead entries and enemies far behind the squad so the enemy list
    // (and hit tests) stay cheap over a long carpet run.
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e.alive) {
        this.enemies.splice(i, 1);
      } else if (e.z > crowdCenter.z + 25) {
        if (e._eliteView) this._removeEliteView(e);
        this._hideEnemy(e);
        e.alive = false;
        this.enemies.splice(i, 1);
      }
    }

    // Active-range simulation: the whole carpet is rendered, but only enemies
    // within activeRange of the squad rotate to face it and can clash.
    // Enemies are stationary (speed 0) and hold their ground.
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (Math.abs(e.z - crowdCenter.z) >= cfg.activeRange) continue;
      const dx = crowdCenter.x - e.x;
      const dz = crowdCenter.z - e.z;
      const d = Math.hypot(dx, dz) || 0.0001;
      e.rotY = Math.atan2(dx, dz);
      this._writeEnemyMatrix(e);

      if (d < cfg.clashRadius) {
        this.effects.burst(
          _enemyPos.set(e.x, e.elite ? 1.6 : 0.8, e.z),
          0xff6655,
          e.elite ? 12 : 6,
          0.55
        );
        this._removeEnemy(e);
        // The elite Super Soldier cancels 3 player soldiers instead of 1.
        const losses = e.elite ? cfg.elite.clashSoldiers : 1;
        for (let i = 0; i < losses; i++) this.crowd.loseSoldier();
      }
    }

    // Two-tier alien LOD: near-tier pool clones advance here; the far tier is
    // drawn by the instanced alien batches (matrices kept in sync above).
    this._syncAlienModels(crowdCenter.z, dt);

    // Elite Super Soldiers: dedicated 3x clones within the near band.
    this._syncEliteModels(crowdCenter.z, dt);

    // Upload instance matrix changes (kills, clashes, facing updates)
    if (this._matrixDirty) {
      this.bodyInst.instanceMatrix.needsUpdate = true;
      this.headInst.instanceMatrix.needsUpdate = true;
      if (this.alienBodyInst) {
        this.alienBodyInst.instanceMatrix.needsUpdate = true;
        this.alienHeadInst.instanceMatrix.needsUpdate = true;
      }
      this._matrixDirty = false;
    }

    this._updateBoss(dt, crowdCenter);
  }

  _updateBoss(dt, crowdCenter) {
    const boss = this.boss;
    if (!boss.alive) return;

    const dx = crowdCenter.x - boss.mesh.position.x;
    const dz = crowdCenter.z - boss.mesh.position.z;
    if (Math.hypot(dx, dz) > boss.engageRadius) return;

    // Melee: pop soldiers every contactInterval while engaged
    boss.dmgTimer -= dt;
    if (boss.dmgTimer <= 0) {
      boss.dmgTimer += boss.contactInterval;
      for (let i = 0; i < boss.contactDamage; i++) this.crowd.loseSoldier();
    }

    // Sustained melee damage while the squad is on top of the boss
    boss.hpLeft -= boss.dps * dt;
    this._bossFlashTimer -= dt;
    if (this._bossFlashTimer <= 0) {
      this._bossFlashTimer = 0.12;
      this.effects.hitFlash(
        new THREE.Vector3(
          boss.mesh.position.x + (Math.random() - 0.5) * 2,
          1.5 + Math.random() * 2.5,
          boss.mesh.position.z + (Math.random() - 0.5) * 2
        )
      );
    }

    if (boss.hpLeft <= 0) {
      this._defeatBoss();
    } else {
      boss.hp.set(String(Math.ceil(boss.hpLeft)));
    }
  }

  _defeatBoss() {
    const boss = this.boss;
    boss.alive = false;
    this.effects.burst(boss.mesh.position, 0xff5533, 18, 1.3);
    this.effects.burst(boss.mesh.position, 0xffcc44, 12, 1.0);
    this._disposeBoss();
    if (this.onVictory) this.onVictory();
  }

  /** Remove the boss mesh + HP label and free its per-build GPU resources. */
  _disposeBoss() {
    const boss = this.boss;
    this.group.remove(boss.mesh);
    this.group.remove(boss.hp.sprite);
    boss.hp.sprite.material.map.dispose();
    boss.hp.sprite.material.dispose();
    // All boss materials are per-build; geometries may be shared module-level
    // resources (body/head/spike), so only dispose the unique ones.
    const mats = new Set();
    boss.mesh.traverse((obj) => {
      if (obj.geometry && obj.geometry !== ENEMY_BODY_GEO && obj.geometry !== ENEMY_HEAD_GEO && obj.geometry !== ENEMY_SPIKE_GEO) {
        obj.geometry.dispose();
      }
      if (!obj.material) return;
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of list) mats.add(m);
    });
    for (const m of mats) m.dispose();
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