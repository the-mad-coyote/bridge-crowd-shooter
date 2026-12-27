// Shared enemy resources + one-time model loaders (v1.1.5 split from the
// enemies.js monolith). Everything here is module-level and created once.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SETTINGS } from '../settings.js';
import { extractAlienEyes, getEyeGlowMaterial } from './enemyEyes.js';
// Instance slots reserved beyond the stage carpet for developer-debug-spawned
// Super Soldiers (EnemyManager.spawnDebugElite, the `0` key in debug mode),
// so on-demand elites can never overflow the instanced batches.
const DEBUG_CAPACITY = 32;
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
// v1.3.0: the alien head glb carries three flat octagonal eye fans baked
// into head-mesh (all verts skinned to the 'head' bone, weight 1.0, so
// head-mesh local space == head-bone space). The glowing-red night eyes
// re-use these exact triangles as an overlay (see enemyEyes.js): `eyeGeo`
// stays in head-mesh/bone local space (near tier parents it to the bone);
// `eyeGeoFar` is baked into the far-tier batch frame.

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
  // v1.3.0 glowing red night eyes (head-mesh local space / far-tier bake).
  eyeGeo: null,
  eyeGeoFar: null,
  eyeMat: null,
  // v1.4.2: additive halo glow replacing the removed UnrealBloomPass.
  eyeGlowGeoFar: null,
  eyeGlowMat: null,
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
        // v1.3.0: glowing red night eyes — re-use the baked eye-fan triangles
        // as an overlay. `eyeGeo` stays in head-mesh/bone local space (near
        // tier parents it to the head bone); `eyeGeoFar` is baked into the
        // far-tier batch frame exactly like bodyGeo/headGeo.
        alienState.eyeGeo = extractAlienEyes(headMesh);
        if (alienState.eyeGeo) {
          alienState.eyeGeoFar = alienState.eyeGeo.clone();
          alienState.eyeGeoFar.applyMatrix4(headMesh.matrixWorld);
          alienState.eyeGeoFar.scale(
            alienState.scale, alienState.scale, alienState.scale);
          alienState.eyeGeoFar.translate(0, alienState.baseY, 0);
          alienState.eyeMat = new THREE.MeshBasicMaterial({
            // v1.4.2: plain vivid red — the bloom pass is gone, the additive
            // halo glow (enemyEyes.js) provides the glow.
            color: 0xff1e1e,
            toneMapped: false, // keep the glow vivid, unaffected by tonemapping
            // v1.3.4: render the eyes cleanly on top of the face plane with
            // zero z-fighting and zero parallax shift at any viewing angle.
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
            depthTest: true, // v1.9.13: occluded by head when turned away
            side: THREE.FrontSide, // v1.9.13: no bleed-through from behind
          });
          // v1.4.2: far-tier halo glow — a plane sized from the eye band
          // bbox, baked into the far-tier batch frame exactly like eyeGeoFar.
          alienState.eyeGeo.computeBoundingBox();
          const ebb = alienState.eyeGeo.boundingBox;
          const gs = SETTINGS.enemies.nightEyeGlowScale;
          alienState.eyeGlowGeoFar = new THREE.PlaneGeometry(
            (ebb.max.x - ebb.min.x) * gs,
            (ebb.max.y - ebb.min.y) * gs
          );
          alienState.eyeGlowGeoFar.translate(
            (ebb.min.x + ebb.max.x) / 2,
            (ebb.min.y + ebb.max.y) / 2,
            ebb.max.z + 0.004
          );
          alienState.eyeGlowGeoFar.applyMatrix4(headMesh.matrixWorld);
          alienState.eyeGlowGeoFar.scale(
            alienState.scale, alienState.scale, alienState.scale);
          alienState.eyeGlowGeoFar.translate(0, alienState.baseY, 0);
          alienState.eyeGlowMat = getEyeGlowMaterial();
        }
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

// --- Sword model for the elite Super Soldiers (v1.2.0) -------------------------
// /models/weapon-sword.glb: grip at the origin, blade along +Y, ~0.448 units
// tall. Loaded ONCE at startup; on failure the elites simply fight swordless
// (the shield + instanced fallbacks still render).
const swordState = {
  template: null,
  failed: false,
};

const swordReady = new Promise((resolve) => {
  new GLTFLoader().load(
    SETTINGS.enemies.elite.swordUrl,
    (gltf) => {
      gltf.scene.updateMatrixWorld(true);
      swordState.template = gltf.scene;
      resolve();
    },
    undefined,
    () => {
      swordState.failed = true;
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
export {
  DEBUG_CAPACITY,
  ENEMY_BODY_GEO,
  ENEMY_HEAD_GEO,
  ENEMY_SPIKE_GEO,
  ENEMY_BODY_MAT,
  ENEMY_HEAD_MAT,
  ENEMY_BODY_Y,
  ENEMY_HEAD_Y,
  alienState,
  alienReady,
  shieldState,
  shieldReady,
  swordState,
  swordReady,
  _mat4,
  _quat,
  _euler,
  _vPos,
  _vUnit,
  _vZero,
  _vScale,
  _enemyPos,
};
