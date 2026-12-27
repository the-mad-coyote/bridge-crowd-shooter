import * as THREE from 'three';
import { SETTINGS } from './settings.js';
import { makeGlowTexture } from './utils.js';

/**
 * v1.7.0 night sky decor: a glowing crescent moon low on the horizon (offset
 * to the left of the bridge) and a lightweight THREE.Points starfield in the
 * upper sky. Both are hidden in day mode and toggled instantly by
 * Bridge.applyTheme. All untonemapped basic/additive materials — no lights,
 * no shadows, no extra render passes, so the 120 FPS budget is untouched.
 */

const STAR_COUNT = 420;
const SKY_RADIUS = 200; // v1.9.2: inside camera.far=320

export class NightSky {
  /** @param {THREE.Scene} scene scene to attach the decor group to */
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false; // day by default; applyTheme(true) reveals
    scene.add(this.group);

    this._buildMoon();
    this._buildStars();
  }

  /** Glowing crescent moon: sprite disc + additive halo, low on the horizon. */
  _buildMoon() {
    const glowTex = makeGlowTexture();

    const moonMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xf4f1de,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.moon = new THREE.Sprite(moonMat);
    this.moon.frustumCulled = false; // v1.9.1: camera-anchored sky object
    this.moon.scale.setScalar(26);
    this.moon.renderOrder = 1; // v1.9.4: draw in front of far water plane
    this.moon.position.set(-120, 23, -210); // v1.9.4: +5 so halo clears horizon; v1.9.2: inside camera.far=320
    this.group.add(this.moon);

    const haloMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xa8c4ff,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.halo = new THREE.Sprite(haloMat);
    this.halo.renderOrder = 2; // v1.9.4: halo in front of water, depthWrite:false already
    this.halo.frustumCulled = false;
    this.halo.scale.setScalar(70);
    this.halo.position.copy(this.moon.position);
    this.group.add(this.halo);
  }

  /** Upper-sky starfield: one THREE.Points draw call, size-attenuated off. */
  _buildStars() {
    const positions = new Float32Array(STAR_COUNT * 3);
    for (let i = 0; i < STAR_COUNT; i++) {
      // Upper hemisphere shell around the origin (regrouped per frame to the
      // camera in update() so the sky never ends).
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(1 - Math.random() * 0.85); // bias upward
      const r = SKY_RADIUS * (0.85 + Math.random() * 0.15);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = Math.abs(r * Math.cos(phi)) + 40; // keep above horizon
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const mat = new THREE.PointsMaterial({
      color: 0xdfe8ff,
      size: 1.6,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      fog: false,
    });
    this.stars = new THREE.Points(geo, mat);
    this.group.add(this.stars);
  }

  /** Show/hide the whole night-sky group (instant theme swap). */
  setVisible(visible) {
    this.group.visible = visible;
  }

  /** Keep the starfield centered on the camera; twinkle the halo gently.
   *  Call once per frame (cheap: one group position write + opacity lerp). */
  update(elapsed, camera) {
    if (!this.group.visible) return;
    this.stars.position.set(camera.position.x, 0, camera.position.z);
    // v1.9.2: anchor (x, y, z) to the camera every frame (210 ahead, inside
    // camera.far=320) so lateral steering/yaw never pushes the Moon past far.
    this.moon.position.set(camera.position.x - 120, 23, camera.position.z - 210); // v1.9.4: +5, halo clears horizon
    this.halo.position.copy(this.moon.position);
    this.halo.material.opacity = 0.42 + 0.1 * Math.sin(elapsed * 1.3);
  }

  /** Remove from the scene and free GPU resources. */
  dispose() {
    this.group.removeFromParent();
    this.stars.geometry.dispose();
    this.stars.material.dispose();
    this.moon.material.map?.dispose();
    this.moon.material.dispose();
    this.halo.material.dispose();
  }
}