// Elite Super Soldier views: 3x animated clones, shield attachment/posing,
// floating HP bars, and the per-frame `_syncEliteModels` band manager.
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { SETTINGS } from '../settings.js';
import { alienState, shieldState, _vScale } from './enemyModels.js';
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
    // v1.1.9: cache the arm bones — the idle clip flails both arms every
    // frame, so `_poseEliteArms` overwrites their rotations after each
    // mixer.update(dt) (left arm locked behind the shield, right arm still).
    let armLeft = null;
    let armRight = null;
    body.traverse((o) => {
      if (!armLeft && o.name === 'arm-left') armLeft = o;
      if (!armRight && o.name === 'arm-right') armRight = o;
    });
    const hpLabel = makeHpLabel(eliteCfg.labelHeight);
    hpLabel.set(String(Math.ceil(e.hpLeft)));
    hpLabel.sprite.position.set(
      e.x,
      SETTINGS.enemies.model.height * eliteCfg.scale + 0.55,
      e.z
    );
    this.group.add(hpLabel.sprite);
    e._eliteView = { wrap, body, mixer, hpLabel, shield: null, armLeft, armRight, time: 0 };
    this._attachShield(e);
  },

  /**
   * Attach a cloned shield-rectangle mesh to an elite view. v1.1.9: parented
   * to the 'arm-left' bone and locked behind the shield — the arm points
   * forward and slightly inward (posed by `_poseEliteArms` after every
   * mixer.update) with the slab sitting in the hand's local space directly
   * in front of the chest, below the mouth. The idle clip flails both arm
   * bones every frame, so the arm rotations are explicitly overwritten after
   * each mixer update — the mixer can never drag the shield out of the grip
   * pose. Fallback: a plain torso-front placement on the wrap when the bone
   * or the shield glb is unavailable.
   */
  _attachShield(e) {
    const view = e._eliteView;
    if (!view || view.shield || !shieldState.template) return;
    const eliteCfg = SETTINGS.enemies.elite;
    const shield = shieldState.template.clone(true); // shares geometry/material
    const box = new THREE.Box3().setFromObject(shieldState.template);
    // v1.1.4: grip the shield at `shieldScale` (1.25x) the v1.1.3 torso-cover
    // size. The glb's origin sits at its BOTTOM edge (v1.1.3 centering math).
    const worldScale =
      (eliteCfg.shieldHeight / Math.max(box.max.y - box.min.y, 1e-4)) *
      (eliteCfg.shieldScale ?? 1);
    const bone = view.armLeft;
    if (bone) {
      // v1.1.9: the shield is a child of the 'arm-left' bone, so its local
      // offset/scale live in bone space — divide out the bone's world scale
      // (the 3x-scaled body root) to keep the slab at the configured world
      // size and the hand offset in world units: position (0, -0.05, 0.22)
      // in front of the chest below the mouth, rotation locked upright.
      view.body.updateMatrixWorld(true);
      const boneScale = bone.getWorldScale(_vScale).x || 1;
      shield.position.set(0, -0.05 / boneScale, 0.22 / boneScale);
      shield.rotation.set(0, 0, 0);
      shield.scale.setScalar(worldScale / boneScale);
      bone.add(shield);
    } else {
      // Fallback (no arm-left bone): plain torso-front placement on the wrap.
      const modelH = SETTINGS.enemies.model.height * eliteCfg.scale;
      const chinY = modelH * 0.7; // shoulder/chin line on the 3x alien
      const topDrop = 0.35; // top edge sits this far BELOW the chin line
      const forwardZ = 1.55; // torso clearance
      shield.position.set(
        0,
        chinY - topDrop - (box.max.y - box.min.y) * worldScale,
        forwardZ
      );
      shield.scale.setScalar(worldScale);
      view.wrap.add(shield);
    }
    view.shield = shield;
    this._poseEliteArms(view); // lock the grip pose immediately
  },

  /**
   * v1.1.9: lock the elite's arm pose AFTER every `mixer.update(dt)`. The
   * idle clip in character-alien.glb overrides both arm bones every frame
   * (the arms flap sideways), so the mixer's output is explicitly
   * overwritten here: 'arm-left' points forward and slightly inward behind
   * the shield (the hand sits hidden at the shield's back center) with a
   * subtle `sin(time * 2.5) * 0.05` pitch bob so the shield — parented to
   * the bone — sways naturally with the arm; 'arm-right' stays completely
   * still at the side.
   */
  _poseEliteArms(view) {
    if (view.armLeft) {
      view.armLeft.rotation.set(
        -0.9 + Math.sin(view.time * 2.5) * 0.05,
        0.25,
        -0.2
      );
    }
    if (view.armRight) view.armRight.rotation.set(0, 0, 0);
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
        v.time += dt;
        this._poseEliteArms(v); // v1.1.9: lock the arms AFTER the clip runs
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
