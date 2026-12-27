import * as THREE from 'three';
import { SETTINGS } from '../settings.js';
import { makeBarrelTexture, makeTextSprite } from '../utils.js';
import { playBarrelHit, playExplosion } from '../sfx.js';
import { playPickup } from '../sfxPickups.js'; // v1.6.2: pickup voices split out

// --- Shared barrel / pickup resources -----------------------------------------
const BARREL_TEX = makeBarrelTexture();
const BARREL_MAT = new THREE.MeshStandardMaterial({ map: BARREL_TEX, roughness: 0.85 });
const PICKUP_GEO = new THREE.OctahedronGeometry(0.42);
const PICKUP_COLORS = { fireRate: 0xffd23f, spread: 0x7bed5a };
const PICKUP_LABELS = { fireRate: 'RATE UP', spread: 'SPREAD' };

/**
 * Floating HP counter backed by a CanvasTexture. The canvas is only redrawn
 * when the value actually changes (never per frame).
 */
export function makeHpLabel(worldHeight = 0.85) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(worldHeight * 2, worldHeight, 1);

  let current = null;
  function set(text) {
    if (text === current) return;
    current = text;
    ctx.clearRect(0, 0, 128, 64);
    ctx.font = '800 44px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 8;
    ctx.strokeText(text, 64, 34);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, 64, 34);
    tex.needsUpdate = true;
  }
  return { sprite, set };
}

/**
 * Destructible barrels with floating HP counters. Destroying a barrel drops a
 * spinning weapon-upgrade pickup (fire rate or spread shot) that the squad
 * collects by moving close to it.
 */
export class BarrelManager {
  constructor(scene, effects, crowd, layout) {
    this.effects = effects;
    this.layout = layout;
    this.crowd = crowd;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.barrels = [];
    this.pickups = [];
    this.onBarrelDestroyed = null; // set by main.js (scoring)
    this.onContactExplosion = null; // v1.9.1: set by main.js (camera shake)
    this.onExplosion = null; // v1.9.4: set by main.js (AoE blast + shake), (x, z) => void

    const cfg = SETTINGS.barrels;
    this.barrelGeo = new THREE.CylinderGeometry(cfg.radius, cfg.radius * 1.08, cfg.height, 14);
    for (const p of layout.barrels) this._spawnBarrel(p.x, p.z);
  }

  /** Barrel HP scales with the current stage. */
  _barrelHp() {
    const cfg = SETTINGS.barrels;
    return Math.round(cfg.hp * (1 + (this.layout.stage - 1) * SETTINGS.stage.barrelHpPerStage));
  }

  _spawnBarrel(x, z) {
    const cfg = SETTINGS.barrels;
    const mesh = new THREE.Mesh(this.barrelGeo, BARREL_MAT);
    mesh.castShadow = true;
    mesh.position.set(x, cfg.height / 2, z);
    mesh.rotation.y = Math.random() * Math.PI;
    this.group.add(mesh);

    const hp = this._barrelHp();
    const hpLabel = makeHpLabel();
    hpLabel.set(String(hp));
    hpLabel.sprite.position.set(x, cfg.height + 0.75, z);
    this.group.add(hpLabel.sprite);

    this.barrels.push({ mesh, hp: hpLabel, hpLeft: hp, alive: true });
  }

  /** Bullet hit test. Returns true (and consumes the bullet) on a hit. */
  hitTest(pos) {
    const cfg = SETTINGS.barrels;
    const r = cfg.radius + 0.25;
    for (const b of this.barrels) {
      if (!b.alive) continue;
      const dx = pos.x - b.mesh.position.x;
      const dz = pos.z - b.mesh.position.z;
      if (dx * dx + dz * dz > r * r) continue;
      if (pos.y < 0 || pos.y > cfg.height + 0.3) continue;
      this._damage(b, cfg.bulletDamage);
      return true;
    }
    return false;
  }

  _damage(b, amount) {
    b.hpLeft -= amount;
    this.effects.burst(b.mesh.position, 0xffcc66, 3, 0.4);
    if (b.hpLeft <= 0) {
      this._destroy(b);
    } else {
      playBarrelHit(); // v1.6.0: dull knock on a surviving barrel
      b.hp.set(String(b.hpLeft)); // texture redraws only here
    }
  }

  _destroy(b) {
    b.alive = false;
    playExplosion(Math.abs(b.mesh.position.z - this.crowd.center.z)); // v1.6.2: distance-attenuated blast
    if (this.onBarrelDestroyed) this.onBarrelDestroyed();
    if (this.onExplosion) this.onExplosion(b.mesh.position.x, b.mesh.position.z); // v1.9.4: 5x blast
    // v1.9.7: squad friendly-fire is point-blank only (squadDangerRadius,
    // dist <= 2.2) — the large blastRadius applies to enemies only.
    if (this.crowd?.blastKill) {
      const r = SETTINGS.barrels.squadDangerRadius;
      const n = this.crowd.soldiers.filter((s) => (s.position.x - b.mesh.position.x) ** 2 + (s.position.z - b.mesh.position.z) ** 2 <= r * r).length;
      if (n) this.crowd.blastKill(n, b.mesh.position.x, b.mesh.position.z);
    }
    this.effects.burst(b.mesh.position, 0xff8844, SETTINGS.barrels.blastParticleCount, SETTINGS.barrels.blastParticleSpeed); // v1.9.4: scaled fireball
    this.group.remove(b.mesh);
    this.group.remove(b.hp.sprite);
    b.hp.sprite.material.map.dispose();
    b.hp.sprite.material.dispose();
    this._spawnPickup(b.mesh.position.x, b.mesh.position.z);
  }

