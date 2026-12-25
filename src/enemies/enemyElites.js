// Elite Super Soldier views: 3x animated clones, shield attachment/posing,
// floating HP bars, and the per-frame `_syncEliteModels` band manager.
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { SETTINGS } from '../settings.js';
import { alienState, shieldState } from './enemyModels.js';
import { makeHpLabel } from './barrels.js';

// v1.1.11 shield placement, in wrap/root space (wrap origin = the elite's
// feet, +Z = the elite's facing direction toward the player): the slab sits
// in front of the lower chest/belly below the chin, facing +Z, never
// covering the eyes/mouth. The shield glb's origin is its bottom edge, so
// `shieldY = 0.28` puts the slab's bottom at 0.28 and its top (world height
// 1.925 × 1.25 = 2.406) at ~2.69 — just below the ~2.83 chin line of the
// 3x body. v1.1.11: `shieldZ = 0.58` pushes the slab further forward along
// +Z so it sits cleanly in front of the outstretched left hand (the posed
// arm reaches ~0.5 forward) without the hand poking through the shield's
// front face — the hand stays tucked fully behind the slab.
const SHIELD_Y = 0.28;
const SHIELD_Z = 0.58;

export const eliteMethods = {

  /**
   * Lazily build the near-tier view for an elite: a dedicated 3x
   * SkeletonUtils.clone of the alien template + a cloned shield + a floating
   * HP bar (the boss's makeHpLabel component, scaled down). Called on demand
   * from `_syncEliteModels()` once the .glb is available; destroyed by
   * `_removeEliteView()` on death/cull/reset. Geometries/materials are
   * template-shared and never disposed here.
   *
   * v1.1.10: NO AnimationMixer is created for the elite. The glb's idle clip
   * animates `arm-left.rotation` / `arm-right.rotation` every frame (±30–45°
   * Z flail), which is what dragged the shield behind the back and stuck the
   * arms out in a T-pose in earlier attempts. Without a mixer, nothing ever
   * touches the bone transforms — `_poseEliteArms` owns them exclusively.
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
    // v1.1.10: cache the arm bones — posed by `_poseEliteArms` (no mixer
    // overrides them anymore).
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
    e._eliteView = { wrap, body, mixer: null, hpLabel, shield: null, armLeft, armRight, time: 0 };
    this._attachShield(e);
    this._poseEliteArms(e._eliteView); // lock the rest + grip pose immediately
  },

  /**
   * Attach a cloned shield-rectangle mesh to an elite view. v1.1.11: the
   * shield is parented to `view.wrap` — the Super Soldier's root group, NOT
   * inside the bone hierarchy — and placed cleanly in root space at
   * `(0, 0.28, 0.58)` with `rotation (0, 0, 0)`, facing +Z toward the
   * player. Attaching it to the 'arm-left' bone failed because the
   * Blender-exported bone local axes are twisted (the shield ended up
   * behind his back); root-space placement is deterministic and immune to
   * bone-axis twists. The glb's origin sits at its bottom edge, so the
   * slab spans y ∈ [0.28, 2.69] — in front of the lower chest/belly below
   * the chin, never covering the eyes/mouth.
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
    shield.position.set(0, SHIELD_Y, SHIELD_Z);
    shield.rotation.set(0, 0, 0); // face +Z toward the player
    shield.scale.setScalar(worldScale);
    view.wrap.add(shield);
    view.shield = shield;
  },

  /**
   * v1.1.10: owns the arm bones exclusively (elites get NO AnimationMixer —
   * the glb's idle clip flails both arm bones every frame, which is what
   * dragged the shield behind the back and stuck the arms in a T-pose).
   * The glb's bind pose is a T-pose — every bone rest rotation is identity
   * and the arm geometry extends along ±X in bind space — so both arms are
   * rotated OUT of it into a natural rest with clean, deterministic Euler
   * angles: 'arm-right' hangs straight down at his right side
   * (`rotation.set(0, 0, 0)`), 'arm-left' swings forward + inward (Z −1.22
   * rad ≈ −70°, X −0.35 rad ≈ −20°) so his left hand tucks behind the
   * root-space shield instead of sticking out sideways. The left arm's
   * forward swing is synced with the shield's `sin(time * 3) * 0.02`
   * vertical bob.
   */
  _poseEliteArms(view) {
    if (view.shield) {
      view.shield.position.y = SHIELD_Y + Math.sin(view.time * 3) * 0.02;
    }
    if (view.armRight) {
      // Hangs down at his right side — completely still (bind identity).
      view.armRight.rotation.set(0, 0, 0);
    }
    if (view.armLeft) {
      // Forward swing synced with the shield bob (a touch more forward at
      // the bob's peak so the hand stays tucked behind the slab).
      const swing = Math.sin(view.time * 3) * 0.02;
      view.armLeft.rotation.set(-0.35 + swing, 0, -1.22);
    }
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
        this._poseEliteArms(v); // v1.1.10: arms are mixer-free — pose + bob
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
