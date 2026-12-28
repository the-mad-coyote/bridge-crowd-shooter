/** Semantic version of the game — keep in sync with package.json + CHANGELOG.md. */
export const GAME_VERSION = '1.11.3';

export const SETTINGS = {
  // Multi-stage progression: each stage adds bridge length and scales
  // enemy/barrel/boss difficulty (stage 1 uses the base values).
  stage: {
    bridgeLengthPerStage: 200, // v1.9.0: extra bridge length per stage (halved)
    enemyHpPerStage: 1, // extra HP per enemy soldier per stage (base 5)
    waveSizePerStage: 0.5, // +50% enemies per wave per stage
    barrelHpPerStage: 0.6, // +60% barrel HP per stage
    bossHpPerStage: 0.75, // +75% boss HP per stage
    // Boss variety: stage 1 = red brute, stage 2 = armored twin-turret,
    // stage 3+ = mega boss with crown/horns and faster unit drain.
    twinTurretEngageFactor: 1.4, // stage 2 boss attacks from further away
    twinTurretContactDamage: 2, // stage 2 melee removes 2 soldiers per hit
    megaScaleFactor: 1.3, // stage 3+ boss is bigger
    megaContactIntervalFactor: 0.65, // stage 3+ drains units faster
    megaDpsFactor: 1.25,
  },
  bridge: {
    width: 12,
    baseLength: 1000, // v1.9.0: stage 1 playable length (halved); +stage.bridgeLengthPerStage per stage
    deckOvershoot: 120, // deck + railings continue this far past `length`
    startZ: 10,
    segmentLength: 20,
    deckThickness: 0.6,
    railingHeight: 1.1,
    railPostSpacing: 4,
    // Lane-split sections get a center divider railing (gameplay added later)
    // v1.9.13: short tactical islands (12 units, 10-14 range) with 23-28
    // unit open gaps so counter-marching enemies wrap around quickly.
    dividerSegmentLength: 12,
    dividerGapMin: 16,
    dividerSections: [
      { zStart: -60, zEnd: -72 },
      { zStart: -95, zEnd: -107 },
      { zStart: -135, zEnd: -147 },
      { zStart: -170, zEnd: -182 },
    ],
    // Keep-out half-width around the center divider (rail half-width + soldier
    // radius + margin). The squad and its soldiers are clamped outside ±this
    // while inside a divider section (see Crowd._updateLaneLock).
    dividerHalfWidth: 0.35,
    // Distance from the deck edge to the outer railing inner face (post inset
    // 0.15 + half post 0.08). Soldier centers are kept `soldierRadius` inside
    // this line by the unified lane-boundary clamp (Crowd._laneBoundsAt).
    railInnerX: 0.23,
  },
  water: {
    y: -1.6, // below the bridge deck (deck top y 0)
    width: 1200, // wide enough to never show an edge from the camera
    length: 4000, // long enough to cover the longest bridge + overshoot
    segments: 96,
    amplitude: 0.22,
    speed: 1.4,
  },
  // v1.7.4: deep-azure horizon — zenith #1e78c8 blending into #3a9bdc at the
  // horizon; fogColor matches the horizon exactly so sea and sky meet with
  // zero whitish fog band (water fades via native fog to the same color).
  sky: {
    top: '#1e78c8',
    horizon: '#3a9bdc',
    fogColor: 0x3a9bdc,
    fogNear: 70,
    fogFar: 260,
  },
  camera: {
    fov: 55,
    height: 9,
    distance: 12,
    lookAhead: 8,
    followLerp: 5,
  },
  crowd: {
    startZ: 0,
    speed: 2.88, // v1.9.0: 25% slower march (3.84 → 2.88) — deliberate shooting; fireRate unchanged
    maxSoldiers: 48,
    initialSoldiers: 1, // grow the army via +1 pads and gates
    soldierSpacing: 0.95,
    dragSensitivity: 0.045,
    keySteerSpeed: 11,
    fireRate: 2.5, // shots per second per soldier (round-robin staggered)
    edgeMargin: 1.0,
    soldierRadius: 0.26, // capsule radius — used by the lane-boundary clamp
    fallenMinDist: 0.65, // v1.9.6: min XZ separation between fallen bodies
    fallenKnockback: 3.2, // v1.9.6: blast radial knockback speed (units/s)
    fallenKnockbackVy: 3.4, // v1.9.6: blast upward arc initial vy
    maxZStretch: 1.7, // formation Z-stretch cap when squeezed into a narrow lane
    // v1.10.0: 360° perimeter targeting + tiered damage
    // v1.11.1: flank/rear threats within flankRearRange get top priority for
    // nearest outer-ring soldiers and the much faster flankTurnRate.
    perimeter: { range: 22, outerThreshold: 0.62, smallSquadMax: 8, innerDamage: 0.55, outerDamage: 1.45, turnRate: 10, flankRearRange: 7, flankTurnRate: 28 },
    // v1.11.1: viscous crowd-vs-horde clash. clashDrag 0..maxDrag (smoothed
    // from distinct contacting aliens) scales forward speed to forwardMin
    // (18%) and lateral steering to lateralMin (25%) of normal in dense contact.
    clash: { contactRadius: 0.85, maxDrag: 0.85, forwardMin: 0.18, lateralMin: 0.25, perContact: 0.1, smoothRate: 6, eliteContactRadius: 1.45, elitePushFactor: 0.3, eliteDragWeight: 3.5 },
    // Animated 3D soldier model (character-soldier.glb) + rifle
    // (weapon-shooter.glb), loaded once at startup. Every soldier is a
    // SkeletonUtils.clone with its own AnimationMixer: the walk clip (arm
    // tracks stripped) drives the legs while the steady 'holding-right'
    // rifle-hold pose owns the arms — the two clips share no tracks, so the
    // blend is exact. The squad is hard-capped at maxSoldiers (48) and always
    // on camera, so one clone per soldier is bounded by design (no pool or
    // distance culling needed, unlike the enemy carpet). The blue primitive
    // capsules stay hidden and are kept strictly as an error fallback.
    model: {
      url: '/models/character-soldier.glb',
      weaponUrl: '/models/weapon-shooter.glb',
      height: 1.35, // target world height (matches the enemy aliens)
      walkClip: 'walk',
      sprintClip: 'sprint', // fallback locomotion clip
      holdClip: 'holding-right', // steady rifle-hold overlay (arm-right only)
      shootClip: 'holding-right-shoot', // one-shot recoil overlay played per shot
    },
  },
  // Conveyor track of +1 pads along the right edge of the bridge
  pads: {
    x: 4.55, // just inside the right railing
    spacing: 7,
    startZ: -16, // right in front of the player's start (z = 0) — collectable from the first seconds
    endZOffset: 80, // stop this far before the boss
    size: 1.35,
    color: 0x2f7fe8,
    squadRadius: 2.6, // squad-center collection hitbox radius (x/z)
  },
  projectiles: {
    speed: 42,
    poolSize: 220,
    maxDistance: 70,
    muzzleY: 0.85,
  },
  barrels: {
    hp: 24,
    radius: 0.65,
    height: 1.5,
    bulletDamage: 1,
    // v1.9.4: 5x blast — 25 damage (kills regulars, heavily wounds 35-HP elites),
    // radius 9 (~1.8x the previous ~5 blast), scaled fireball/shake in barrels.js.
    explosionDamage: 25,
    blastRadius: 9, // enemy-only: large 5x blast vs aliens/boss (enemies.applyBlast)
    // v1.9.7: squad friendly-fire is point-blank only — soldiers farther than
    // this from the barrel center are never hurt by a shot/detonated barrel.
    squadDangerRadius: 2.2,
    blastParticleCount: 50,
    blastParticleSpeed: 1.6,
    // Procedural spawn list (built by level.js): one barrel per step,
    // cycling through these lateral offsets
    procedural: { startZ: -40, spacing: 150, endZOffset: 140, xs: [-2.5, 2.5, 0] },
  },
  upgrades: {
    fireRateFactor: 0.7, // interval multiplier per pickup (lower = faster)
    minFireRateFactor: 0.3,
    maxSpread: 5,
    spreadOffset: 0.35, // lateral bullet spacing for spread shot
    pickupRadius: 1.8,
    spinSpeed: 2.5,
  },
  gates: {
    panelHeight: 3.2,
    panelThickness: 0.25,
    opacity: 0.55,
    blue: 0x3b82f6,
    red: 0xef4444,
    // Gates sit inside the lane-divider sections so lane choice matters.
    // Effects apply per side: soldiers with x < 0 hit the left panel.
    placements: [
      { z: -70, left: { op: 'add', value: 5 }, right: { op: 'sub', value: 3 } },
      { z: -90, left: { op: 'mult', value: 2 }, right: { op: 'sub', value: 5 } },
      { z: -152, left: { op: 'add', value: 8 }, right: { op: 'sub', value: 4 } },
      { z: -172, left: { op: 'mult', value: 2 }, right: { op: 'add', value: 6 } },
    ],
    // Procedural gates fill the rest of the level (built by level.js)
    procedural: { startZ: -240, spacing: 130, endZOffset: 160 },
  },
  enemies: {
    bodyColor: 0xd94040,
    headColor: 0xf2c9a0,
    speed: 0, // stationary carpet — enemies hold their ground
    // Active simulation range: only enemies within this |Δz| of the squad
    // rotate/clash and are considered by bullet hit tests (the whole carpet
    // is still rendered up front via instancing).
    activeRange: 140,
    // v1.5.0: fog-line culling for the far-tier instanced batches. Only
    // enemies with z in [squadZ - fogCullAhead, squadZ + fogCullBehind] get
    // instance matrices written and counted (see enemyAliens._cullFarTier);
    // anything deeper in the fog is skipped entirely.
    fogCullAhead: 160, // units ahead of the squad (-Z, into the fog)
    fogCullBehind: 15, // units behind the squad (+Z)
    hp: 5, // tuned for sustained fire through dense blocks (2 was too fragile)
    bulletDamage: 1,
    clashRadius: 0.75,
    // v1.11.1: melee damage radius from the NEAREST soldier (not squad center);
    // > contactRadius 0.85 so push-out contact still ticks damage.
    meleeRadius: 1.05,
    // v1.11.0: melee attrition inside a clinch scales +40%..+85% with clashDrag.
    clashDamage: { minBonus: 0.4, maxBonus: 0.85 },
    waveLead: 30, // carpet blocks spawn this far ahead of the squad
    // v1.1.3: strict start safe zone — no carpet enemy may spawn within this
    // many Z units of the player's start position (crowd.startZ). Defense in
    // depth: the carpet already starts at z −60, but `_spawnAllEnemies()` now
    // enforces the invariant explicitly.
    startSafeRadius: 30,
    // v1.9.0 Hold-the-Line: halt forward march when any alive enemy reaches
    // the front line; enemies within chargeRange of the front line charge the
    // squad center instead of standing still.
    holdTheLine: { frontOffset: 1.5, chargeRange: 6, chargeSpeed: 2.448 }, // v1.10.1: 0.85x crowd.speed (2.88)
    // v1.9.0 fair early spawns: first-quarter density ramps from minFactor
    // to 1.0; left-flank (x<0) spawns in the first quarter are thinned to
    // leftFactor (ramping to 1.0 by the quarter mark).
    earlyDensity: { quarter: 0.25, minFactor: 0.55, leftFactor: 0.5 },
    // Dense stationary carpet (built by level.js): full-width blocks every
    // `spacing` units from startZ to the boss. The right-edge pad lane
    // (x > xMax) and center-divider strips stay clear; gates/barrels are
    // skipped at spawn time (see EnemyManager.update).
    carpet: { startZ: -30, spacing: 14, endZOffset: 60, rows: 12, xMin: -5.4, xMax: 3.4 },
    // Tight grid spacing shared by the carpet blocks
    formation: { colSpacing: 0.85, rowSpacing: 1.05 },
    // Tactical gaps carved into the carpet blocks (assigned per wave in
    // level.js, consumed in EnemyManager.update): every `everyRows`-th row
    // is left empty (Z breathing gap), and each wave's lateral corridor
    // (`styles` cycled per wave) cuts through all of its rows.
    gaps: { everyRows: 4, width: 1.7, styles: ['left', 'center', 'right'] },
    // v1.4.2: night-mode alien-eye halo glow. The heavy UnrealBloomPass was
    // removed; eyes now carry a soft additive radial-gradient halo instead.
    // `nightEyeGlowOpacity` scales the halo alpha, `nightEyeGlowScale` the
    // halo plane size relative to the eye polygon's bounding box.
    nightEyeGlowOpacity: 0.55,
    nightEyeGlowScale: 2.5,
    // Elite Super Soldiers (v1.1.0, re-tuned v1.1.1, deterministic v1.1.2,
    // re-armored v1.1.3, shielded v1.1.4): the bridge runs along -Z, so a
    // wave's progress is |z| / bridge length. Past `firstEliteProgress`, every
    // `everyNWaves`-th eligible wave embeds AT MOST ONE of them inside the
    // regular formation — a deterministic cadence (v1.1.1's per-wave chance
    // roll is gone, and its spliced elite was never committed, so none
    // spawned). Same alien model at 3x scale, a cloned
    // /models/shield-rectangle.glb riot shield (v1.1.10: mounted in clean
    // root space at (0, 0.28, 0.32) facing +Z — the Blender-exported bone
    // axes are twisted, so bone attachment sent the shield behind his back;
    // elites get no AnimationMixer and the arms are posed out of the T-pose
    // bind pose by `_poseEliteArms`, the left arm tucked behind the slab;
    // v1.1.4: gripped at 1.25x the v1.1.3 torso-cover size) that deflects ~70% of
    // frontal hits (`damageMultiplier` 0.3 — bullets landing on the elite's
    // facing hemisphere are shielded; flank/rear hits deal full damage), 7x
    // base HP (v1.1.4 retune: 35 HP at stage 1, offsetting the shield armor),
    // a wider hit radius matching the 3x body, a floating HP bar above the
    // head, and a clash that absorbs/cancels 3 player soldiers instead of 1.
    // Regular enemies within `clearanceRadius` (XZ) of an elite are dropped at
    // spawn so nothing clips into the 3x body + shield.
    elite: {
      nearRange: 135, // v1.9.17: full visible fog range so shield/sword show from afar
      poolSize: 8, // v1.9.17: max concurrent pooled 3x Super Soldier views (few per stage)
      everyNWaves: 3, // deterministic cadence: one elite every Nth eligible wave
      firstEliteProgress: 0.25, // no elites before this fraction of the bridge length
      clearanceRadius: 2.0, // regular enemies this close (XZ) to an elite are removed
      scale: 3, // body scale vs. regular enemies
      hpFactor: 7, // max HP vs. the stage-scaled regular enemy HP — v1.1.4: retuned 9 → 7 (35 HP at stage 1) to offset the frontal shield armor
      damageMultiplier: 0.1, // v1.1.4: frontal shield hits deal 30% damage (~70% mitigation); flank/rear hits bypass the shield
      hitRadius: 1.5, // bullet hit radius (regular enemies: 0.55)
      hitMaxY: 3.9, // bullet hit height window (regular enemies: 1.3)
      clashSoldiers: 3, // player soldiers cancelled in a clash (regular: 1)
      // v1.2.0: 3x sword + animated 2-strike melee. The elite no longer trades
      // lives on contact — when the squad closes within `meleeRange` it runs a
      // windup → slash → recover swing state machine; each landed slash removes
      // `strikeFractions[strike]` of the squad (strike 1 = 50%, strike 2 = 100%
      // → game over via the existing `soldiers.length === 0` check).
      swordUrl: '/models/weapon-sword.glb',
      swordScale: 3, // sword glb scale (grip at origin, blade +Y, ~0.448 tall)
      meleeRange: 3.5, // squad-center distance that triggers a swing
      swingWindup: 0.45, // seconds — sword raised back over the shoulder
      swingSlash: 0.25, // seconds — sword swung down/forward (strike lands at end)
      swingRecover: 0.35, // seconds — sword returns to the ready pose
      strikeFractions: [0.5, 1.0], // squad fraction removed by strike 1, then strike 2
      shieldUrl: '/models/shield-rectangle.glb',
      shieldHeight: 1.925, // world height — v1.1.3: halved from 3.85 so the riot shield covers the torso instead of towering over the head
      shieldScale: 1.25, // v1.1.4: grip scale multiplier on top of shieldHeight (v1.1.10: root-space mount)
      labelHeight: 0.7, // world height of the floating HP bar sprite
    },
    // Animated 3D alien model (character-alien.glb, loaded once at startup).
    // Two-tier LOD keeps the whole carpet rendering as real 3D aliens while
    // holding 120 FPS: enemies within `nearRange` |Δz| of the squad get one of
    // the bounded `poolSize` animated SkeletonUtils.clone wrappers (recycled as
    // they die or leave the band); every distant enemy is drawn by two shared
    // InstancedMesh batches built from the glb's baked body/head geometries +
    // 'colormap' material (2 draw calls for the whole horizon). The red
    // instanced primitives stay hidden and are kept strictly as an error
    // fallback for load failures.
    model: {
      url: '/models/character-alien.glb',
      nearRange: 52, // v1.10.4: widened so charging packs 20-28 ahead enter animated tier
      poolSize: 48, // v1.10.4: enlarged 28->48 so moving packs are not starved by stationary aliens
      height: 1.35, // target world height (matches the primitive enemy soldiers)
      idleClip: 'idle',
      walkClip: 'walk',
    },
  },
  boss: {
    baseZ: -950, // v1.9.0: stage 1 boss position (halved); pushed back by stage.bridgeLengthPerStage per stage
    hp: 650, // 2.5x buff — the fight used to end almost instantly
    scale: 4.2,
    engageRadius: 4.0,
    dps: 80, // sustained damage while the squad is on top of the boss
    contactInterval: 0.3, // seconds between boss melee hits on the squad
    contactDamage: 1, // soldiers removed per melee hit
    hudRange: 55, // boss HP bar appears within this distance
  },
  // Score awards (HUD counter, zeroed on every new run)
  score: {
    enemyKill: 10, // enemy soldier shot down by a bullet
    barrel: 5, // explosive barrel destroyed
    boss: 100, // boss defeated
  },
  colors: {
    soldierBody: 0x2f6fed,
    soldierHead: 0xf2c9a0,
    soldierGun: 0x22314f,
    deck: '#8a6a4b',
    deckDark: '#6e5238',
    rail: 0x5b4632,
    water: 0x2f8fd6,
    bullet: 0xfff2a8,
  },
};

/** Playable bridge length for a given stage (stage 1 = baseLength). */
export function bridgeLengthForStage(stage) {
  return SETTINGS.bridge.baseLength + (stage - 1) * SETTINGS.stage.bridgeLengthPerStage;
}

/** Boss z position for a given stage (pushed back as the bridge grows). */
export function bossZForStage(stage) {
  return SETTINGS.boss.baseZ - (stage - 1) * SETTINGS.stage.bridgeLengthPerStage;
}

/** Bridge config object for a stage (consumed by the Bridge class). */
export function bridgeConfigForStage(stage) {
  return { ...SETTINGS.bridge, length: bridgeLengthForStage(stage) };
}