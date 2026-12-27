import * as THREE from 'three';
import { SETTINGS } from './settings.js';
import { THEME_PRESETS } from './theme.js';
import { makePlankTexture, makeSkyTexture } from './utils.js';
import { makeWaterMaterial, makeWaterUniforms } from './waterFx.js';
import { NightSky } from './nightSky.js';
import { DaySky } from './daySky.js';

/**
 * The bridge: wooden deck segments, side railings, center divider railings on
 * lane-split sections, an animated water plane below, and a gradient sky.
 * v1.7.1: the water is a single self-contained ShaderMaterial plane (GPU
 * waves, foam, sun/moon glints — see waterFx.js) and night mode adds the
 * moon + starfield (see nightSky.js). No Reflector / render targets anywhere:
 * 120 FPS safe.
 */
export class Bridge {
  constructor(scene, cfg = SETTINGS.bridge) {
    this.scene = scene;
    this.cfg = cfg; // stage-aware bridge config (see bridgeConfigForStage)
    this.group = new THREE.Group();
    scene.add(this.group);

    this._buildSky();
    this._buildDeck();
    this._buildRailings();
    this._buildDividers();
    this._buildWater();
    this.nightSky = new NightSky(scene);
    this.daySky = new DaySky(scene); // v1.9.1: daytime sun disc
  }

  _buildSky() {
    const p = THEME_PRESETS.day;
    this.scene.background = makeSkyTexture(p.sky.top, p.sky.horizon);
    this.scene.fog = new THREE.Fog(p.fog.color, p.fog.near, p.fog.far);
  }

  /** Swap in a theme preset: regenerate the sky gradient and retune the fog.
   *  Driven by the ThemeManager (day / night / system switcher in main.js).
   *  v1.7.0: also flips the water uNight uniform, the moon/starfield and the
   *  water fog uniforms — all instantaneous. */
  applyTheme(preset) {
    if (this.scene.background && this.scene.background.isTexture) {
      this.scene.background.dispose();
    }
    this.scene.background = makeSkyTexture(preset.sky.top, preset.sky.horizon);
    if (this.scene.fog) {
      this.scene.fog.color.set(preset.fog.color);
      this.scene.fog.near = preset.fog.near;
      this.scene.fog.far = preset.fog.far;
      // The water ShaderMaterial uses three's native fog (fog: true), so the
      // scene.fog update above blends it into the horizon automatically.
    }
    this._waterUniforms.uNight.value = preset.water.night ? 1 : 0;
    this.nightSky.setVisible(Boolean(preset.water.night));
    this.daySky.setVisible(!preset.water.night); // v1.9.1: sun only in day mode
  }

