import * as THREE from 'three';
import { SETTINGS } from './settings.js';
import { playPickup } from './sfxPickups.js'; // v1.6.2: pickup voices split out

const TOUCH_RADIUS = 0.95; // soldier-to-pad pickup distance (x/z)

function makePlusOneTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.font = '900 84px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,0.8)';
  ctx.lineWidth = 12;
  ctx.strokeText('+1', 64, 68);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('+1', 64, 68);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Conveyor track of blue "+1" pads along the right edge of the bridge.
 * Each pad is a thin upright plate standing on the deck, front face turned
 * toward the incoming squad; two InstancedMeshes (plate base + front-face
 * label) cover the whole level. Touching a pad hides it instantly
 * (particle burst + one soldier added).
 */
export class PadTrack {
  constructor(scene, effects, crowd, bossZ = SETTINGS.boss.baseZ) {
    this.effects = effects;
    this.crowd = crowd;
    this.group = new THREE.Group();
    scene.add(this.group);

    this._build(bossZ);
    this.cursor = 0; // first pad that can still be touched
    this._dummy = new THREE.Object3D();
    this.reset();
  }

  /** Generate the pad list and instanced meshes for a boss position. */
  _build(bossZ) {
    const cfg = SETTINGS.pads;
    const endZ = bossZ + cfg.endZOffset;
    this.pads = [];
    for (let z = cfg.startZ; z >= endZ; z -= cfg.spacing) {
      this.pads.push({
        x: cfg.x,
        z,
        state: 0,
        collected: false,
        index: this.pads.length,
      });
    }
    const count = this.pads.length;

    // Thin upright plate: size × size face perpendicular to Z, 0.12 thick —
    // stands on the deck like a glowing blue signboard facing the squad.
    const baseGeo = new THREE.BoxGeometry(cfg.size, cfg.size, 0.12);
    const baseMat = new THREE.MeshStandardMaterial({
      color: cfg.color,
      emissive: cfg.color,
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });
    this.baseMesh = new THREE.InstancedMesh(baseGeo, baseMat, count);

    // Label plane faces +Z by default — upright on the plate's front face
    const labelGeo = new THREE.PlaneGeometry(cfg.size * 0.85, cfg.size * 0.85);
    const labelMat = new THREE.MeshBasicMaterial({
      map: makePlusOneTexture(),
      transparent: true,
      depthWrite: false,
    });
    this.labelMesh = new THREE.InstancedMesh(labelGeo, labelMat, count);

    // Instances span the whole bridge, so skip frustum culling
    this.baseMesh.frustumCulled = false;
    this.labelMesh.frustumCulled = false;
    this.group.add(this.baseMesh, this.labelMesh);
  }

  /** Rebuild the pad track for a new stage (the bridge length changes). */
  rebuild(bossZ) {
    this.group.remove(this.baseMesh, this.labelMesh);
    this.baseMesh.geometry.dispose();
    this.baseMesh.material.dispose();
    this.labelMesh.geometry.dispose();
    this.labelMesh.material.map.dispose();
    this.labelMesh.material.dispose();

    this.cursor = 0;
    this._build(bossZ);
    this.reset();
  }

  /** Write the instance matrices for one pad (scale 0 = hidden). */
  _writeMatrix(pad, scale, lift) {
    const d = this._dummy;
    // Upright plate: center at y = size/2 so its bottom edge sits cleanly on
    // the deck (deck top is y = 0) without clipping into it.
    const plateY = SETTINGS.pads.size / 2 + lift;
    d.position.set(pad.x, plateY, pad.z);
    d.scale.setScalar(scale);
    d.updateMatrix();
    this.baseMesh.setMatrixAt(pad.index, d.matrix);
    // "+1" label floats just in front of the plate's +Z face — the face
    // turned toward the incoming squad
    d.position.y = plateY;
    d.position.z = pad.z + 0.07;
    d.updateMatrix();
    this.labelMesh.setMatrixAt(pad.index, d.matrix);
  }

  /** Restore every pad for a fresh run. */
  reset() {
    this.cursor = 0;
    for (const pad of this.pads) {
      pad.state = 0;
      pad.collected = false;
      this._writeMatrix(pad, 1, 0);
    }
    this.baseMesh.instanceMatrix.needsUpdate = true;
    this.labelMesh.instanceMatrix.needsUpdate = true;
  }

  update(dt, crowdCenter) {
    const cz = crowdCenter.z;

    // Pads behind the whole formation can never be touched again
    while (this.cursor < this.pads.length && this.pads[this.cursor].z > cz + 6) {
      this.cursor++;
    }

    // Check the window of pads around the squad (forward reach covers the
    // whole formation depth) against the squad hitbox and every soldier
    for (let i = this.cursor; i < this.pads.length && this.pads[i].z >= cz - 6; i++) {
      const pad = this.pads[i];
      if (pad.collected) continue;
      if (this._touching(pad, crowdCenter)) this._collect(pad);
    }
  }

  _touching(pad, crowdCenter) {
    // Squad collection hitbox: any pad near the squad center is collected
    // immediately, even when the tight formation never reaches the pad row.
    const r = SETTINGS.pads.squadRadius;
    const dx = crowdCenter.x - pad.x;
    const dz = crowdCenter.z - pad.z;
    if (dx * dx + dz * dz < r * r) return true;

    // Otherwise fall back to per-soldier contact
    for (const s of this.crowd.soldiers) {
      if (
        Math.abs(s.position.x - pad.x) < TOUCH_RADIUS &&
        Math.abs(s.position.z - pad.z) < TOUCH_RADIUS
      ) {
        return true;
      }
    }
    return false;
  }

  _collect(pad) {
    // Guard against double collection
    if (pad.collected) return;
    pad.collected = true;
    pad.state = 1;
    // Hide the pad instantly (scale 0 on both instanced meshes — the
    // InstancedMesh equivalent of mesh.visible = false)
    this._writeMatrix(pad, 0, 0);
    this.baseMesh.instanceMatrix.needsUpdate = true;
    this.labelMesh.instanceMatrix.needsUpdate = true;
    this.crowd.addSoldiers(1);
    playPickup(); // v1.6.0: rising two-note blip
    // Blue upward particle burst on top of the pad position
    this.effects.pickupBurst(new THREE.Vector3(pad.x, 0.35, pad.z), SETTINGS.pads.color, 12);
  }
}