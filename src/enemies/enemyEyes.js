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

const EYE_Z = 0.1596;
const EYE_Z_TOL = 0.002;
const EYE_X_MIN = -0.11;
const EYE_X_MAX = 0.11;
const EYE_Y_MIN = 0.45;
const EYE_Y_MAX = 0.545;
const EYE_LIFT = 0.0002; // v1.3.4: flush against the face plane — polygonOffset (see enemyModels.js eyeMat) prevents z-fighting without parallax shift at angled views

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
  body.updateMatrixWorld(true);
  const rel = new THREE.Matrix4()
    .copy(body.matrixWorld)
    .invert()
    .multiply(headMesh.matrixWorld);
  eyeMat.side = THREE.DoubleSide;
  // v1.3.3: bind the overlay as a SkinnedMesh to the head mesh's skeleton so
  // the glowing red eyes follow the head bone's idle sway with zero drift.
  const eyes = headMesh.isSkinnedMesh
    ? new THREE.SkinnedMesh(eyeGeo, eyeMat)
    : new THREE.Mesh(eyeGeo, eyeMat);
  if (headMesh.isSkinnedMesh && headMesh.skeleton) {
    eyes.bind(headMesh.skeleton, headMesh.bindMatrix);
  }
  eyes.name = 'alien-eyes';
  eyes.visible = visible;
  eyes.matrixAutoUpdate = false;
  eyes.matrix.copy(rel);
  body.add(eyes);
  return eyes;
}