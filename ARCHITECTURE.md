# Bridge Crowd Shooter — Architecture Reference

> **Versioning rule (every session):** any change must bump the semantic
> version in **both** `package.json` (`"version"`) and `GAME_VERSION` in
> `src/settings.js`, and add an entry to `CHANGELOG.md`. Keep this file in
> sync with the code.

Quick reference for bugfix sessions. Vite + vanilla ES modules + three.js.
Build: `npm run build` · Dev: `npm run dev`

## 1. File Map

| File | Summary |
|---|---|
| `index.html` | Canvas mount, `#top-hud` (`#score` + `#squad-count` + `#stage-count` counters, `#boss-hp` bar), `#overlay` card (`#overlay-title/-sub`, `#overlay-btn`, `#overlay-btn-2` "Next Stage", hidden unless offered), `#pause-overlay` ("PAUSED — Press P to Resume", hidden unless paused) |
| `style.css` | HUD, boss HP bar, overlay + pause-overlay styling |
| `src/main.js` | Bootstrap, render loop, state machine, input (drag/keys, P = pause toggle), camera follow, overlay wiring |
| `src/settings.js` | `SETTINGS` export: all tunables (stage, bridge, water, sky, camera, crowd, projectiles, barrels, upgrades, gates, enemies, boss, score, colors) + stage helpers `bridgeLengthForStage(stage)`, `bossZForStage(stage)`, `bridgeConfigForStage(stage)` |
| `src/crowd.js` | `Crowd`: player squad — formation, movement, steering, auto-fire, soldier add/remove |
| `src/enemies.js` | `BarrelManager` (destructibles + upgrade pickups) and `EnemyManager` (waves, boss, hit tests) |
| `src/gates.js` | `GateManager`: lane-split gate panels; effect applies per side of centerline |
| `src/projectiles.js` | `ProjectileSystem`: pooled bullets (no runtime allocation), `onHit` callback |
| `src/effects.js` | `Effects`: additive sprite particle pool — `burst()`, `pickupBurst()` (upward pickup pop), `hitFlash()`, `reset()` |
| `src/bridge.js` | `Bridge(scene, cfg)`: deck/railings/dividers geometry, animated water plane, gradient sky; `dispose()` frees all GPU resources |
| `src/level.js` | `buildLevelLayout(stage)`: procedural gate/barrel/wave spawn lists across the full bridge length for that stage |
| `src/pads.js` | `PadTrack`: "+1" pad conveyor along the right edge (instanced upright plates, instant hide on pickup, squad-hitbox touch → `crowd.addSoldiers(1)` + `effects.pickupBurst()`); `rebuild(bossZ)` |

## 2. Key Public Methods & State