  /** v1.9.1: squad contact — detonate immediately, no pickup/score, -2 soldiers. */
  _detonateOnContact(b) {
    b.alive = false;
    playExplosion(0);
    if (this.onContactExplosion) this.onContactExplosion();
    if (this.onExplosion) this.onExplosion(b.mesh.position.x, b.mesh.position.z); // v1.9.4: 5x blast
    this.effects.burst(b.mesh.position, 0xff8844, SETTINGS.barrels.blastParticleCount, SETTINGS.barrels.blastParticleSpeed); // v1.9.4: scaled fireball
    this.group.remove(b.mesh);
    this.group.remove(b.hp.sprite);
    b.hp.sprite.material.map.dispose();
    b.hp.sprite.material.dispose();
    // v1.9.7: contact is point-blank by definition, but still only kill
    // soldiers actually within squadDangerRadius of the barrel center.
    if (this.crowd?.blastKill) {
      const r = SETTINGS.barrels.squadDangerRadius;
      const n = this.crowd.soldiers.filter((s) => (s.position.x - b.mesh.position.x) ** 2 + (s.position.z - b.mesh.position.z) ** 2 <= r * r).length;
      if (n) this.crowd.blastKill(Math.min(2, n), b.mesh.position.x, b.mesh.position.z);
    } else if (this.crowd) this.crowd.remove(2);
  }

  _spawnPickup(x, z) {
    const type = Math.random() < 0.5 ? 'fireRate' : 'spread';
    const mat = new THREE.MeshStandardMaterial({
      color: PICKUP_COLORS[type],
      emissive: PICKUP_COLORS[type],
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });
    const mesh = new THREE.Mesh(PICKUP_GEO, mat);
    mesh.castShadow = true;
    mesh.position.set(x, 1.0, z);
    this.group.add(mesh);

    const label = makeTextSprite(PICKUP_LABELS[type], {
      worldHeight: 0.45,
      color: type === 'fireRate' ? '#ffd23f' : '#a9ff8e',
    });
    label.position.set(x, 1.9, z);
    this.group.add(label);

    this.pickups.push({ mesh, mat, label, type, taken: false, t: Math.random() * 6 });
  }

  /** Remove all barrels/pickups and respawn the full set for a fresh run. */
  reset() {
    this._clearAll();
    this._spawnAll();
  }

  /** Swap in a new stage layout and respawn everything with scaled HP. */
  rebuild(layout) {
    this.layout = layout;
    this._clearAll();
    this._spawnAll();
  }

  _clearAll() {
    for (const b of this.barrels) {
      this.group.remove(b.mesh);
      this.group.remove(b.hp.sprite);
      b.hp.sprite.material.map.dispose();
      b.hp.sprite.material.dispose();
    }
    for (const p of this.pickups) {
      this.group.remove(p.mesh);
      this.group.remove(p.label);
      p.mat.dispose();
      p.label.material.map.dispose();
      p.label.material.dispose();
    }
    this.barrels = [];
    this.pickups = [];
  }

  _spawnAll() {
    for (const p of this.layout.barrels) this._spawnBarrel(p.x, p.z);
  }

  update(dt, crowdCenter) {
    const u = SETTINGS.upgrades;
    // v1.8.1: fog-distance culling — hide barrels/pickups beyond fogFar ahead.
    const fogFar = SETTINGS.sky.fogFar;
    for (const b of this.barrels) {
      if (!b.alive) continue;
      // v1.9.1: intact barrel reaching the squad detonates on contact.
      const cdx = crowdCenter.x - b.mesh.position.x;
      const cdz = crowdCenter.z - b.mesh.position.z;
      const contactR = SETTINGS.barrels.radius + 1.2;
      if (cdx * cdx + cdz * cdz < contactR * contactR) { this._detonateOnContact(b); continue; }
      const vis = b.mesh.position.z >= crowdCenter.z - fogFar;
      b.mesh.visible = vis;
      b.hp.sprite.visible = vis;
    }
    for (const p of this.pickups) {
      if (!p.taken) p.mesh.visible = p.label.visible = p.mesh.position.z >= crowdCenter.z - fogFar;
    }
    for (const p of this.pickups) {
      if (p.taken) continue;
      p.t += dt;
      p.mesh.rotation.y += u.spinSpeed * dt;
      p.mesh.position.y = 1.0 + Math.sin(p.t * 2.2) * 0.15;
      p.label.position.y = p.mesh.position.y + 0.9;

      const dx = crowdCenter.x - p.mesh.position.x;
      const dz = crowdCenter.z - p.mesh.position.z;
      if (dx * dx + dz * dz < u.pickupRadius * u.pickupRadius) {
        p.taken = true;
        this.crowd.applyUpgrade(p.type);
        playPickup(); // v1.6.0: weapon-upgrade pickup blip
        this.effects.burst(p.mesh.position, PICKUP_COLORS[p.type], 8, 0.6);
        this.group.remove(p.mesh);
        this.group.remove(p.label);
        p.mat.dispose();
        p.label.material.map.dispose();
        p.label.material.dispose();
      }
    }
  }
}
