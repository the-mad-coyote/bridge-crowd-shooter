// Stage boss: build (stage-scaled visual variants), per-frame contact/drain
// update, defeat sequence, and GPU resource disposal.
import * as THREE from 'three';
import { SETTINGS } from '../settings.js';
import { makeHpLabel } from './barrels.js';
import { ENEMY_BODY_GEO, ENEMY_HEAD_GEO, ENEMY_SPIKE_GEO } from './enemyModels.js';
import { makeEyeGlowMaterial } from './enemyEyes.js';

export const bossMethods = {
  /**
   * Build the stage boss. Visual variant and stats scale with the stage:
   * 1 = red brute, 2 = armored twin-turret giant (wider engage range, 2-unit
   * melee), 3+ = mega boss (bigger, crown + horns, faster unit drain).
   */
  _buildBoss() {
    const cfg = SETTINGS.boss;
    const stage = this.layout.stage;
    const g = new THREE.Group();

    // Stage scaling for HP and combat stats
    const hp = Math.round(cfg.hp * (1 + (stage - 1) * SETTINGS.stage.bossHpPerStage));
    let scale = cfg.scale;
    let engageRadius = cfg.engageRadius;
    let contactInterval = cfg.contactInterval;
    let contactDamage = cfg.contactDamage;
    let dps = cfg.dps;

    // Visual variant per stage
    const variant = stage === 1 ? 'brute' : stage === 2 ? 'twinTurret' : 'mega';
    let mat;
    if (variant === 'twinTurret') {
      mat = new THREE.MeshStandardMaterial({ color: 0x7a1f2b, roughness: 0.35, metalness: 0.75 });
      engageRadius *= SETTINGS.stage.twinTurretEngageFactor;
      contactDamage = SETTINGS.stage.twinTurretContactDamage;
    } else if (variant === 'mega') {
      mat = new THREE.MeshStandardMaterial({ color: 0x8f1d1d, roughness: 0.5, metalness: 0.4 });
      scale *= SETTINGS.stage.megaScaleFactor;
      contactInterval *= SETTINGS.stage.megaContactIntervalFactor;
      dps *= SETTINGS.stage.megaDpsFactor;
    } else {
      mat = new THREE.MeshStandardMaterial({ color: 0xc22b2b, roughness: 0.55 });
    }

    const body = new THREE.Mesh(ENEMY_BODY_GEO, mat);
    body.position.y = 0.55;
    g.add(body);
    const head = new THREE.Mesh(ENEMY_HEAD_GEO, mat);
    head.position.y = 1.18;
    g.add(head);

    if (variant === 'brute') {
      for (const x of [-0.34, 0.34]) {
        const spike = new THREE.Mesh(ENEMY_SPIKE_GEO, mat);
        spike.position.set(x, 0.95, 0);
        g.add(spike);
      }
    } else if (variant === 'twinTurret') {
      // Dark armor plates on the chest and shoulders
      const plateMat = new THREE.MeshStandardMaterial({ color: 0x3a3a44, roughness: 0.3, metalness: 0.85 });
      const chest = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.4, 0.3), plateMat);
      chest.position.set(0, 0.6, -0.18);
      g.add(chest);
      // Twin turrets: two cannons mounted on the shoulders, aimed forward
      const turretGeo = new THREE.CylinderGeometry(0.09, 0.11, 0.7, 10);
      turretGeo.rotateX(Math.PI / 2);
      for (const x of [-0.4, 0.4]) {
        const pad = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.28), plateMat);
        pad.position.set(x, 1.0, 0);
        g.add(pad);
        const turret = new THREE.Mesh(turretGeo, plateMat);
        turret.position.set(x, 1.05, -0.3);
        g.add(turret);
      }
    } else {
      // Mega boss: horns plus a golden crown
      const hornMat = new THREE.MeshStandardMaterial({ color: 0x2b2b33, roughness: 0.4, metalness: 0.6 });
      for (const x of [-0.3, 0.3]) {
        const horn = new THREE.Mesh(ENEMY_SPIKE_GEO, hornMat);
        horn.position.set(x, 1.35, 0);
        horn.rotation.z = x > 0 ? -0.5 : 0.5;
        g.add(horn);
      }
      const crownMat = new THREE.MeshStandardMaterial({
        color: 0xffc93c,
        roughness: 0.25,
        metalness: 0.9,
        emissive: 0x7a5a00,
        emissiveIntensity: 0.35,
      });
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.045, 8, 18), crownMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 1.36;
      g.add(band);
      const crownSpikeGeo = new THREE.ConeGeometry(0.05, 0.16, 6);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const spike = new THREE.Mesh(crownSpikeGeo, crownMat);
        spike.position.set(Math.cos(a) * 0.2, 1.45, Math.sin(a) * 0.2);
        g.add(spike);
      }
    }

    // v1.3.0: glowing red eyes on the head sphere (night mode only). The
    // boss has no skeleton, so the eyes are manually placed primitives in a
    // group named 'alien-eyes' (found by EnemyManager.setNight). Materials
    // are per-build so _disposeBoss can free them like the rest.
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff1e1e, toneMapped: false }); // v1.4.2: plain vivid red (bloom pass removed)
    const eyeGeo = new THREE.SphereGeometry(0.045, 8, 6);
    // v1.4.2: additive halo glow planes in front of each eye. Per-build
    // material so _disposeBoss frees it; the shared glow texture stays alive.
    const glowMat = makeEyeGlowMaterial();
    const glowGeo = new THREE.PlaneGeometry(0.09 * SETTINGS.enemies.nightEyeGlowScale, 0.09 * SETTINGS.enemies.nightEyeGlowScale);
    const eyes = new THREE.Group();
    eyes.name = 'alien-eyes';
    eyes.visible = this._eyesNight;
    for (const x of [-0.08, 0.08]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(x, 1.22, 0.185); // front of the head sphere (r = 0.2 @ y 1.18)
      eyes.add(eye);
      const glow = new THREE.Mesh(glowGeo, glowMat);
      glow.name = 'alien-eyes-glow';
      glow.position.set(x, 1.22, 0.2); // just in front of the eye sphere
      eyes.add(glow);
    }
    g.add(eyes);

    g.scale.setScalar(scale);
    g.position.set(0, 0, this.layout.bossZ);
    g.traverse((o) => {
      // The additive halo must not cast shadows (transparent, depthWrite off).
      if (o.isMesh && o.name !== 'alien-eyes-glow') o.castShadow = true; // boss materials are per-build, safe
    });
    this.group.add(g);

    const hpLabel = makeHpLabel(1.5);
    hpLabel.set(String(hp));
    hpLabel.sprite.position.set(0, 1.4 * scale + 1.0, this.layout.bossZ);
    this.group.add(hpLabel.sprite);

    this.boss = {
      mesh: g,
      mat,
      variant,
      hp: hpLabel,
      hpLeft: hp,
      hpMax: hp,
      alive: true,
      dmgTimer: contactInterval, // countdown to the next melee hit
      engageRadius,
      contactInterval,
      contactDamage,
      dps,
      hitRadius: 1.6 * (scale / cfg.scale), // generous hit radius around the giant body
      hitMaxY: 6 * (scale / cfg.scale),
    };
  },
  _updateBoss(dt, crowdCenter) {
    const boss = this.boss;
    if (!boss.alive) return;

    const dx = crowdCenter.x - boss.mesh.position.x;
    const dz = crowdCenter.z - boss.mesh.position.z;
    if (Math.hypot(dx, dz) > boss.engageRadius) return;

    // Melee: pop soldiers every contactInterval while engaged
    boss.dmgTimer -= dt;
    if (boss.dmgTimer <= 0) {
      boss.dmgTimer += boss.contactInterval;
      for (let i = 0; i < boss.contactDamage; i++) this.crowd.loseSoldier();
    }

    // Sustained melee damage while the squad is on top of the boss
    boss.hpLeft -= boss.dps * dt;
    this._bossFlashTimer -= dt;
    if (this._bossFlashTimer <= 0) {
      this._bossFlashTimer = 0.12;
      this.effects.hitFlash(
        new THREE.Vector3(
          boss.mesh.position.x + (Math.random() - 0.5) * 2,
          1.5 + Math.random() * 2.5,
          boss.mesh.position.z + (Math.random() - 0.5) * 2
        )
      );
    }

    if (boss.hpLeft <= 0) {
      this._defeatBoss();
    } else {
      boss.hp.set(String(Math.ceil(boss.hpLeft)));
    }
  },

  _defeatBoss() {
    const boss = this.boss;
    boss.alive = false;
    this.effects.burst(boss.mesh.position, 0xff5533, 18, 1.3);
    this.effects.burst(boss.mesh.position, 0xffcc44, 12, 1.0);
    this._disposeBoss();
    if (this.onVictory) this.onVictory();
  },

  /** Remove the boss mesh + HP label and free its per-build GPU resources. */
  _disposeBoss() {
    const boss = this.boss;
    this.group.remove(boss.mesh);
    this.group.remove(boss.hp.sprite);
    boss.hp.sprite.material.map.dispose();
    boss.hp.sprite.material.dispose();
    // All boss materials are per-build; geometries may be shared module-level
    // resources (body/head/spike), so only dispose the unique ones.
    const mats = new Set();
    boss.mesh.traverse((obj) => {
      if (obj.geometry && obj.geometry !== ENEMY_BODY_GEO && obj.geometry !== ENEMY_HEAD_GEO && obj.geometry !== ENEMY_SPIKE_GEO) {
        obj.geometry.dispose();
      }
      if (!obj.material) return;
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of list) mats.add(m);
    });
    for (const m of mats) m.dispose();
  },
};