### main.js
- `state`: `'start' | 'playing' | 'victory' | 'gameover'` (MENU / RUNNING / WIN / LOSE).
- `paused`: boolean toggled by the `P` key while `state === 'playing'`. Shows/hides `#pause-overlay` and gates all simulation updates (movement, shooting, enemies, pads, timers, `elapsed` accumulation — water animation freezes too). Cleared by `startStage()`.
- FPS counter: `F` key toggles the `#fps-counter` overlay (top-left). Value = exponential smoothing of `1 / rawFrameDelta`, text refreshed ~4×/s.
- `score`: HUD score counter (gold `#score`, distinct from the white `#squad-count`). Starts at 0 and is zeroed again by `startStage(1, false)`. Awards: `SETTINGS.score.enemyKill` per bullet-killed enemy (`enemies.onEnemyKilled`), `SETTINGS.score.barrel` per destroyed barrel (`barrels.onBarrelDestroyed`), `SETTINGS.score.boss` on victory.
- `currentStage` (default 1) + `layout = buildLevelLayout(currentStage)`; both are rebuilt on every stage change. `layout` is passed to `GateManager`, `EnemyManager`, `BarrelManager` and drives `pads` (`layout.bossZ`) and `bridge` (`bridgeConfigForStage(stage)`).
- `startStage(stage, keepCrowd)`: sets `currentStage`, rebuilds `layout`; if the stage changed → `rebuildWorld(stage)` (bridge.dispose + re-create, `gates/enemies/barrels.rebuild(layout)`, `pads.rebuild(layout.bossZ)`), else resets all managers in place. `keepCrowd = true` carries the surviving squad into the next stage; `false` zeroes `score` and calls `crowd.reset()`. Always re-sets `crowd.zLimit = layout.bossZ + SETTINGS.boss.engageRadius − 1.0`, resets effects/projectiles, updates `#stage-count`, `state = 'playing'`.
- `showOverlay(title, sub, btnLabel, btn2Label = null)` / `hideOverlay()`; `#overlay-btn` → victory: `startStage(currentStage + 1, true)` ("Next Stage"), otherwise `startStage(1, false)`. `#overlay-btn-2` ("Restart Run", shown only on the victory card) → `startStage(1, false)`.
- `enemies.onVictory = () => { state = 'victory'; ... }` → overlay "STAGE n CLEAR!" with Next Stage / Restart Run.
- Game over check: `crowd.soldiers.length === 0` while playing.
- `projectiles.onHit = pos => barrels.hitTest(pos) || enemies.hitTest(pos)`.
- Per frame (only while `playing && !paused`): `crowd.update(dt)`, `gates.update(dt, crowd)`, `pads.update(dt, crowd.center)`, `enemies.update(dt, crowd.center)`, `barrels.update(dt, crowd.center)`, `projectiles.update(dt)`, `effects.update(dt)`. Always: `bridge.update(elapsed, crowd.center.z)`, camera follow, render.
- Boss HP bar shown when squad within `SETTINGS.boss.hudRange` of `layout.bossZ`; fill = `enemies.boss.hpLeft / enemies.boss.hpMax`.

### crowd.js — `Crowd(scene, projectiles, effects)`
- `center: Vector3` (squad position), `targetX`, `keyDir` (set by main.js input), `zLimit` (forward stop line; `null` = unlimited).
- `laneSide`: `-1 | 0 | +1` — locked lane while inside a `bridge.dividerSections` z-range. `_updateLaneLock(prevZ)` locks the side the squad center entered from (sign of `center.x` at the `zStart` crossing) and clamps `center.x`/`targetX` outside ±`bridge.dividerHalfWidth`; `_inDividerSection(z)` + a per-soldier clamp keep formation members from clipping the center rail. Lock releases past the last section. `steerByDrag` + `update` clamp `targetX` to `_laneBoundsAt` on every pointer move and every frame, so railing overshoot never accumulates (instant release, no dead-zone lag).
- `_laneBoundsAt(z)`: generalized lateral bounds `{ minX, maxX }` for soldier centers — outer railings always apply (`width/2 − bridge.railInnerX − crowd.soldierRadius`), and inside a divider section the locked lane's divider side closes the inner edge. `update()` anchors the formation at the squad center and clamps every soldier's world X (`center.x + slot.x`) inside those bounds; soldiers pushed inward against a wall get their Z offsets redistributed proportionally to the push (capped by `crowd.maxZStretch`), flattening the squad into a dense vertical column along the railing / divider. The whole formation also stretches along Z when the lane is narrower than the formation.
- `soldiers: Mesh[]`, `slots` (formation offsets), `fireRateFactor`, `spreadCount` (upgrade state).
- **Model squad (v1.0.0):** exported `soldierReady` promise loads `/models/character-soldier.glb` + `/models/weapon-shooter.glb` once at startup into module state `soldierState` (template, weapon template, clips, `scale`/`baseY` normalizing to world height `crowd.model.height` 1.35, arm-stripped `walkClip`, `failed` flag). `buildModelSoldier()` = `SkeletonUtils.clone` scaled/ground-aligned/`rotation.y = π` (the model faces +Z, the squad marches −Z) + rifle clone parented to `arm-right` at `WEAPON_GRIP` with `WEAPON_YAW = −π/2` + muzzle `Object3D` at weapon-local (0, 0.02, 0.24) + per-soldier `AnimationMixer`: legs-only `walk` at a random phase, `holding-right` hold overlay (exact-name only — never a full-body fallback), `holding-right-shoot` one-shot recoil (`LoopOnce`, `clampWhenFinished = false`) replayed via `reset().play()` on every shot; verified headlessly to leave zero residual pose after it finishes.
- `_upgradeSoldiersToModel()` swaps primitive soldiers built before the glb loaded (preserving position + `spawnT`); `update()` advances each soldier's mixer; `_updateFiring()` spawns bullets from the muzzle's world position (shared scratch `_muzzle`, zero per-frame allocation) — primitive fallbacks keep the fixed-offset formula. Blue primitives are strictly an error fallback.
- `setCount(n)` / `addSoldiers(n)` / `loseSoldier()` (removes random soldier + burst) / `reset()`.
- `update(dt)`: steers x toward `targetX` (clamped to the lane bounds every frame), marches `center.z -= speed*dt`, clamps to `zLimit`, applies `_updateLaneLock`, positions soldiers via `_laneBoundsAt` (per-soldier wall clamp + proportional Z redistribution), `_updateFiring` (round-robin cadence).

