// Elite Super Soldier views: 3x animated clones, shield attachment/posing,
// floating HP bars, and the per-frame `_syncEliteModels` band manager.
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { SETTINGS } from '../settings.js';
import { alienState, shieldState, swordState, swordReady } from './enemyModels.js';
import { attachAlienEyes } from './enemyEyes.js';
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
const SHIELD_Z = 1.58;

// v1.2.0 sword-swing keyframes for the `arm-right` bone (Euler XYZ, applied
// Z-then-Y-then-X). The bind pose is a T-pose: the right arm extends along
// −X and the sword (grip at its origin, blade +Y) is parented to the hand at
// ≈(−0.284, 0, 0.03), so at rest the blade points straight up. The windup
// raises the arm overhead (Z → ≈ −97°) drawing the sword back; the slash
// sweeps it down/forward toward the squad (X → ≈ +92°, arm ends pointing
// ≈ +Z); recover lerps back to the rest pose. Smoothstep-eased per phase.
const SWING_POSE_REST = { x: 0, y: 0, z: 0 };
const SWING_POSE_WINDUP = { x: 0.3, y: 0.4, z: -1.7 };
const SWING_POSE_SLASH = { x: 1.6, y: 0.2, z: -1.2 };

/** Write the arm-right Euler rotation for the current swing phase into `out`. */
function eliteSwingArmRotation(swing, out) {
  const ec = SETTINGS.enemies.elite;
  let from = SWING_POSE_REST;
  let to = SWING_POSE_REST;
  let t = 1;
  if (swing.phase === 'windup') {
    from = SWING_POSE_REST;
    to = SWING_POSE_WINDUP;
    t = Math.min(swing.timer / ec.swingWindup, 1);
  } else if (swing.phase === 'slash') {
    from = SWING_POSE_WINDUP;
    to = SWING_POSE_SLASH;
    t = Math.min(swing.timer / ec.swingSlash, 1);
  } else if (swing.phase === 'recover') {
    from = SWING_POSE_SLASH;
    to = SWING_POSE_REST;
    t = Math.min(swing.timer / ec.swingRecover, 1);
  }
  const s = t * t * (3 - 2 * t); // smoothstep — snappy windup/slash, soft recover
  out.set(
    from.x + (to.x - from.x) * s,
    from.y + (to.y - from.y) * s,
    from.z + (to.z - from.z) * s
  );
}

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
    // v1.8.1: reuse a free pooled view (cap elite.poolSize) instead of cloning.
    const free = (this._elitePool || []).find((v) => !v.enemy);
    if (free) {
      free.enemy = e;
      e._eliteView = free;
      free.time = 0;
      free.hpLabel.set(String(Math.ceil(e.hpLeft)));
      this._attachShield(e);
      this._attachSword(e);
      this._poseEliteArms(free, e);
      return;
    }
    if ((this._elitePool || []).length >= (eliteCfg.poolSize ?? 6)) return;
    const wrap = new THREE.Group();
    wrap.visible = false;
    const body = skeletonClone(alienState.template); // skeleton-safe deep clone
    body.scale.setScalar(alienState.scale * eliteCfg.scale);
    body.position.y = alienState.baseY * eliteCfg.scale;
    body.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    wrap.add(body);
    // v1.3.0: bone-bound glowing red eyes (night-only; setNight toggles).
    attachAlienEyes(body, alienState.eyeGeo, alienState.eyeMat, this._eyesNight);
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
    e._eliteView = { wrap, body, mixer: null, hpLabel, shield: null, sword: null, armLeft, armRight, time: 0, enemy: e };
    (this._elitePool || (this._elitePool = [])).push(e._eliteView); // v1.8.1 pool
    this._attachShield(e);
    this._attachSword(e); // v1.2.0: 3x sword in the free right hand
    this._poseEliteArms(e._eliteView, e); // lock the rest + grip pose immediately
  },

  /**
   * v1.2.0: attach the 3x sword to an elite view. The sword glb's grip sits at
   * its origin with the blade along +Y, so it is parented to the `arm-right`
   * bone at the hand (≈(−0.284, 0, 0.03) in bone space — the bind pose is a
   * T-pose with identity joint rotations, so bone axes align with root axes)
   * and rides the swing animation for free. The bone lives inside `body`
   * (scaled `alienState.scale × elite.scale`), so the local scale compensates
   * (`swordScale / bodyScale`) to keep the blade at `swordScale ×` its native
   * ~0.448 height in world space. Falls back to the wrap root if the bone is
   * missing (instanced-only fallback). Geometries/materials are template-
   * shared and never disposed here; `_removeEliteView` drops the clone with
   * the wrap.
   */
  _attachSword(e) {
    const view = e._eliteView;
    if (!view || view.sword || !swordState.template) return;
    const eliteCfg = SETTINGS.enemies.elite;
    const sword = swordState.template.clone(true); // shares geometry/material
    sword.name = 'elite-sword';
    const bodyScale = view.body.scale.x || 1;
    sword.position.set(-0.284, 0, 0.03); // grip at the right hand (bone space)
    sword.scale.setScalar(eliteCfg.swordScale / bodyScale);
    const armRight = view.armRight;
    (armRight || view.wrap).add(sword);
    sword.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    view.sword = sword;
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
    shield.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    view.wrap.add(shield);
    view.shield = shield;
  },

  /**
   * v1.1.10: owns the arm bones exclusively (elites get NO AnimationMixer —
   * the glb's idle clip flails both arm bones every frame, which is what
   * dragged the shield behind the back and stuck the arms in a T-pose).
   * The glb's bind pose is a T-pose — every bone rest rotation is identity
   * and the arm geometry extends along ±X in bind space. 'arm-left' swings
   * forward + inward (Z −1.22 rad ≈ −70°, X −0.35 rad ≈ −20°) so his left
   * hand tucks behind the root-space shield instead of sticking out sideways,
   * synced with the shield's `sin(time * 3) * 0.02` vertical bob.
   *
   * v1.2.0: 'arm-right' holds the 3x sword (parented to the bone, blade +Y =
   * straight up at the rest identity). When the elite's `_swing` state machine
   * is active (windup/slash/recover) the right arm is driven through
   * `eliteSwingArmRotation` instead of the rest pose, so the sword sweeps
   * overhead → down/forward toward the squad; the sword rides the bone for
   * free. Idle (or no swing yet) keeps the bind-identity rest pose.
   */
  _poseEliteArms(view, e) {
    if (view.shield) {
      view.shield.position.y = SHIELD_Y + Math.sin(view.time * 3) * 0.02;
    }
    if (view.armRight) {
      const swing = e && e._swing;
      if (swing && swing.phase !== 'idle') {
        eliteSwingArmRotation(swing, view.armRight.rotation);
      } else {
        // Rest: bind identity — arm out to the side, sword blade straight up.
        view.armRight.rotation.set(0, 0, 0);
      }
    }
    if (view.armLeft) {
      // Forward swing synced with the shield bob (a touch more forward at
      // the bob's peak so the hand stays tucked behind the slab).
      const swing = Math.sin(view.time * 3) * 0.02;
      view.armLeft.rotation.set(-0.35 + swing, 0, -1.22);
    }
  },

  /** v1.8.1: recycle the view into the pool (hidden, unbound) for reuse. */
  _removeEliteView(e) {
    const view = e._eliteView;
    if (!view) return;
    if (view.mixer) view.mixer.stopAllAction();
    view.wrap.visible = false;
    view.hpLabel.sprite.visible = false;
    view.enemy = null;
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
    const nearRange = SETTINGS.enemies.elite.nearRange ?? SETTINGS.enemies.model.nearRange;
    const cap = SETTINGS.enemies.elite.poolSize ?? 6;
    // v1.8.1: Z-window only, nearest-first, capped at the pooled view count.
    const [eLo, eHi] = this.getActiveEnemyRange(squadZ, nearRange, nearRange);
    const candidates = [];
    for (let ei = eLo; ei < eHi; ei++) {
      const e = this.enemies[ei];
      if (e.elite && e.alive && !e._debug && Math.abs(e.z - squadZ) < nearRange) candidates.push(e);
    }
    for (const e of this._debugElites) {
      if (e.elite && e.alive && Math.abs(e.z - squadZ) < nearRange) candidates.push(e);
    }
    candidates.sort((a, b) => Math.abs(a.z - squadZ) - Math.abs(b.z - squadZ));
    const shown = new Set(candidates.slice(0, cap));
    for (const e of candidates) {
      if (!shown.has(e)) { // beyond pool cap: recycle any view, fall back to far tier
        if (e._eliteView) this._removeEliteView(e);
        e._eliteShown = false;
        continue;
      }
      if (!e._eliteView) this._buildEliteView(e);
      const v = e._eliteView;
      if (!v) continue;
      v.wrap.visible = true;
      v.hpLabel.sprite.visible = true;
      v.hpLabel.sprite.position.set(e.x, SETTINGS.enemies.model.height * SETTINGS.enemies.elite.scale + 0.55, e.z);
      v.wrap.position.set(e.x, 0, e.z);
      v.wrap.rotation.y = e.rotY;
      if (v.mixer) v.mixer.update(dt);
      v.time += dt;
      this._poseEliteArms(v, e);
      if (!e._eliteShown) {
        e._eliteShown = true;
        this._hideEnemy(e);
      }
    }
    // Release pooled views whose elite left the band / died (recycled, not destroyed).
    for (const v of this._elitePool || []) {
      const e = v.enemy;
      if (!e || !e.alive || Math.abs(e.z - squadZ) >= nearRange) {
        if (e && e._eliteView === v) { this._removeEliteView(e); e._eliteShown = false; }
      }
    }
  },
};
