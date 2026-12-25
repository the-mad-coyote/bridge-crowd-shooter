// Elite Super Soldier views: 3x animated clones, shield attachment/posing,
// floating HP bars, and the per-frame `_syncEliteModels` band manager.
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { SETTINGS } from '../settings.js';
import { alienState, shieldState, _mat4 } from './enemyModels.js';
import { makeHpLabel } from './barrels.js';

export const eliteMethods = {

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
  },

  /**
   * Attach a cloned shield-rectangle mesh to an elite view. Parented to the
   * 'arm-left' bone, but the local matrix is re-solved EVERY FRAME by
   * `_poseEliteShield()` after the mixer update, so the idle clip can never
   * drag the shield out of its grip pose — v1.1.4 solved it once at the bind
   * pose and the clip overwrote the arm on the very next frame. Fallback: a
   * plain torso-front placement on the wrap when the bone or the shield glb
   * is unavailable.
   */
  _attachShield(e) {
    const view = e._eliteView;
    if (!view || view.shield || !shieldState.template) return;
    const eliteCfg = SETTINGS.enemies.elite;
    const shield = shieldState.template.clone(true); // shares geometry/material
    const box = new THREE.Box3().setFromObject(shieldState.template);
    // v1.1.4: grip the shield at `shieldScale` (1.25x) the v1.1.3 torso-cover
    // size. The glb's origin sits at its BOTTOM edge (v1.1.3 centering math).
    const s =
      (eliteCfg.shieldHeight / Math.max(box.max.y - box.min.y, 1e-4)) *
      (eliteCfg.shieldScale ?? 1);
    // v1.1.7: lower the slab so its TOP edge sits at shoulder/chin height
    // (the face stays clearly visible — v1.1.5 centered it on the torso,
    // which put the top edge over the elite's eyes) and push it further
    // forward for a clear gap between the body and the shield.
    const modelH = SETTINGS.enemies.model.height * eliteCfg.scale;
    const chinY = modelH * 0.7; // shoulder/chin line on the 3x alien
    // The glb origin sits at the slab's BOTTOM edge, so dropping the origin
    // by the full scaled height puts the TOP edge exactly at chinY.
    const desired = new THREE.Matrix4().compose(
      new THREE.Vector3(0, chinY - (box.max.y - box.min.y) * s, 1.25),
      new THREE.Quaternion(), // upright, no tilt
      new THREE.Vector3(s, s, s)
    );
    let bone = null;
    view.body.traverse((o) => {
      if (!bone && o.name === 'arm-left') bone = o;
    });
    view.shieldBone = bone;
    view.shieldDesired = desired;
    if (bone) {
      shield.matrixAutoUpdate = false;
      bone.add(shield);
    } else {
      shield.position.setFromMatrixPosition(desired);
      shield.scale.setScalar(s);
      view.wrap.add(shield);
    }
    view.shield = shield;
    this._poseEliteShield(view); // initial solve (no-op without the bone)
  },

  /**
   * v1.1.5: pose the elite's left arm and re-solve the shield's local matrix.
   * MUST run after `mixer.update(dt)` every frame — the idle clip writes the
   * arm rotation each frame, so a one-time pose never survives. The re-solve
   * pins the shield's world pose to `view.shieldDesired` (wrap-local: torso
   * front, upright, `shieldScale`), so the slab stays in the grip position
   * even while the shoulder chain animates.
   */
  _poseEliteShield(view) {
    const bone = view.shieldBone;
    if (!bone || !view.shield) return;
    // v1.1.7 grip pose: character-alien.glb has a single-bone arm-left (no
    // elbow joint), so swing the whole arm forward (rotation.x) and tuck it
    // inward (rotation.y/z) toward the back center of the slab — the hand
    // reads as hidden behind the shield holding it up instead of sticking
    // out sideways. Overwrites the clip's arm-left track for this frame.
    bone.rotation.set(-1.2, 0.2, -0.1);
    view.wrap.updateMatrixWorld(true);
    const desiredWorld = _mat4.copy(view.wrap.matrixWorld).multiply(view.shieldDesired);
    view.shield.matrix.copy(bone.matrixWorld).invert().multiply(desiredWorld);
  },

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
  },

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
        this._poseEliteShield(v); // v1.1.5: grip pose AFTER the clip runs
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
  },
};