### enemies.js — `BarrelManager(scene, effects, crowd, layout)`
- `hitTest(pos)` → bool (consumes bullet); barrels drop upgrade pickups (fire-rate / spread), collected by proximity.
- `onBarrelDestroyed` callback (set by main.js for scoring), fired from `_destroy()`.
- Barrel HP scales per stage: `SETTINGS.barrels.hp * (1 + (stage − 1) * SETTINGS.stage.barrelHpPerStage)` (`_barrelHp()`).
- `update(dt, crowdCenter)`, `reset()` (clear + respawn from current layout), `rebuild(layout)` (swap layout and respawn).

### enemies.js — `EnemyManager(scene, effects, crowd, layout)`
- `enemies: [{x, z, rotY, hpLeft, alive, idx}]` (plain data, no per-enemy meshes), `waves` (from `layout.waves`), `boss`, `onVictory` + `onEnemyKilled` callbacks (set by main.js; the latter fires on bullet kills only, not 1-to-1 clashes).
- Rendering: the whole carpet is spawned up front (`_spawnAllEnemies()`) and drawn by two shared `THREE.InstancedMesh`es — `bodyInst` (box body) + `headInst` (box head), both `DynamicDrawUsage` with `computeBoundingSphere()` for frustum culling (2 draw calls for thousands of soldiers). Per-enemy matrices are written by `_writeEnemyMatrix()` (body at `ENEMY_BODY_Y = 0.55`, head at `ENEMY_HEAD_Y = 1.08`, Y-rotation `rotY`); `_hideEnemy()` writes a zero-scale matrix, `_removeEnemy()` hides + clears the `alive` flag. `_matrixDirty` batches `instanceMatrix.needsUpdate` uploads per frame.
- Two-tier alien LOD (v0.9.2): `/models/character-alien.glb` is loaded ONCE at module startup via `GLTFLoader` (texture `Textures/colormap.png` resolves relative to `/models/`); a load failure flips `alienState.failed` and the red instanced primitives remain the clean fallback (hidden/shown by `_applyPrimitiveVisibility()`). On load, the body/head `SkinnedMesh`es are baked into shared geometries + the shared `colormap` material (`_bakeAlienGeometry`), and the template is kept for cloning. NEAR tier: `_buildAlienPool()` creates a bounded pool (`model.poolSize`, default 120) of skeleton-safe `SkeletonUtils.clone()` wrappers scaled to `model.height`; `_syncAlienModels(squadZ, dt)` (called from `update()`) assigns the nearest living enemies within `model.nearRange` (|Δz| < 125) to free slots (`_assignPoolSlot`, idle clip, fallback `walk`, randomized `action.time`), recycles slots on death or when they leave the band (`_releasePoolSlot`, skeleton reset via `_resetAlienPose()`), and advances the pooled mixers. FAR tier: `_createAlienInstancedMeshes()` builds two shared `InstancedMesh` batches (alien body + head, `DynamicDrawUsage`, `computeBoundingSphere()`) from the baked geometries — 2 draw calls for the whole distant carpet; `_writeAlienMatrix()` keeps their matrices in sync (written on spawn/rotation/kill; pooled enemies are hidden there). `_clearEnemies()` releases all pool slots and disposes the four InstancedMesh instance buffers (geometries/materials/textures are template-shared, never disposed).
- Elite Super Soldiers (v1.1.0): `_spawnAllEnemies()` embeds 1–2 elites per wave (gated by `enemies.elite.chance`, random formation slots, `hpFactor` × stage HP). `/models/shield-rectangle.glb` loads once at module startup into `shieldState` (`shieldReady` promise; failure → elites fight shieldless; the constructor's `shieldReady.then` attaches shields to already-built elite views). Rendering plugs into the two-tier LOD: `_syncEliteModels(squadZ, dt)` (called from `update()`) lazily builds a dedicated 3x animated clone per elite within `model.nearRange` (`_buildEliteView`: `SkeletonUtils.clone` + mixer + `makeHpLabel(elite.labelHeight)` floating HP bar), zeroes its instanced matrices via `_hideEnemy` to avoid double-draw, and falls back to 3x-scaled instanced matrices (`_writeEnemyMatrix`/`_writeAlienMatrix` scale by `elite.scale`) outside the band; regular pool assignment skips elites. The shield clone is parented to the `arm-left` bone with a solved local matrix (torso-front, facing +Z, scaled to `elite.shieldHeight` from the tiny native bbox), with a plain wrap-space fallback. `hitTest()` uses `elite.hitRadius`/`elite.hitMaxY` and redraws the HP label on damage; a clash cancels `elite.clashSoldiers` (3) soldiers. Views are destroyed by `_removeEliteView()` on death/cull/`_clearEnemies()` (per-view canvas texture disposed; geometries/materials template-shared).
- Spawn rules (`_spawnAllEnemies()`): dense stationary grids at a fixed z spanning `enemies.carpet.xMin..xMax` (`formation.colSpacing/rowSpacing`), skipping the pad lane, center-divider strips (`_inDividerSection` + `dividerHalfWidth` keep-out), gates and barrels (`_nearObstacle`) and each wave's tactical gaps (Z breathing row every `gaps.everyRows` rows + lateral corridor `_inLateralGap(x, gapStyle)`). Enemies are stationary (`enemies.speed = 0`).
- Enemy soldier HP scales per stage: `SETTINGS.enemies.hp + (stage − 1) * SETTINGS.stage.enemyHpPerStage`.
- `boss`: `{mesh, mat, hp (sprite label), hpLeft, hpMax, alive, dmgTimer, ...}`. Per-stage variants (`_buildBoss`): stage 1 red brute (base stats), stage 2 armored twin-turret (`twinTurretEngageFactor` × engageRadius, `twinTurretContactDamage` melee), stage 3+ mega (`megaScaleFactor` scale, `megaContactIntervalFactor` / `megaDpsFactor`). Boss HP scales via `SETTINGS.stage.bossHpPerStage`.
- `hitTest(pos)`: checks regular enemies first (skipping those outside `enemies.activeRange` of the squad), then boss (uses per-boss `hitRadius` / `hitMaxY`); returns true on hit.
- `update(dt, crowdCenter)`: culls dead entries and enemies >25 units behind the squad; simulates only enemies within `enemies.activeRange` |Δz| of the squad (rotate to face it, 1-to-1 clash → enemy + `crowd.loseSoldier()`); flushes `instanceMatrix.needsUpdate` when `_matrixDirty`; then `_updateBoss`.
- `_updateBoss`: only within the boss's `engageRadius`; melee drain (per-boss `contactInterval` → `contactDamage` × `loseSoldier()`), sustained per-boss `dps`, flash FX; `hpLeft <= 0` → `_defeatBoss()` (disposes boss GPU resources via `_disposeBoss()`, skipping shared body/head/spike geometries) → `onVictory()`.
- `reset()`: `_clearEnemies()` (dispose both InstancedMeshes) + `_resetWaves()` + `_spawnAllEnemies()` + `_createInstancedMeshes()`, then rebuilds or restores boss (incl. `dmgTimer`), uses `boss.hpMax` / `boss.contactInterval`.
- `rebuild(layout)`: same clear/spawn cycle with the new layout, resets waves, disposes the old boss, builds the variant for the new stage.

### gates.js — `GateManager(scene, layout)`
- `gates`: each `{passed, ...panels}` (built from `layout.gates`); pass-through when squad center crosses gate plane; `add/sub/mult` applied per side.
- `update(dt, crowd)`, `reset()`, `rebuild(layout)` (disposes each panel mesh/material/label map and rebuilds).

### level.js — `buildLevelLayout(stage = 1)`
- Returns `{ stage, bossZ, gates, barrels, waves }`: hand-placed divider gates + procedural gate pairs every `gates.procedural.spacing` (values scale with progress, every 3rd is x2), one barrel every `barrels.procedural.spacing` cycling lateral offsets, and a dense stationary enemy carpet — blocks every `enemies.carpet.spacing` from `carpet.startZ` to `bossZ + carpet.endZOffset`, `rows` deep per block (scales by `SETTINGS.stage.waveSizePerStage` per stage), each wave tagged with its tactical-gap pattern (`gapEvery` + `gapStyle` cycled from `enemies.gaps.styles`). All lists end `endZOffset` units before `bossZ` (= `bossZForStage(stage)`).

### pads.js — `PadTrack(scene, effects, crowd, bossZ = SETTINGS.boss.baseZ)`
- Two `InstancedMesh`es cover the whole bridge: the base is a thin **upright plate** (`size × size × 0.12`, standing on the deck at `y = size/2`, large face perpendicular to Z so the front faces the incoming squad) and the "+1" canvas-texture label is a vertical plane floating just in front of the plate's +Z face. Pads sit at `SETTINGS.pads.x` (right edge), every `spacing` from `startZ` to `bossZ + endZOffset` (generation lives in `_build(bossZ)`).
- `update(dt, crowdCenter)`: sliding cursor skips pads behind the formation; a pad is collected immediately when it enters the squad-center hitbox (`SETTINGS.pads.squadRadius`, x/z) or comes within `TOUCH_RADIUS` of any soldier → `pad.collected = true` (one-shot guard), instance matrices written at scale 0 so the pad disappears instantly (no fade/pop animation) + `effects.pickupBurst()` (blue upward particles) + `crowd.addSoldiers(1)`. `reset()` restores all pads; `rebuild(bossZ)` disposes both InstancedMeshes (geometry/material/label map) then rebuilds + resets.

### projectiles.js — `ProjectileSystem(scene)`
- Pooled bullets travel −Z; `onHit(pos)` callback set by main.js; `maxDistance` despawn.
- `reset()`, `update(dt)`.

### settings.js — notable values
- `stage`: `bridgeLengthPerStage` 400, `enemyHpPerStage` 1, `waveSizePerStage` 0.5, `barrelHpPerStage` 0.6, `bossHpPerStage` 0.75, plus boss-variant factors (`twinTurretEngageFactor` 1.4, `twinTurretContactDamage` 2, `megaScaleFactor` 1.3, `megaContactIntervalFactor` 0.65, `megaDpsFactor` 1.25).
- `bridge`: width 12, `baseLength` 2000 (stage 1; +400 per stage via `bridgeLengthForStage`) + deckOvershoot 120, startZ 10, `dividerHalfWidth` 0.35 (lane keep-out around the center rail), `railInnerX` 0.23 (deck edge → outer railing inner face).
- `crowd`: startZ 0, speed 3.84 (40% slower march than original 6; fireRate/projectile speed untouched), initialSoldiers 1, maxSoldiers 48, fireRate 2.5/soldier, `soldierRadius` 0.26, `maxZStretch` 1.7; `model`: animated soldier glb settings — url `/models/character-soldier.glb`, weaponUrl `/models/weapon-shooter.glb`, `height` 1.35 (matches the enemy aliens), `walkClip`/`sprintClip` (fallback locomotion), `holdClip` `holding-right`, `shootClip` `holding-right-shoot`.
- `pads`: x 4.55 (right edge), spacing 7, startZ −16 (right in front of the player's start at z = 0 — collectable from the first seconds), endZOffset 80, `squadRadius` 2.6 (squad-center collection hitbox).
- `enemies`: hp 5, speed 0 (stationary carpet), `activeRange` 140 (simulation/hit-test window around the squad), clashRadius 0.75, waveLead 30; `model`: animated alien glb settings — url `/models/character-alien.glb`, `nearRange` 125 (|Δz| band served by the animated pool), `poolSize` 120 (bounded animated SkeletonUtils.clone wrappers), `height` 1.35 (matches primitive soldiers), `idleClip`/`walkClip`; `carpet`: blocks every 14 units from z −30 to `bossZ + 60`, 12 rows deep (near-continuous), x −5.4 → 3.4 (pad lane clear); `formation`: colSpacing 0.85, rowSpacing 1.05; `gaps`: Z breathing row every 4 rows, 1.7-wide lateral corridor cycled left → center → right per wave.
- `boss`: `baseZ` −1900 (stage 1; pushed back per stage via `bossZForStage`), hp 650 (2.5× buff), scale 4.2, engageRadius 4.0, dps 80, contactInterval 0.3, contactDamage 1, hudRange 55.
- `score`: enemyKill 10, barrel 5, boss 100.
- Squad stop line: `crowd.zLimit = layout.bossZ + engageRadius − 1.0` (stage 1: −1897), set in `startStage()`.

## 3. Coordinate System & Game States

- **Forward is −Z.** Squad starts at z = 0 and marches toward the boss at `layout.bossZ` (stage 1: −1900; −400 per additional stage).
- Deck spans z +10 → `bossZ − 210` (210 units of deck past the boss; stage length + `deckOvershoot`). Water plane follows `crowd.center.z`.
- X is lateral (bridge width 12; soldier centers are clamped to ±(width/2 − `railInnerX` − `soldierRadius`) against the outer railings, and inside divider sections the squad is locked to one side outside ±dividerHalfWidth; the formation squeezes/stretches to fit the active lane). Gates apply effects by side of x = 0.
- Y is up; deck top at y = 0; model soldiers fire from the animated rifle muzzle (world y ≈ 0.24–0.32 over the walk cycle — inside the bullet hit-test window), primitive fallback at `projectiles.muzzleY` 0.85.
- States: `start` (MENU — overlay + start button) → `playing` (RUNNING) → `victory` (WIN, boss defeated → "Next Stage" carries the squad into a longer, harder stage; "Restart Run" or game-over restart from stage 1) or `gameover` (LOSE, `soldiers.length === 0`). Simulation updates are gated on `playing && !paused` (P toggles pause with `#pause-overlay`); rendering/water/camera keep running in all states (water animation freezes while paused since `elapsed` stops accumulating).