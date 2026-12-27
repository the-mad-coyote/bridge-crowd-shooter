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
    this.sun.renderOrder = 1; // v1.9.4: draw in front of far water plane
    this.sun.scale.setScalar(34);
    this.sun.position.set(-80, 31, -210); // v1.9.4: +5 so halo clears horizon; v1.9.2: inside camera.far=320
    this.group.add(this.sun);
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xffc85c, transparent: true, opacity: 0.5,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    this.halo.frustumCulled = false;
    this.halo.renderOrder = 2; // v1.9.4: halo in front of water, depthWrite:false already
    this.halo.scale.setScalar(90);
    this.halo.position.copy(this.sun.position);
    this.group.add(this.halo);
  }
  setVisible(v) { this.group.visible = v; }
  update(elapsed, camera) {
    if (!this.group.visible) return;
    // v1.9.2: anchor (x, y, z) to the camera every frame (210 ahead, inside camera.far=320).
    this.sun.position.set(camera.position.x - 80, 31, camera.position.z - 210); // v1.9.4: +5, halo clears horizon
    this.halo.position.copy(this.sun.position);
    this.halo.material.opacity = 0.42 + 0.08 * Math.sin(elapsed * 1.1);
  }
  dispose() {
    this.group.removeFromParent();
    this.sun.material.map?.dispose(); this.sun.material.dispose(); this.halo.material.dispose();
  }
}
