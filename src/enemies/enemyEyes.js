// v1.3.0: glowing red alien eyes for night mode. The alien head glb carries
// three flat octagonal eye fans baked into head-mesh (all verts skinned to
// the 'head' bone, weight 1.0, so head-mesh local space == head-bone space).
// The overlay re-uses these exact triangles: |z − 0.1596| < 0.002,
// y ∈ [0.45, 0.545] and x ∈ [−0.11, 0.11] selects exactly the 3 eye fans
// (bbox x ∈ [−0.100, 0.100]). v1.3.1: head-mesh is an INDEXED geometry, so
// the filter walks the index buffer (raw position triples would miss the
// eye triangles entirely → eyes stayed yellow). Kept dependency-free (no
// enemyModels import) so the loaders can pass geometry/material explicitly
// — no import cycles.
import * as THREE from 'three';
import { SETTINGS } from '../settings.js';

const EYE_Z = 0.1596;
const EYE_Z_TOL = 0.002;
const EYE_X_MIN = -0.11;
const EYE_X_MAX = 0.11;
const EYE_Y_MIN = 0.45;
const EYE_Y_MAX = 0.545;
const EYE_LIFT = 0.0002; // v1.3.4: flush against the face plane — polygonOffset (see enemyModels.js eyeMat) prevents z-fighting without parallax shift at angled views

// --- v1.4.2: additive halo glow (replaces the removed UnrealBloomPass) ----------
// One shared radial-gradient CanvasTexture (white center → transparent edge,
// tinted red by the material color) and one shared additive material for every
// alien eye halo. The boss builds its own material per spawn so `_disposeBoss`
// can free it without touching this shared instance (the texture is shared and
// never disposed).
let _glowTexture = null;
let _glowMaterial = null;

function getGlowTexture() {
  if (_glowTexture) return _glowTexture;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(
    size / 2, size / 2, 0,
    size / 2, size / 2, size / 2
  );
  g.addColorStop(0, 'rgba(255, 255, 255, 1)');
  g.addColorStop(0.35, 'rgba(255, 255, 255, 0.5)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  _glowTexture = new THREE.CanvasTexture(canvas);
  return _glowTexture;
}

/** Fresh additive halo material (soft red center, no depth write). */
export function makeEyeGlowMaterial() {
  return new THREE.MeshBasicMaterial({
    map: getGlowTexture(),
    color: 0xff1e1e,
    transparent: true,
    opacity: SETTINGS.enemies.nightEyeGlowOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true, // v1.9.13: occluded by the head when turned away
    side: THREE.FrontSide, // v1.9.13: never bleed through the back of the head
    toneMapped: false,
  });
}

/** Shared halo material for the alien tiers (near pool + far instanced batch). */
export function getEyeGlowMaterial() {
  if (!_glowMaterial) _glowMaterial = makeEyeGlowMaterial();
  return _glowMaterial;
}

// Shared halo plane for the near-tier overlays: every pool clone and elite
// uses the same eyeGeo, so one geometry (sized from its bounding box and
// scaled by nightEyeGlowScale) serves them all.
let _glowGeometry = null;

function getGlowGeometry(eyeGeo) {
  if (_glowGeometry) return _glowGeometry;
  eyeGeo.computeBoundingBox();
  const bb = eyeGeo.boundingBox;
  const s = SETTINGS.enemies.nightEyeGlowScale;
  const w = (bb.max.x - bb.min.x) * s;
  const h = (bb.max.y - bb.min.y) * s;
  _glowGeometry = new THREE.PlaneGeometry(w, h);
  // Center on the eye band, slightly in front of the polygons so the halo
  // never z-fights with the eye overlay.
  _glowGeometry.translate(
    (bb.min.x + bb.max.x) / 2,
    (bb.min.y + bb.max.y) / 2,
    bb.max.z + 0.004
  );
  return _glowGeometry;
}

/**
 * Extract the baked eye-fan triangles from head-mesh into a standalone
 * geometry that stays in head-mesh local space (== head-bone space). Handles
 * both indexed and non-indexed geometries (character-alien.glb's head-mesh
 * is indexed). A small +Z lift avoids z-fighting with the face surface.
 * Returns null when the filter matches nothing (unexpected glb).
 */
export function extractAlienEyes(headMesh) {
  const pos = headMesh.geometry.getAttribute('position');
  if (!pos || pos.count === 0) return null;
  const skinIndex = headMesh.geometry.getAttribute('skinIndex');
  const skinWeight = headMesh.geometry.getAttribute('skinWeight');
  const index = headMesh.geometry.getIndex();
  const triCount = index ? index.count / 3 : pos.count / 3;
  const verts = [];
  const sIdx = [];
  const sWgt = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const inEye = (v) =>
    Math.abs(v.z - EYE_Z) < EYE_Z_TOL &&
    v.x >= EYE_X_MIN && v.x <= EYE_X_MAX &&
    v.y >= EYE_Y_MIN && v.y <= EYE_Y_MAX;
  for (let t = 0; t < triCount; t++) {
    const ia = index ? index.getX(t * 3) : t * 3;
    const ib = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const ic = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    a.fromBufferAttribute(pos, ia);
    b.fromBufferAttribute(pos, ib);
    c.fromBufferAttribute(pos, ic);
    if (inEye(a) && inEye(b) && inEye(c)) {
      verts.push(a.clone(), b.clone(), c.clone());
      for (const vi of [ia, ib, ic]) {
        if (skinIndex) {
          sIdx.push(
            skinIndex.getX(vi), skinIndex.getY(vi),
            skinIndex.getZ(vi), skinIndex.getW(vi)
          );
        }
        if (skinWeight) {
          sWgt.push(
            skinWeight.getX(vi), skinWeight.getY(vi),
            skinWeight.getZ(vi), skinWeight.getW(vi)
          );
        }
      }
    }
  }
  if (verts.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      verts.flatMap((v) => [v.x, v.y, v.z + EYE_LIFT]), 3)
  );
  // v1.3.3: carry the skin attributes so the overlay can be skinned to the
  // head bone and follow its idle sway with zero drift.
  if (skinIndex) geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sIdx, 4));
  if (skinWeight) geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sWgt, 4));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Attach the glowing red eye overlay to a cloned alien body. v1.3.2: the eye
 * mesh is parented directly to the cloned alien ROOT group (not the 'head'
 * bone — parenting to the bone applied the head-bone transform on top of the
 * head-mesh→bone relation matrix, duplicating the +0.52 Y offset). The matrix
 * is derived from the clone's own bind-pose world matrices (root → head-mesh
 * node), so the overlay keeps the clone's scale/position. The shared material
 * is forced to THREE.DoubleSide so the flat fans are visible from both sides.
 * Returns the eye mesh (name 'alien-eyes'), or null when the mesh is missing.
 */
