// Simulation methods: debug elite spawning, spawn-placement helpers, bullet
// hit tests, and the per-frame horde/boss `update` loop.
import { SETTINGS } from '../settings.js';
import { DEBUG_CAPACITY, _enemyPos } from './enemyModels.js';
import { playShieldHit, playSwordSlash, playEnemyDie } from '../sfx.js';
import { inDividerSection } from '../utils.js';

export const combatMethods = {
  /**
   * v1.8.1: binary-search the Z-sorted enemy array (spawned non-increasing
   * in z along -Z; splices preserve order). Returns [lo, hi) covering
   * z in [squadZ - ahead, squadZ + behind]. Debug elites are appended out
   * of order, so callers handle `this._debugElites` separately.
   */
  getActiveEnemyRange(squadZ, ahead, behind) {
    const arr = this.enemies;
    const zMax = squadZ + behind;
    const zMin = squadZ - ahead;
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].z > zMax) lo = mid + 1; else hi = mid;
    }
    const start = lo;
    lo = start; hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].z >= zMin) lo = mid + 1; else hi = mid;
    }
    return [start, lo];
  },

  /**
   * Developer-debug spawn (debug mode `0` key): embed a single Super Soldier
   * at (x, z) so the elite pipeline (3x body, riot shield, floating HP bar,
   * wide hit radius, 3-soldier clash) can be tested instantly. Draws from
   * the DEBUG_CAPACITY instance slots reserved beyond the carpet; when the
   * reserve is exhausted the oldest debug elite is recycled. Returns the
   * elite enemy record.
   */
  spawnDebugElite(x, z) {
    const cfg = SETTINGS.enemies;
    const eliteCfg = cfg.elite;
    const hp = cfg.hp + (this.layout.stage - 1) * SETTINGS.stage.enemyHpPerStage;
    const eliteHp = Math.round(hp * eliteCfg.hpFactor);

    let index;
    if (this._debugElites.length < DEBUG_CAPACITY) {
      index = this._debugSlotBase + this._debugElites.length;
    } else {
      const oldest = this._debugElites.shift();
      if (oldest.alive) this._removeEnemy(oldest);
      index = oldest.index; // reuse the freed reserved slot
    }

    const e = {
      x,
      z,
      rotY: 0, // faces +Z, toward the incoming squad
      hpLeft: eliteHp,
      hpMax: eliteHp,
      alive: true,
      index,
      elite: true,
      _debug: true, // v1.5.0: keeps fog culling off the reserved slot
    };
    this.enemies.push(e);
    this._debugElites.push(e);
    this._writeEnemyMatrix(e);
    return e;
  },

  /**
   * v1.2.0 elite sword-swing state machine. Phases: idle → windup → slash →
   * recover. When the squad closes within `elite.meleeRange`, the elite raises
   * its 3x sword (windup), swings it down/forward (slash — the strike lands at
   * the end of the phase), recovers, then immediately winds up strike 2.
   * Strike 1 removes `strikeFractions[0]` (50%) of the squad; strike 2 removes
   * `strikeFractions[1]` (100% of what remains) → game over.
   */
  _updateEliteSwing(e, d, dt) {
    const ec = SETTINGS.enemies.elite;
    if (!e._swing) e._swing = { phase: 'idle', timer: 0, strike: 0 };
    const swing = e._swing;
    swing.timer += dt;

    if (swing.phase === 'idle') {
      if (d < ec.meleeRange && swing.strike < ec.strikeFractions.length) {
        swing.phase = 'windup';
        swing.timer = 0;
      }
      return;
    }
    if (swing.phase === 'windup') {
      if (swing.timer >= ec.swingWindup) {
        swing.phase = 'slash';
        swing.timer = 0;
        playSwordSlash(); // v1.6.0: whoosh as the blade starts its sweep
      }
      return;
    }
    if (swing.phase === 'slash') {
      if (swing.timer >= ec.swingSlash) {
        swing.strike += 1;
        this._applyEliteStrike(e, swing.strike);
        swing.phase = 'recover';
        swing.timer = 0;
      }
      return;
    }
    // recover → straight into the next windup while strikes remain (the 2-hit
    // combo chains), otherwise back to idle.
    if (swing.timer >= ec.swingRecover) {
      swing.phase = swing.strike < ec.strikeFractions.length ? 'windup' : 'idle';
      swing.timer = 0;
    }
  },

  /** Land one elite sword strike: impact burst + remove the squad fraction. */
  _applyEliteStrike(e, strikeNum) {
    const ec = SETTINGS.enemies.elite;
    const fraction = ec.strikeFractions[strikeNum - 1] ?? 1;
    // Slash impact particles at the squad's leading edge.
    this.effects.burst(
      _enemyPos.set(this.crowd.center.x, 1.0, this.crowd.center.z),
      0xff6655,
      14,
      0.8
    );
    const losses = Math.ceil(this.crowd.soldiers.length * fraction);
    for (let i = 0; i < losses; i++) this.crowd.loseSoldier();
  },

  _inDividerSection(z) {
    return inDividerSection(z); // v1.8.0: shared helper (see utils.js)
  },

  /** True when (x, z) overlaps a gate panel or barrel — keep the carpet clear. */
  _nearObstacle(x, z) {
    for (const g of this.layout.gates) {
      if (Math.abs(z - g.z) < 1.4) return true;
    }
    for (const b of this.layout.barrels) {
      const dx = x - b.x;
      const dz = z - b.z;
      if (dx * dx + dz * dz < 1.0) return true;
    }
    return false;
  },

  /** True when x falls in the wave's lateral gap band (tactical corridor). */
  _inLateralGap(x, style) {
    if (!style) return false;
    const w = SETTINGS.enemies.gaps.width;
    const carpet = SETTINGS.enemies.carpet;
    if (style === 'left') return x < carpet.xMin + w;
    if (style === 'right') return x > carpet.xMax - w;
    if (style === 'center') return Math.abs(x) < w / 2;
    return false;
  },

  /** v1.9.11 Rule 2: squad halts (forwardSpeed = 0 via holdLine) only for
   *  non-separated enemies at/past the line (z >= squadZ - 2.0). Separated
   *  enemies (divider + opposite side of x = 0) never halt the squad. */
  hasFrontLineEnemy(squadZ, squadX = 0) {
    const [lo, hi] = this.getActiveEnemyRange(squadZ, 2.0, 25);
    for (let i = lo; i < hi; i++) {
      const e = this.enemies[i];
      if (!e.alive || e.elite || e.z < squadZ - 2.0) continue;
      const separated = Math.sign(e.x) !== Math.sign(squadX) && (inDividerSection(e.z, 1.0) || inDividerSection(squadZ, 0.5));
      if (separated) continue;
      return true;
    }
    return false;
  },

  /** v1.10.0: alive enemies (incl. debug elites + boss) for perimeter targeting.
   *  v1.10.1: exclude trailing enemies past squad.z + 14 (off-screen) so the
   *  outer ring stops targeting them. */
  getPerimeterTargets() {
    const out = [];
    for (const e of this.enemies) if (e.alive && !(this._squadZ !== undefined && e.z > this._squadZ + 14)) out.push(e);
    for (const e of this._debugElites) if (e.alive && !out.includes(e)) out.push(e);
    if (this.boss?.alive) out.push({ x: this.boss.mesh.position.x, z: this.boss.mesh.position.z });
    return out;
  },

  /** Bullet hit test against enemy soldiers. Consumes the bullet on a hit. */
  hitTest(pos, dmgMult = 1) {
    const cfg = SETTINGS.enemies;
    const eliteCfg = cfg.elite;
    // Active-range culling: bullets only ever travel ~maxRange ahead of the
    // squad, so enemies farther than activeRange away can never be hit.
    const [hLo, hHi] = this.getActiveEnemyRange(this._squadZ, cfg.activeRange, cfg.activeRange);
    for (let hi2 = hLo; hi2 < hHi + this._debugElites.length; hi2++) {
      const e = hi2 < hHi ? this.enemies[hi2] : this._debugElites[hi2 - hHi];
      if (hi2 < hHi && e._debug) continue; // debug elites handled via _debugElites
      if (!e.alive) continue;
      if (Math.abs(e.z - this._squadZ) >= cfg.activeRange) continue;
      const dx = pos.x - e.x;
      const dz = pos.z - e.z;
      // Elites have a wider hit radius matching their 3x body.
      const r = e.elite ? eliteCfg.hitRadius : 0.55;
      if (dx * dx + dz * dz > r * r) continue;
      if (pos.y < 0 || pos.y > (e.elite ? eliteCfg.hitMaxY : 1.3)) continue;
      // v1.1.4: frontal shield armor. Bullets landing on the elite's facing
      // hemisphere (the squad side — rotY tracks the squad every frame) are
      // deflected by the riot shield and deal only `damageMultiplier` (~30%)
      // damage with metallic ricochet sparks; flank/rear hits bypass the
      // shield and deal full damage.
      let dmg = cfg.bulletDamage * dmgMult;
      let shielded = false;
      if (e.elite) {
        const frontal = dx * Math.sin(e.rotY) + dz * Math.cos(e.rotY);
        if (frontal > 0) {
          dmg *= eliteCfg.damageMultiplier;
          shielded = true;
        }
      }
      e.hpLeft -= dmg;
      if (shielded) {
        playShieldHit(); // v1.6.0: metallic ping on a riot-shield deflection
        this.effects.burst(pos, 0xcfd8e6, 2, 0.45); // metallic shield sparks
      } else {
        this.effects.hitFlash(pos);
      }
      if (e.hpLeft <= 0) {
        if (!e.elite) playEnemyDie(Math.abs(e.z - this._squadZ)); // v1.6.2: attenuated death cry
        this.effects.burst(
          _enemyPos.set(e.x, e.elite ? 2.4 : 0.8, e.z),
          0xff6655,
          e.elite ? 16 : 8,
          e.elite ? 1.1 : 0.6
        );
        this._removeEnemy(e);
        if (this.onEnemyKilled) this.onEnemyKilled();
      } else if (e.elite && e._eliteView) {
        e._eliteView.hpLabel.set(String(Math.ceil(e.hpLeft))); // redraw only on change
      }
      return true;
    }

    // The boss takes bullet damage too (weapon upgrades matter in the fight)
    const boss = this.boss;
    if (boss && boss.alive) {
      const bdx = pos.x - boss.mesh.position.x;
      const bdz = pos.z - boss.mesh.position.z;
      if (bdx * bdx + bdz * bdz < boss.hitRadius * boss.hitRadius && pos.y > 0 && pos.y < boss.hitMaxY) {
        boss.hpLeft -= cfg.bulletDamage * dmgMult;
        this.effects.hitFlash(pos);
        if (boss.hpLeft <= 0) {
          this._defeatBoss();
        } else {
          boss.hp.set(String(Math.ceil(boss.hpLeft)));
        }
        return true;
      }
    }
    return false;
  },

  /** v1.9.4: barrel blast AoE — 5x damage, ~1.8x radius, linear falloff. */
  applyBlast(x, z) {
    const cfg = SETTINGS.barrels;
    const r = cfg.blastRadius;
    const hit = (e) => {
      if (!e.alive) return;
      const d = Math.hypot(e.x - x, e.z - z);
      if (d > r) return;
      e.hpLeft -= cfg.explosionDamage * (1 - 0.5 * (d / r));
      if (e.hpLeft <= 0) {
        if (!e.elite) playEnemyDie(Math.abs(e.z - this._squadZ));
        this.effects.burst(_enemyPos.set(e.x, e.elite ? 2.4 : 0.8, e.z), 0xff6655, e.elite ? 16 : 8, e.elite ? 1.1 : 0.6);
        this._removeEnemy(e);
        if (this.onEnemyKilled) this.onEnemyKilled();
      } else if (e.elite && e._eliteView) e._eliteView.hpLabel.set(String(Math.ceil(e.hpLeft)));
    };
    for (const e of this.enemies) hit(e);
    for (const e of this._debugElites) hit(e);
    const boss = this.boss;
    if (boss && boss.alive && Math.hypot(boss.mesh.position.x - x, boss.mesh.position.z - z) <= r) {
      boss.hpLeft -= cfg.explosionDamage;
      if (boss.hpLeft <= 0) this._defeatBoss(); else boss.hp.set(String(Math.ceil(boss.hpLeft)));
    }
  },

  /** v1.10.3: 3-iteration 2D separation (minDist 0.88) — every moving enemy
   *  (enemy.moving) is tested against ALL nearby alive enemies (moving +
   *  stationary) via a spatial hash rebuilt each iteration, so charging
   *  rear-row aliens flow around stationary front rows instead of clipping
   *  through them. Push is full on the mover vs a stationary enemy, split
   *  50/50 when both move (each mover takes its half when processed). Clamped
   *  inside rails and outside active dividers (abs(x) >= 0.5). Run after all
   *  movement and divider/rail clamping in update() — last movement step. */
  _separateMovingEnemies(crowdCenter) {
    const minDist = 0.88, cell = minDist;
    const [lo, hi] = this.getActiveEnemyRange(crowdCenter.z, 28, 18);
    const movers = [], all = [];
    for (let i = lo; i < hi; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;
      all.push(e);
      if (!e.elite && e.moving) movers.push(e);
    }
    const railX = SETTINGS.bridge.width / 2 - 0.5;
    for (let iter = 0; iter < 3; iter++) {
      const grid = new Map();
      for (const e of all) {
        const k = `${Math.floor(e.x / cell)},${Math.floor(e.z / cell)}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(e);
      }
      for (const e of movers) {
        let px = 0, pz = 0;
        const cx = Math.floor(e.x / cell), cz = Math.floor(e.z / cell);
        for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++) {
          for (const o of grid.get(`${gx},${gz}`) ?? []) {
            if (o === e) continue;
            let dx = e.x - o.x, dz = e.z - o.z, d2 = dx * dx + dz * dz;
            if (d2 >= minDist * minDist) continue;
            if (d2 === 0) { px += minDist * (o.moving ? 0.5 : 1); continue; }
            const d = Math.sqrt(d2);
            const push = (minDist - d) * (o.moving ? 0.5 : 1);
            px += (dx / d) * push; pz += (dz / d) * push;
          }
        }
        if (!px && !pz) continue;
        e.x = Math.min(railX, Math.max(-railX, e.x + px));
        e.z += pz;
        if (inDividerSection(e.z)) e.x = e.x < 0 ? Math.min(e.x, -0.5) : Math.max(e.x, 0.5);
        this._writeEnemyMatrix(e);
      }
    }
  },

  /** v1.11.0: soldiers are heavier — push contacting (non-elite) aliens out
   *  of contactRadius along soldier->enemy (plus a -Z wedge bias away from
   *  the formation), clamped inside rails / outside active dividers; count
   *  distinct contacts and smooth crowd.clashDrag toward perContact*count. */
  _resolveCrowdClash(crowdCenter, dt) {
    const cc = SETTINGS.crowd.clash;
    const soldiers = this.crowd.soldiers;
    if (!soldiers.length) { this.crowd.clashContacts = 0; this.crowd.clashDrag += (0 - this.crowd.clashDrag) * (1 - Math.exp(-cc.smoothRate * dt)); return; }
    const [lo, hi] = this.getActiveEnemyRange(crowdCenter.z, 6, 6);
    const railX = SETTINGS.bridge.width / 2 - SETTINGS.bridge.railInnerX - SETTINGS.crowd.soldierRadius;
    let contacts = 0;
    // v1.11.3: godMode never bypasses this — physical push-out / clashDrag
    // run identically; only casualty removal (loseSoldier) is guarded.
    const check = (e) => {
      if (!e.alive) return;
      const radius = e.elite ? (cc.eliteContactRadius ?? 1.45) : cc.contactRadius;
      const pushFactor = e.elite ? (cc.elitePushFactor ?? 0.3) : 1; // elites barely budge
      let hit = false;
      for (const s of soldiers) {
        let dx = e.x - s.position.x, dz = e.z - s.position.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) continue;
        hit = true;
        if (d2 < 1e-6) { dx = e.x - crowdCenter.x || 1; dz = e.z - crowdCenter.z - 1; }
        const d = Math.hypot(dx, dz) || 1;
        // Wedge: outward from soldier + forward (-Z) away from formation.
        let px = dx / d, pz = dz / d - 0.35;
        const pl = Math.hypot(px, pz) || 1; px /= pl; pz /= pl;
        e.x += px * (radius - d) * pushFactor; e.z += pz * (radius - d) * pushFactor;
        e.x = Math.min(railX, Math.max(-railX, e.x));
        if (inDividerSection(e.z)) e.x = e.x < 0 ? Math.min(e.x, -SETTINGS.bridge.dividerHalfWidth) : Math.max(e.x, SETTINGS.bridge.dividerHalfWidth);
        this._writeEnemyMatrix(e);
      }
      if (hit) contacts += e.elite ? (cc.eliteDragWeight ?? 3.5) : 1;
    };
    for (let i = lo; i < hi; i++) check(this.enemies[i]);
    for (const e of this._debugElites) check(e);
    this.crowd.clashContacts = contacts;
    const target = Math.min(cc.maxDrag, contacts * cc.perContact);
    this.crowd.clashDrag += (target - this.crowd.clashDrag) * (1 - Math.exp(-cc.smoothRate * dt));
  },

  _nearestSoldierDist(e) {
    let best = Infinity;
    for (const s of this.crowd.soldiers) { const d = Math.hypot(e.x - s.position.x, e.z - s.position.z); if (d < best) best = d; }
    return best;
  },

  update(dt, crowdCenter) {
    const cfg = SETTINGS.enemies;
    this._squadZ = crowdCenter.z;

    // v1.8.1: cull only the Z-window (behind-prefix + fog window) instead of
    // scanning all ~15k records; dead entries only arise inside activeRange.
    while (this.enemies.length && this.enemies[0].z > crowdCenter.z + 25) {
      const e = this.enemies[0];
      if (e._eliteView) this._removeEliteView(e);
      this._hideEnemy(e);
      e.alive = false;
      this.enemies.shift();
    }
    {
      const [cLo, cHi] = this.getActiveEnemyRange(crowdCenter.z, cfg.fogCullAhead, 25);
      for (let i = cHi - 1; i >= cLo; i--) {
        const e = this.enemies[i];
        if (!e.alive) this.enemies.splice(i, 1);
      }
    }

    // Active-range simulation: behind margin >= 18 (covers squad.z + 18,
    // so overtaken enemies up to squad.z + 14 stay simulated on screen).
    const [aLo, aHi] = this.getActiveEnemyRange(crowdCenter.z, cfg.activeRange, Math.max(cfg.activeRange, 18));
    for (let ai = aLo; ai < aHi + this._debugElites.length; ai++) {
      const e = ai < aHi ? this.enemies[ai] : this._debugElites[ai - aHi];
      if (ai < aHi && e._debug) continue;
      if (!e.alive) continue;
      if (Math.abs(e.z - crowdCenter.z) >= cfg.activeRange) continue;
      // v1.9.11 strict 3-rule state machine (threshold: squad.center.z - 2.0).
      const dx = crowdCenter.x - e.x;
      const dz = crowdCenter.z - e.z;
      const d = Math.hypot(dx, dz) || 0.0001;
      if (e.elite) {
        e._charging = false;
        e.rotY = Math.atan2(dx, dz); // elite faces squad
      } else if (e.z >= crowdCenter.z - 28 && e.z <= crowdCenter.z + 14 && (Math.sign(e.x) !== Math.sign(crowdCenter.x) && (inDividerSection(e.z, 1.0) || inDividerSection(crowdCenter.z, 0.5)))) {
        // v1.10.3: divider-separated (opposite lane) — stand completely still
        // facing +Z until squad draws level (enemy.z >= squad.z - 1.0); only
        // then pursue forward (-Z) along own lane, clamped outside divider.
        if (e.z < crowdCenter.z - 1.0) {
          e._charging = false; e.moving = false;
          if (inDividerSection(e.z)) e.x = e.x < 0 ? Math.min(e.x, -0.5) : Math.max(e.x, 0.5);
          e.rotY = 0;
        } else {
          e._charging = true; e.moving = true;
          e.z -= Math.min(SETTINGS.enemies.holdTheLine.chargeSpeed * dt, Math.max(0, e.z - (crowdCenter.z - 28)));
          if (inDividerSection(e.z)) e.x = e.x < 0 ? Math.min(e.x, -0.5) : Math.max(e.x, 0.5);
          e.rotY = Math.PI;
        }
      } else if (e.z >= crowdCenter.z - 28 && e.z <= crowdCenter.z + 14) {
        // v1.10.2: engagement band [squad.z - 28, squad.z + 14] incl. overtaken
        // (enemy.z > squad.z) — always steer/advance toward squad center.
        e._charging = true; e.moving = true;
        const step = Math.min(d, SETTINGS.enemies.holdTheLine.chargeSpeed * dt);
        e.x += (dx / d) * step;
        e.z += (dz / d) * step;
        if (inDividerSection(e.z)) e.x = e.x < 0 ? Math.min(e.x, -0.5) : Math.max(e.x, 0.5);
        e.rotY = Math.atan2(dx, dz);
      } else {
        e._charging = false; e.moving = false;
        e.rotY = 0;
        if (inDividerSection(e.z)) e.x = e.x < 0 ? Math.min(e.x, -0.5) : Math.max(e.x, 0.5);
      }
      this._writeEnemyMatrix(e);

      if (e.elite) {
        // v1.2.0: the elite Super Soldier fights with its 3x sword — an
        // animated 2-strike melee state machine (windup → slash → recover)
        // replaces the old contact trade. Strike 1 removes half the squad,
        // strike 2 removes the rest (game over via the main.js
        // `soldiers.length === 0` check). The elite itself is only removed by
        // bullets, never by contact.
        this._updateEliteSwing(e, d, dt);
      } else if (!this.crowd.godMode && this._nearestSoldierDist(e) < (cfg.meleeRadius ?? 1.05)) {
        // v1.11.3: godMode only blocks casualties — in godMode the enemy
        // survives contact so _resolveCrowdClash push-out / clashDrag
        // keep acting on it exactly as in normal play.
        // v1.11.1: melee from nearest soldier (1.05 > 0.85 push-out), not center.
        playEnemyDie(Math.abs(e.z - crowdCenter.z)); // v1.6.2: clash death cry
        this.effects.burst(_enemyPos.set(e.x, 0.8, e.z), 0xff6655, 6, 0.55);
        this._removeEnemy(e);
        this.crowd.loseSoldier();
        // v1.11.0: escalating attrition — extra loss with prob = bonus
        // (+40%..+85% of clashDrag/maxDrag) while bogged down in a dense clinch.
        const dragFrac = SETTINGS.crowd.clash.maxDrag > 0 ? Math.min(1, (this.crowd.clashDrag || 0) / SETTINGS.crowd.clash.maxDrag) : 0;
        if (dragFrac > 0 && Math.random() < cfg.clashDamage.minBonus + (cfg.clashDamage.maxBonus - cfg.clashDamage.minBonus) * dragFrac) this.crowd.loseSoldier();
      }
    }

    this._separateMovingEnemies(crowdCenter); // v1.9.9
    this._resolveCrowdClash(crowdCenter, dt); // v1.11.0: wedge parting + clashDrag

    // Two-tier alien LOD: near-tier pool clones advance here; the far tier is
    // drawn by the instanced alien batches (matrices kept in sync above).
    this._syncAlienModels(crowdCenter.z, dt);

    // Elite Super Soldiers: dedicated 3x clones within the near band.
    this._syncEliteModels(crowdCenter.z, dt);

    // Upload instance matrix changes (kills, clashes, facing updates)
    if (this._matrixDirty) {
      this.bodyInst.instanceMatrix.needsUpdate = true;
      this.headInst.instanceMatrix.needsUpdate = true;
      if (this.alienBodyInst) {
        this.alienBodyInst.instanceMatrix.needsUpdate = true;
        this.alienHeadInst.instanceMatrix.needsUpdate = true;
        if (this.alienEyeInst) this.alienEyeInst.instanceMatrix.needsUpdate = true; // v1.8.0
        if (this.alienEyeGlowInst) this.alienEyeGlowInst.instanceMatrix.needsUpdate = true; // v1.8.0
      }
      this._matrixDirty = false;
    }

    this._updateBoss(dt, crowdCenter);
  },
};
