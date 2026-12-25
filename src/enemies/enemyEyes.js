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
const EYE_LIFT = 0.004; // nudge off the face surface — no z-fighting/occlusion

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
  const index = headMesh.geometry.getIndex();
  const triCount = index ? index.count / 3 : pos.count / 3;
  const verts = [];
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
    if (inEye(a) && inEye(b) && inEye(c)) verts.push(a.clone(), b.clone(), c.clone());
  }
  if (verts.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      verts.flatMap((v) => [v.x, v.y, v.z + EYE_LIFT]), 3)
  );
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Attach the glowing red eye overlay to a cloned alien body. The eye mesh
 * is parented to the clone's own 'head' bone with a matrix derived from the
 * clone's own bind-pose world matrices (head-mesh node → head bone), so it
 * rides the head animation and the clone's scale for free. Returns the eye
 * mesh (name 'alien-eyes'), or null when the bone/mesh is missing.
 */
export function attachAlienEyes(body, eyeGeo, eyeMat, visible = true) {
  if (!eyeGeo || !eyeMat) return null;
  let headBone = null;
  let headMesh = null;
  body.traverse((o) => {
    if (!headBone && o.name === 'head') headBone = o;
    if (!headMesh && o.name === 'head-mesh') headMesh = o;
  });
  if (!headBone || !headMesh) return null;
  body.updateMatrixWorld(true);
  const rel = new THREE.Matrix4()
    .copy(headBone.matrixWorld)
    .invert()
    .multiply(headMesh.matrixWorld);
  const eyes = new THREE.Mesh(eyeGeo, eyeMat);
  eyes.name = 'alien-eyes';
  eyes.visible = visible;
  eyes.matrixAutoUpdate = false;
  eyes.matrix.copy(rel);
  headBone.add(eyes);
  return eyes;
}