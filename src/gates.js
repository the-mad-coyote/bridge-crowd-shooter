import * as THREE from 'three';
import { SETTINGS } from './settings.js';
import { makeTextSprite } from './utils.js';
import { playGate } from './sfxPickups.js'; // v1.6.2: pickup/gate voices split out

/**
 * Math gates: paired translucent panels (blue +N / x2, red -N) spanning the
 * left and right halves of the bridge. When the squad crosses a gate, each
 * panel's effect applies to the soldiers on its side of the centerline.
 */
export class GateManager {
  constructor(scene, layout) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.gates = [];

    const g = SETTINGS.gates;
    const b = SETTINGS.bridge;
    const panelW = b.width / 2 - 0.4;
    this._panelGeo = new THREE.BoxGeometry(panelW, g.panelHeight, g.panelThickness);
    this._panelW = panelW;
    this._buildAll(layout);
  }

  _buildAll(layout) {
    for (const placement of layout.gates) {
      this.gates.push(this._buildGate(placement, this._panelGeo, this._panelW));
    }
  }

  _buildGate(placement, panelGeo, panelW) {
    const g = SETTINGS.gates;
    const gate = { z: placement.z, left: placement.left, right: placement.right, passed: false, fade: 0, panels: [] };

    for (const side of ['left', 'right']) {
      const spec = placement[side];
      const color = spec.op === 'sub' ? g.red : g.blue;
      const mat = new THREE.MeshStandardMaterial({
        color,
        transparent: true,
        opacity: g.opacity,
        roughness: 0.3,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(panelGeo, mat);
      const x = side === 'left' ? -(panelW / 2 + 0.1) : panelW / 2 + 0.1;
      mesh.position.set(x, g.panelHeight / 2, placement.z);
      this.group.add(mesh);

      const text = spec.op === 'mult' ? `x${spec.value}` : `${spec.op === 'add' ? '+' : '-'}${spec.value}`;
      const label = makeTextSprite(text, { worldHeight: 1.1 });
      label.position.set(x, g.panelHeight + 0.65, placement.z);
      this.group.add(label);

      gate.panels.push({ mesh, mat, label });
    }
    return gate;
  }

  /** Swap in a new stage layout: rebuild every gate panel. */
  rebuild(layout) {
    for (const gate of this.gates) {
      for (const p of gate.panels) {
        this.group.remove(p.mesh);
        this.group.remove(p.label);
        p.mat.dispose();
        p.label.material.map.dispose();
        p.label.material.dispose();
      }
    }
    this.gates = [];
    this._buildAll(layout);
  }

  /** Restore every gate to its pre-run state. */
  reset() {
    for (const gate of this.gates) {
      gate.passed = false;
      gate.fade = 0;
      for (const p of gate.panels) {
        p.mesh.visible = true;
        p.label.visible = true;
        p.mat.opacity = SETTINGS.gates.opacity;
        p.label.material.opacity = 1;
      }
    }
  }

  update(dt, crowd) {
    const fogFar = SETTINGS.sky.fogFar;
    for (const gate of this.gates) {
      // v1.8.1: hide gates beyond the fog (invisible anyway) to save draw calls.
      if (gate.z < crowd.center.z - fogFar) {
        for (const p of gate.panels) { p.mesh.visible = false; p.label.visible = false; }
        continue;
      }
      // Pass-through detection: squad center crossed the gate plane
      if (!gate.passed && crowd.center.z <= gate.z) {
        gate.passed = true;
        // v1.1.5: only the panel on the squad's side of the centerline
        // applies (x < 0 counts as left, matching Crowd.countSide). Both
        // panels used to fire unconditionally, so a squad locked in one
        // lane at a +5 / −3 gate netted +2 without ever touching the blue
        // panel — red gates appeared to ADD soldiers.
        const isLeft = crowd.center.x < 0;
        this._applyPanel(isLeft ? gate.left : gate.right, isLeft, crowd);
      }

      // Fade panels out shortly after the squad passes
      if (gate.passed && gate.fade < 1) {
        gate.fade = Math.min(1, gate.fade + dt * 2.5);
        for (const p of gate.panels) {
          p.mat.opacity = SETTINGS.gates.opacity * (1 - gate.fade);
          p.label.material.opacity = 1 - gate.fade;
          if (gate.fade >= 1) {
            p.mesh.visible = false;
            p.label.visible = false;
          }
        }
      }
    }
  }

  _applyPanel(spec, isLeft, crowd) {
    playGate(spec.op !== 'sub'); // v1.6.0: chime for + panels, buzz for -
    if (spec.op === 'add') {
      crowd.addSoldiers(spec.value);
    } else if (spec.op === 'mult') {
      crowd.multiplySide(isLeft, spec.value);
    } else if (spec.op === 'sub') {
      crowd.removeSide(isLeft, spec.value);
    }
  }
}