export function attachAlienEyes(body, eyeGeo, eyeMat, visible = true) {
  if (!eyeGeo || !eyeMat) return null;
  let headMesh = null;
  body.traverse((o) => {
    if (!headMesh && o.name === 'head-mesh') headMesh = o;
  });
  if (!headMesh) return null;
  // v1.9.13: parent eyes + glow directly to the head bone. eyeGeo is in
  // head-mesh local space == head-bone space, so identity placement on the
  // bone tracks head sway exactly; a child of a SkinnedMesh does NOT inherit
  // skinning, which left the halo detached from the face. depthTest:true on
  // both materials keeps them occluded by the head when turned away.
  eyeMat.side = THREE.FrontSide;
  eyeMat.depthTest = true;
  let headBone = null;
  if (headMesh.isSkinnedMesh && headMesh.skeleton) {
    headBone = headMesh.skeleton.bones.find((b) => b.name === 'head' || b.name === 'Head') || null;
  }
  if (headBone) {
    // v1.9.14: eyeGeo/glow geometry is in head-MESH local space, not bone
    // space — identity placement on the bone dropped the head-mesh→bone
    // bind offset (doubling Y onto the top of the head). Apply the bind-pose
    // bone→headMesh relative matrix so eyes sit at eye level (root y≈0.72,
    // z≈+0.26 forward) and track head sway via the bone. Glow is a child of
    // eyes (same head-mesh space), not of the bone.
    body.updateMatrixWorld(true);
    const rel = new THREE.Matrix4().copy(headBone.matrixWorld).invert().multiply(headMesh.matrixWorld);
    const eyes = new THREE.Mesh(eyeGeo, eyeMat);
    eyes.name = 'alien-eyes';
    eyes.visible = visible;
    eyes.matrixAutoUpdate = false;
    eyes.matrix.copy(rel);
    headBone.add(eyes);
    const glow = new THREE.Mesh(getGlowGeometry(eyeGeo), getEyeGlowMaterial());
    glow.name = 'alien-eyes-glow';
    glow.visible = visible;
    glow.frustumCulled = false;
    eyes.add(glow);
    return eyes;
  }
  // Fallback (no head bone): previous root-parented skinned overlay.
  body.updateMatrixWorld(true);
  const rel = new THREE.Matrix4().copy(body.matrixWorld).invert().multiply(headMesh.matrixWorld);
  const eyes = headMesh.isSkinnedMesh ? new THREE.SkinnedMesh(eyeGeo, eyeMat) : new THREE.Mesh(eyeGeo, eyeMat);
  if (headMesh.isSkinnedMesh && headMesh.skeleton) eyes.bind(headMesh.skeleton, headMesh.bindMatrix);
  eyes.name = 'alien-eyes';
  eyes.visible = visible;
  eyes.matrixAutoUpdate = false;
  eyes.matrix.copy(rel);
  body.add(eyes);
  const glow = new THREE.Mesh(getGlowGeometry(eyeGeo), getEyeGlowMaterial());
  glow.name = 'alien-eyes-glow';
  glow.visible = visible;
  glow.frustumCulled = false;
  eyes.add(glow);
  return eyes;
}