  _buildDeck() {
    const b = this.cfg;
    const tex = makePlankTexture(SETTINGS.colors.deck, SETTINGS.colors.deckDark);
    tex.repeat.set(2, b.segmentLength / 4);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });

    const totalLen = b.length + b.deckOvershoot;
    const segCount = Math.ceil(totalLen / b.segmentLength);
    const geo = new THREE.BoxGeometry(b.width, b.deckThickness, b.segmentLength);
    // v1.8.0: one InstancedMesh for all deck segments (was segCount Meshes).
    const deck = new THREE.InstancedMesh(geo, mat, segCount);
    const m = new THREE.Matrix4();
    for (let i = 0; i < segCount; i++) {
      m.setPosition(0, -b.deckThickness / 2, b.startZ - b.segmentLength * (i + 0.5));
      deck.setMatrixAt(i, m);
    }
    deck.instanceMatrix.needsUpdate = true;
    deck.receiveShadow = true;
    this.group.add(deck);
  }

  _buildRailings() {
    const b = this.cfg;
    const railMat = new THREE.MeshStandardMaterial({ color: SETTINGS.colors.rail, roughness: 0.8 });
    const edgeX = b.width / 2 - 0.15;

    // Posts (instanced)
    const totalLen = b.length + b.deckOvershoot;
    const postCount = Math.floor(totalLen / b.railPostSpacing) + 1;
    const postGeo = new THREE.BoxGeometry(0.16, b.railingHeight, 0.16);
    const posts = new THREE.InstancedMesh(postGeo, railMat, postCount * 2);
    const m = new THREE.Matrix4();
    let idx = 0;
    for (let i = 0; i < postCount; i++) {
      const z = b.startZ - i * b.railPostSpacing;
      for (const x of [-edgeX, edgeX]) {
        m.setPosition(x, b.railingHeight / 2, z);
        posts.setMatrixAt(idx++, m);
      }
    }
    posts.instanceMatrix.needsUpdate = true;
    posts.castShadow = true;
    this.group.add(posts);

    // Continuous top + mid rails on both sides
    const railGeo = new THREE.BoxGeometry(0.14, 0.14, totalLen);
    for (const x of [-edgeX, edgeX]) {
      const top = new THREE.Mesh(railGeo, railMat);
      top.position.set(x, b.railingHeight, b.startZ - totalLen / 2);
      this.group.add(top);
      const mid = new THREE.Mesh(railGeo, railMat);
      mid.position.set(x, b.railingHeight * 0.55, b.startZ - totalLen / 2);
      this.group.add(mid);
    }
  }

  _buildDividers() {
    const b = this.cfg;
    const railMat = new THREE.MeshStandardMaterial({ color: SETTINGS.colors.rail, roughness: 0.8 });
    const postGeo = new THREE.BoxGeometry(0.14, b.railingHeight * 0.8, 0.14);

    for (const sec of b.dividerSections) {
      const len = sec.zStart - sec.zEnd;
      const centerZ = (sec.zStart + sec.zEnd) / 2;

      const top = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, len), railMat);
      top.position.set(0, b.railingHeight * 0.8, centerZ);
      this.group.add(top);

      const postCount = Math.floor(len / b.railPostSpacing);
      const posts = new THREE.InstancedMesh(postGeo, railMat, postCount);
      const m = new THREE.Matrix4();
      for (let i = 0; i < postCount; i++) {
        m.setPosition(0, (b.railingHeight * 0.8) / 2, sec.zStart - i * b.railPostSpacing);
        posts.setMatrixAt(i, m);
      }
      posts.instanceMatrix.needsUpdate = true;
      posts.castShadow = true;
      this.group.add(posts);
    }
  }

  /** Water: one self-contained ShaderMaterial plane (waterFx.js) — GPU waves,
   *  edge foam, sun/moon glints and native fog blending. No Reflector /
   *  render targets, no onBeforeCompile patching: 120 FPS safe. */
  _buildWater() {
    const w = SETTINGS.water;
    const geo = new THREE.PlaneGeometry(w.width, w.length, w.segments, w.segments);
    geo.rotateX(-Math.PI / 2);

    this._waterUniforms = makeWaterUniforms(SETTINGS.bridge.width / 2);
    const mat = makeWaterMaterial(this._waterUniforms);
    this.water = new THREE.Mesh(geo, mat);
    this.water.position.y = w.y; // -1.6: below the deck (top y 0), above the void
    this.group.add(this.water);
  }

  /** Advance water time + night-sky twinkle and keep the plane centered under
   *  the squad so the ocean never ends around the bridge. Call once per frame. */
  update(elapsed, followZ = 0, camera = null) {
    this.water.position.z = followZ;
    this._waterUniforms.uTime.value = elapsed;
    if (camera) { this.nightSky.update(elapsed, camera); this.daySky.update(elapsed, camera); }
  }

  /** Remove the bridge from the scene and free its GPU resources. */
  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      const mats = obj.material
        ? Array.isArray(obj.material) ? obj.material : [obj.material]
        : [];
      for (const m of mats) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
    });
    if (this.scene.background && this.scene.background.isTexture) {
      this.scene.background.dispose();
    }
  }
}