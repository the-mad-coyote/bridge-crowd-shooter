import * as THREE from 'three';
import { makeGlowTexture } from './utils.js';

/** v1.9.1 daytime sun: warm glowing disc + halo on the horizon, camera-anchored
 *  like NightSky's Moon (X and Z follow the camera, frustumCulled off). */
export class DaySky {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    const glowTex = makeGlowTexture();
    this.sun = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xfff2b0, transparent: true, depthWrite: false, fog: false,
    }));
    this.sun.frustumCulled = false;
    this.sun.scale.setScalar(34);
    this.sun.position.set(-80, 26, -210); // v1.9.3: lowered 16 so disc clears top edge; v1.9.2: inside camera.far=320
    this.group.add(this.sun);
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xffc85c, transparent: true, opacity: 0.5,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    this.halo.frustumCulled = false;
    this.halo.scale.setScalar(90);
    this.halo.position.copy(this.sun.position);
    this.group.add(this.halo);
  }
  setVisible(v) { this.group.visible = v; }
  update(elapsed, camera) {
    if (!this.group.visible) return;
    // v1.9.2: anchor (x, y, z) to the camera every frame (210 ahead, inside camera.far=320).
    this.sun.position.set(camera.position.x - 80, 26, camera.position.z - 210); // v1.9.3: lowered 16
    this.halo.position.copy(this.sun.position);
    this.halo.material.opacity = 0.42 + 0.08 * Math.sin(elapsed * 1.1);
  }
  dispose() {
    this.group.removeFromParent();
    this.sun.material.map?.dispose(); this.sun.material.dispose(); this.halo.material.dispose();
  }
}
