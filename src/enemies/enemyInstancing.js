// Primitive instanced-mesh methods (red fallback bodies + debug-slot sizing).
import * as THREE from 'three';
import { SETTINGS } from '../settings.js';
import {
  DEBUG_CAPACITY,
  ENEMY_BODY_GEO,
  ENEMY_BODY_MAT,
  ENEMY_BODY_Y,
  ENEMY_HEAD_GEO,
  ENEMY_HEAD_MAT,
  ENEMY_HEAD_Y,
  alienState,
  alienReady,
  _mat4,
  _quat,
  _euler,
  _vPos,
  _vScale,
  _vZero,
} from './enemyModels.js';

export const instancingMethods = {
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
  },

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
  },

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
    for (const inst of [this.bodyInst, this.headInst, this.alienBodyInst, this.alienHeadInst, this.alienEyeInst, this.alienEyeGlowInst]) {
      if (!inst) continue;
      this.group.remove(inst);
      inst.dispose(); // frees the instance buffers only
    }
    this.bodyInst = null;
    this.headInst = null;
    this.alienBodyInst = null;
    this.alienHeadInst = null;
    this.alienEyeInst = null;
    this.alienEyeGlowInst = null;
    this.enemies = [];
    this._debugElites = []; // debug elites belonged to the cleared carpet
  },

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
  },

  /** Hide an enemy instantly by writing its instance matrices at scale 0. */
  _hideEnemy(e) {
    _mat4.compose(_vPos.set(e.x, 0, e.z), _quat.identity(), _vZero);
    this.bodyInst.setMatrixAt(e.index, _mat4);
    this.headInst.setMatrixAt(e.index, _mat4);
    if (this.alienBodyInst) {
      this.alienBodyInst.setMatrixAt(e.index, _mat4);
      this.alienHeadInst.setMatrixAt(e.index, _mat4);
      if (this.alienEyeInst) this.alienEyeInst.setMatrixAt(e.index, _mat4);
      if (this.alienEyeGlowInst) this.alienEyeGlowInst.setMatrixAt(e.index, _mat4);
    }
    this._matrixDirty = true;
  },

  _removeEnemy(e) {
    e.alive = false;
    if (e._eliteView) this._removeEliteView(e);
    this._hideEnemy(e);
  },

};
