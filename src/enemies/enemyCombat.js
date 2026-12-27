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

  /** v1.9.0: true if any alive enemy is at/past the front line (squadZ - frontOffset). */
  hasFrontLineEnemy(squadZ, squadX = 0) {
    const [lo, hi] = this.getActiveEnemyRange(squadZ, SETTINGS.enemies.holdTheLine.frontOffset, 25);
    for (let i = lo; i < hi; i++) {
      const e = this.enemies[i];
      if (!e.alive || e.z < squadZ - SETTINGS.enemies.holdTheLine.frontOffset) continue;
      // v1.9.8: ignore stragglers separated from the squad by a center divider
      // wall — the squad keeps marching instead of stalling beside the wall.
      // v1.9.10: any enemy still clamped against a divider on the opposite
      // side of x = 0 is behind the wall — never freeze the squad for it.
      if (squadX !== 0 && inDividerSection(e.z, 0.8) && Math.sign(e.x) !== Math.sign(squadX)) continue;
      return true;
    }
    return false;
  },

  /** Bullet hit test against enemy soldiers. Consumes the bullet on a hit. */
  hitTest(pos) {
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
      let dmg = cfg.bulletDamage;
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
        boss.hpLeft -= cfg.bulletDamage;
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

  /** v1.9.10: 2D separation (minDist 0.78, 2 iterations) among ALL active
   *  non-elite enemies in the near window (pursuing + charging + stationary
   *  carpet, whose 0.85/1.05 spacing exceeds minDist so only overlaps push),
   *  via a spatial hash; clamped inside rails / outside dividers. */
  _separateMovingEnemies(crowdCenter) {
    const minDist = 0.78, cell = minDist;
    const [lo, hi] = this.getActiveEnemyRange(crowdCenter.z, 48, 25);
    const grid = new Map(), movers = [];
    for (let i = lo; i < hi; i++) {
      const e = this.enemies[i];
      if (!e.alive || e.elite) continue;
      movers.push(e);
      const k = `${Math.floor(e.x / cell)},${Math.floor(e.z / cell)}`;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(e);
    }
    const railX = SETTINGS.bridge.width / 2 - 0.5;
    for (let iter = 0; iter < 2; iter++) for (const e of movers) {
      let px = 0, pz = 0;
      const cx = Math.floor(e.x / cell), cz = Math.floor(e.z / cell);
      for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++) {
        for (const o of grid.get(`${gx},${gz}`) ?? []) {
          if (o === e) continue;
          const dx = e.x - o.x, dz = e.z - o.z, d2 = dx * dx + dz * dz;
          if (d2 >= minDist * minDist || d2 === 0) continue;
          const d = Math.sqrt(d2), push = (minDist - d) / 2;
          px += (dx / d) * push; pz += (dz / d) * push;
        }
      }
      if (!px && !pz) continue;
      e.x = Math.min(railX, Math.max(-railX, e.x + px));
      e.z += pz;
      if (inDividerSection(e.z, 0.8)) e.x = e.x < 0 ? Math.min(e.x, -0.45) : Math.max(e.x, 0.45);
      this._writeEnemyMatrix(e);
    }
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

    // Active-range simulation: only the Z-window rotates/clashes.
    const [aLo, aHi] = this.getActiveEnemyRange(crowdCenter.z, cfg.activeRange, cfg.activeRange);
    for (let ai = aLo; ai < aHi + this._debugElites.length; ai++) {
      const e = ai < aHi ? this.enemies[ai] : this._debugElites[ai - aHi];
      if (ai < aHi && e._debug) continue;
      if (!e.alive) continue;
      if (Math.abs(e.z - crowdCenter.z) >= cfg.activeRange) continue;
      // v1.9.8: divider-separated straggler — pursue forward (-Z) along its
      // own lane, clamped away from x = 0, until the divider ends; then the
      // normal charge below steers it laterally across the open bridge.
      const prevX = e.x, prevZ = e.z; // v1.9.9: velocity for facing below
      // v1.9.10: wall-slide — whenever crossing x = 0 toward the squad would
      // be clamped (±0.45) while still in a divider section, advance forward
      // (-Z) at full pursuit speed until inDividerSection(e.z, 0.8) is false
      // (≥0.8 units past the tip), regardless of the squad's z.
      const wantsCross = e.x !== 0 && Math.sign(crowdCenter.x - e.x) !== Math.sign(e.x);
      const separated = !e.elite && inDividerSection(e.z, 0.8) && wantsCross;
      if (separated) {
        e._charging = true; // running animation (see enemyAliens._setAlienLocomotion)
        e.z -= SETTINGS.enemies.holdTheLine.chargeSpeed * dt;
        e.x = e.x < 0 ? Math.min(e.x, -0.45) : Math.max(e.x, 0.45);
      } else {
      // v1.9.0: within chargeRange behind the front line, charge the squad
      // center (facing it); contact resolves via the clash below.
      e._charging = !e.elite && e.z >= crowdCenter.z - SETTINGS.enemies.holdTheLine.chargeRange;
      if (e._charging) {
        const cdx = crowdCenter.x - e.x, cdz = crowdCenter.z - e.z;
        const clen = Math.hypot(cdx, cdz) || 1;
        const step = Math.min(clen, SETTINGS.enemies.holdTheLine.chargeSpeed * dt);
        const prevX = e.x;
        const nextX = e.x + (cdx / clen) * step;
        const nextZ = e.z + (cdz / clen) * step;
        // v1.9.5: never cross the center divider (x = 0) inside a divider
        // Z-zone; keep the lane side the enemy started on.
        if (inDividerSection(e.z, 0.9) || inDividerSection(nextZ, 0.9)) {
          e.x = prevX < 0 ? Math.min(nextX, -0.45) : Math.max(nextX, 0.45);
        } else {
          e.x = nextX;
        }
        e.z = nextZ;
      }
      } // end v1.9.8 separated / normal-charge branch
      const dx = crowdCenter.x - e.x;
      const dz = crowdCenter.z - e.z;
      const d = Math.hypot(dx, dz) || 0.0001;
      // v1.9.9: face direction of travel while moving; toward squad when stationary.
      const vx = e.x - prevX, vz = e.z - prevZ;
      e.rotY = (vx !== 0 || vz !== 0) ? Math.atan2(vx, vz) : Math.atan2(dx, dz);
      this._writeEnemyMatrix(e);

      if (e.elite) {
        // v1.2.0: the elite Super Soldier fights with its 3x sword — an
        // animated 2-strike melee state machine (windup → slash → recover)
        // replaces the old contact trade. Strike 1 removes half the squad,
        // strike 2 removes the rest (game over via the main.js
        // `soldiers.length === 0` check). The elite itself is only removed by
        // bullets, never by contact.
        this._updateEliteSwing(e, d, dt);
      } else if (d < cfg.clashRadius) {
        playEnemyDie(Math.abs(e.z - crowdCenter.z)); // v1.6.2: clash death cry
        this.effects.burst(_enemyPos.set(e.x, 0.8, e.z), 0xff6655, 6, 0.55);
        this._removeEnemy(e);
        this.crowd.loseSoldier();
      }
    }

    this._separateMovingEnemies(crowdCenter); // v1.9.9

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
