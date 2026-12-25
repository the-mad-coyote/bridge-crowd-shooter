import * as THREE from 'three';
import { SETTINGS } from './settings.js';
import { THEME_PRESETS } from './theme.js';
import { makePlankTexture, makeSkyTexture } from './utils.js';

/**
 * The bridge: wooden deck segments, side railings, center divider railings on
 * lane-split sections, an animated water plane below, and a gradient sky.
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
  }

  _buildSky() {
    const p = THEME_PRESETS.day;
    this.scene.background = makeSkyTexture(p.sky.top, p.sky.horizon);
    this.scene.fog = new THREE.Fog(p.fog.color, p.fog.near, p.fog.far);
  }

  /** Swap in a theme preset: regenerate the sky gradient and retune the fog.
   *  Driven by the ThemeManager (day / night / system switcher in main.js). */
  applyTheme(preset) {
    if (this.scene.background && this.scene.background.isTexture) {
      this.scene.background.dispose();
    }
    this.scene.background = makeSkyTexture(preset.sky.top, preset.sky.horizon);
    if (this.scene.fog) {
      this.scene.fog.color.set(preset.fog.color);
      this.scene.fog.near = preset.fog.near;
      this.scene.fog.far = preset.fog.far;
    }
  }

  _buildDeck() {
    const b = this.cfg;
    const tex = makePlankTexture(SETTINGS.colors.deck, SETTINGS.colors.deckDark);
    tex.repeat.set(2, b.segmentLength / 4);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });

    const totalLen = b.length + b.deckOvershoot;
    const segCount = Math.ceil(totalLen / b.segmentLength);
    const geo = new THREE.BoxGeometry(b.width, b.deckThickness, b.segmentLength);
    for (let i = 0; i < segCount; i++) {
      const seg = new THREE.Mesh(geo, mat);
      seg.position.set(0, -b.deckThickness / 2, b.startZ - b.segmentLength * (i + 0.5));
      seg.receiveShadow = true;
      this.group.add(seg);
    }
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

  _buildWater() {
    const w = SETTINGS.water;
    const geo = new THREE.PlaneGeometry(w.size, w.size, w.segments, w.segments);
    geo.rotateX(-Math.PI / 2);
    // Snapshot of flat vertex positions for the wave animation
    this._waterBase = geo.attributes.position.array.slice();

    const mat = new THREE.MeshStandardMaterial({
      color: SETTINGS.colors.water,
      roughness: 0.3,
      metalness: 0.15,
      transparent: true,
      opacity: 0.92,
    });
    this.water = new THREE.Mesh(geo, mat);
    this.water.position.y = w.y;
    this.group.add(this.water);
  }

  /** Animate water waves and keep the plane centered under the squad so the
   *  ocean never ends around the bridge. Call once per frame. */
  update(elapsed, followZ = 0) {
    this.water.position.z = followZ;
    const w = SETTINGS.water;
    const pos = this.water.geometry.attributes.position;
    const base = this._waterBase;
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3];
      const z = base[i * 3 + 2];
      pos.array[i * 3 + 1] =
        Math.sin(x * 0.15 + elapsed * w.speed) * w.amplitude +
        Math.cos(z * 0.12 + elapsed * w.speed * 0.8) * w.amplitude;
    }
    pos.needsUpdate = true;
    this.water.geometry.computeVertexNormals();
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