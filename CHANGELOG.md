# Changelog

All notable changes to Bridge Crowd Shooter. Version is kept in sync between
`package.json` and `GAME_VERSION` in `src/settings.js`.

## [1.11.3]
- **God Mode preserves physical clash:** `godMode` only blocks player casualties (`loseSoldier`/`blastKill`/`remove`); contact push-out, `clashDrag`, and forward/lateral viscous slowdown run identically, and contacting enemies are no longer removed on melee in godMode so viscosity stays testable.
- **Super Soldiers collide physically:** elites now participate in `_resolveCrowdClash` with a 1.45-unit contact radius, heavy resistance (30% push-out) and 3.5x `clashDrag` weight, so the squad visibly rubs and slows against them.

## [1.11.2]
- **Dev God Mode (`0` in dev mode):** squad invulnerable to melee contact, barrel explosions, and boss hits (`Crowd.godMode` guards `loseSoldier`/`blastKill`/`remove`); `GOD` HUD badge while active; cleared on fresh run or leaving dev mode.
- **Randomized Super Soldier spawn (`1` in dev mode):** `x` randomized across the playable bridge width between rails, `z` randomized 12–34 units ahead of the squad (also used by the `+Super` touch badge).
- **README refactor:** clean project overview (Overview, Controls & Dev Mode, Tech Stack & Project Structure, Getting Started); release history moved solely to `CHANGELOG.md`.

## [1.11.1]
- **Heavier viscous drag:** `clash.maxDrag` 0.62→0.85, `perContact` 0.08→0.1; at max drag forward march drops to 18% and lateral disengagement to 25% of base speed.
- **Melee dead-zone fixed:** melee damage now uses distance to the nearest soldier with radius 1.05 (was squad-center `clashRadius` 0.75, below the 0.85 push-out), so contacting aliens tick squad health/soldiers rapidly.
- **Turn-to-target:** flank/rear enemies within 7 units get top priority for nearest outer-ring soldiers, yaw lerps at 28/s (vs 10/s), and bullets fire along the actual body-yaw muzzle direction only.

## [1.11.0]
- **Viscous crowd-vs-horde clash:** physical contact radius 0.85; soldiers shove contacting aliens outward/forward (heavy wedge parting, clamped inside rails/outside dividers); smoothed `clashDrag` (0→0.62) slows forward march to ~38% and lateral steering to ~45% in dense crowds; melee attrition escalates +40%..+85% with `clashDrag`.

## [1.10.4]
- **Moving alien packs no longer slide:** alien pool 28→48, nearRange 48→52; `_syncAlienModels` strictly prioritizes `enemy.moving === true` nearest-first and evicts farthest stationary pooled slots for movers.
- **Walk clip guaranteed on move start:** stale `_charging` cleared on assign/release; `_setAlienLocomotion` forces `play()`, `paused=false`, `timeScale=1` for moving pooled aliens.

## [1.10.3]
- **Divider-separated enemies stand still until reached:** when separated by an active center divider, enemies ahead of the squad (`enemy.z < squad.center.z - 1.0`) stand completely still facing +Z; only once the squad draws level (`enemy.z >= squad.center.z - 1.0`) do they pursue along -Z to clear the divider end.
- **Walk animation for every moving enemy:** `_syncAlienModels` prioritizes `enemy.moving === true` for the near SkinnedMesh pool and plays the walk/sprint clip whenever `moving` is true (head-on, divider pursuit, or chase from behind).
- **Tight post-clamping separation:** 3-iteration 2D separation (minDist 0.88) runs after all movement and divider/rail clamping, keyed on `enemy.moving`.

## [1.10.2]
- **Fix overtaken/divider enemies freezing:** behind margin >= 18 (`squad.z + 18`); enemies in `squad.z - 28 <= z <= squad.z + 14` always step with running animation — divider-separated enemies run forward along their own lane, overtaken enemies pursue from behind.
- **360° rear targeting:** perimeter range 22, all soldiers when count <= 8; candidate list includes trailing enemies up to `squad.z + 14`, prioritizing close flank/rear threats with full `atan2(dx, dz)` rotation.

## [1.10.1]
- **Fix near-squad enemy walk freeze:** enemies in the engagement band `squad.z - 28 <= z <= squad.z + 14` that are not divider-separated now always steer and advance toward the squad center (`_charging = true`, walk/sprint clip) until melee contact — no dead-zone stalls.
- **Red eyes strictly night-only:** far-tier `alienEyeInst`/`alienEyeGlowInst` matrices and near-pool `alien-eyes` overlays are now gated by `isNight && facingCamera`, so daytime aliens show only natural model eyes.
- **Pursuit capped at 0.85x squad speed, off-screen pursuit stopped:** `holdTheLine.chargeSpeed` 3.4 → 2.448 (0.85 × 2.88); pursuit and perimeter targeting stop once a trailing enemy passes `squad.z + 14`.

## [1.10.0]
- **Continuous forward march:** removed hold-the-line halt — squad always marches along -Z; enemies with `z >= squad.center.z - 28` pursue/converge on the squad center (divider-clamped, 2D separation), dealing 1-for-1 contact attrition.
- **360° perimeter targeting & tiered damage:** outer ring (`hypot(slot) >= formationRadius * 0.62`, or all when count ≤ 6) scans enemies within 24 units in all directions, distributes across distinct targets, smoothly rotates yaw toward the target and fires from the rifle muzzle along the exact aim vector at 1.45× damage; inner core keeps yaw π / -Z fire at 0.55×.

## [1.9.17]
- **Tighten eye-glow facing cull:** facing check raised from `Math.cos(enemy.yaw) > 0.05` to `> 0.28` (near pool, far-tier write, and far-tier cull) so eyes/night halos hide as soon as an alien turns sideways or away; eye-glow material explicitly `depthTest: true` and recycled pool eye/glow children reset to `visible = false`. Eye/glow face coordinates unchanged.
- **Elite shield/sword across full view range:** `elite.nearRange` raised to 135 (matching visible fog range) with `elite.poolSize: 8`, and `_syncEliteModels` now uses `elite.nearRange` instead of `model.nearRange` (48), so distant Super Soldiers render with shield and sword immediately.

## [1.9.16]
- **Hide alien eyes/glow when turned away:** near-pool red eyes gated by `Math.cos(enemy.yaw) > 0.05` (glow additionally night-only) and far-tier `alienEyeInst`/`alienEyeGlowInst` matrices written only for facing aliens via a dedicated `eyeCount`, preventing back-of-head bleed-through and saving mobile GPU fillrate. Eye/glow face coordinates unchanged.

## [1.9.15]
- **No clipping into stationary front rows:** post-movement 2D separation (3 iterations, minDist 0.85) now tests every moving enemy against all nearby alive enemies in the active window (moving + stationary) instead of only mover-vs-mover pairs. Movers overlapping a stationary enemy take the full push outward/back so they flow around the flanks; mover-vs-mover overlaps split 50/50. Results are clamped inside bridge rails and outside active dividers (abs(x) ≥ 0.5).

## [1.9.14]
- **Alien eyes/glow back on the face:** near-tier eyes and halo are parented to the head bone with the bind-pose bone→headMesh relative matrix (v1.9.13 identity placement dropped the head-mesh offset, doubling Y onto the top of the head); glow is now a child of the eye mesh in head-mesh space. Eyes sit at eye level (root y≈0.72, z≈+0.26 forward), never on top of the head or bleeding through the back. Far-tier eye/glow batches keep their baked bind-pose frame sharing the enemy yaw.

## [1.9.13]
- **Eye glow synced to head orientation:** near-tier red eyes and additive halo are now parented directly to the head bone (a child of a SkinnedMesh does not inherit skinning, which detached the halo), with `depthTest: true` and `FrontSide` materials so they never bleed through the head; far-tier `alienEyeInst`/`alienEyeGlowInst` share the exact `rotY` yaw local space of body/head.
- **Stronger alien separation:** 3-iteration 2D separation (minDist 0.90, spatial hash rebuilt each pass) as the last movement step after all pursuit/charge movement, clamped inside rails and outside active dividers.
- **Shorter single-sided dividers:** divider sections shortened from 19 to 12 units; waves overlapping a divider spawn on only one side (x < 0 or x > 0, never both).

## [1.9.12]
- **Proactive head-on charge & divider-corner clearance:** alive enemies within 28 units ahead (`squad.center.z - 28 <= enemy.z < squad.center.z - 2.0`) on open bridge (no divider at enemy or squad) now steer laterally toward `squad.center.x` and charge forward (+Z, facing `atan2(dx, dz)`) head-on; enemies beyond 28 remain stationary at spawn. Opposite-lane enemies are treated as separated whenever `inDividerSection(enemy.z, 1.0)` or `inDividerSection(squad.center.z, 0.5)`, so they run cleanly past the divider corner before cutting across and the squad never stalls at the divider tip. 2-pass 2D separation (minDist 0.75) now covers all moving enemies.

## [1.9.11]
- **Strict 3-rule enemy hold/pursuit state machine:** enemies ahead of the squad (`z < squad.center.z - 2.0`) now stand still at spawn facing +Z and never flee; at/past the line, divider-separated enemies (`inDividerSection(z)` + opposite sign of x) run forward (-Z at chaseSpeed, `abs(x) >= 0.5`, yaw = π) without halting the squad until they exit the divider, then charge the squad center (`atan2(dx, dz)`) which halts the squad; 2-pass separation (minDist 0.75) runs only among Rule-2 moving enemies, clamped inside rails and outside active dividers.

## [1.9.10]
- **Wall-slide past divider ends & separate all pursuing aliens:** whenever an enemy would cross x = 0 while `inDividerSection(enemy.z, 0.8)` is still true, it now wall-slides forward (-Z) at full pursuit speed until ≥0.8 units past the divider tip instead of getting stuck clamped at ±0.45; the hold-the-line check likewise ignores any enemy still clamped on the opposite side of a divider. The 2D separation pass now runs after all movement for every active non-elite enemy (minDist 0.78, 2 iterations) so pursuing aliens spread along X/Z instead of overlapping.

## [1.9.9]
- **Divider-tip clearance, forward facing & separation:** `inDividerSection(z, margin = 0.9)` pads divider ends by 0.9 units, so pursuing enemies keep running forward (-Z) until 0.9 units clear of the divider tip before steering across x = 0, and the squad keeps marching until they clear. Moving enemies face their velocity (`atan2(vx, vz)`, toward the squad when stationary), and moving/pursuing enemies get 2D separation (minDist 0.72, clamped inside rails and outside dividers) so they run side-by-side instead of clipping.

## [1.9.8]
- **Divider-separated pursuit & post-divider ambush:** hold-the-line ignores enemies separated from the squad by a center divider wall (both in a divider section, opposite sides of x = 0), so the squad no longer stalls beside a wall. A separated straggler instead runs forward (-Z) along its own lane, clamped away from x = 0, playing its running animation; once it clears the divider end it steers laterally across the open bridge toward the squad center to attack.

## [1.9.7]
- **Point-blank squad friendly-fire:** barrel explosions now only damage player soldiers within `squadDangerRadius` 2.2 units of the barrel center (or direct contact); the large 9-unit 5× `blastRadius` / 25 damage is retained for enemies and the boss, so shooting barrels from a safe distance wipes alien clusters without killing the squad.

## [1.9.6]
- **Separate fallen soldiers:** dying soldiers fall radially outward from the squad center (yaw from fall direction) with 2D separation (minDist 0.65, clamped inside bridge rails) so bodies never clip/stack.
- **Blast knockback:** barrel explosions (`blastKill`) impart radial knockback velocity plus an upward `vy` arc before landing; contact detonations and shot barrels both scatter nearby soldiers.
- **Short divider islands:** divider sections shortened from 40 to 19 units with 16–35 unit open gaps, so counter-marching enemies wrap around quickly instead of lane-softlocking.

## [1.9.5]
- **Freeze fallen soldiers:** `_spawnDeath` calls `mixer.stopAllAction()` and sets `timeScale = 0`; `updateDying` no longer updates the mixer, so collapsed soldiers lie completely still (procedural collapse only).
- **Divider barrier for enemies:** charging enemies inside a divider Z-zone (`inDividerSection(e.z)` or `nextZ`) are clamped to their starting lane (`x <= -0.45` left, `x >= 0.45` right) and cannot cross x = 0.

## [1.9.4]
- **Unclip Moon/Sun halo:** Moon y 18→23, Sun y 26→31 (initial + per-frame anchor); halo `depthWrite: false` (already) plus `renderOrder` 1/2 so disc/halo draw in front of the far water plane.
- **Fallen soldiers rest on deck:** `updateDying` lifts `position.y` 0→0.30 during the collapse and keeps settled bodies visible through the Game Over pause until `reset()`.
- **5x barrel blast:** new AoE `applyBlast` — 25 damage (linear falloff), radius 9 (~1.8x), 50-particle fireball, camera shake 0.8–1.0; applies to bullet-destroyed and contact detonations.

## [1.9.3]
- **Lower sky discs:** Moon y 34→18, Sun y 42→26 (initial + per-frame anchor) so both sit fully above the horizon without top-edge clipping.
- **Dramatic soldier fall:** deaths keep the mesh in-scene, play a die/fall clip if present, otherwise collapse `rotation.x` to `-Math.PI/2` over ~0.55s (rifle tilts with the root) before hiding.
- **Wipeout pause:** squad reaching 0 enters a 1.4s `dying` state — movement/shooting halted, camera steady, `playGameOver()` at entry — then the Game Over overlay shows.

## [1.9.2]
- **Moon/Sun far clipping:** discs anchored at `camera.position.z - 210` (inside `camera.far` = 320, `frustumCulled = false`, `fog: false`) and re-anchored to the camera after smoothing each frame, so lateral steering/yaw no longer pushes them past the far plane; starfield radius reduced to 200.

## [1.9.1]
- **Sky anchor:** Moon follows camera X and Z every frame (frustumCulled=false); new DaySky sun disc/halo in day mode with a shimmering golden-white sun reflection path on the water.
- **Barrel contact:** intact barrels detonate on squad contact (explosion FX, camera shake, playExplosion(0), -2 soldiers, game over at 0).

## [1.9.0]
- **Hold-the-Line cleanup:** squad halts while a front-line enemy remains
  within `holdTheLine.frontOffset` (steering/auto-fire continue); enemies
  within `chargeRange` charge the squad at `chargeSpeed` (walk animation +
  near-pool priority). Pacing 25% slower (`crowd.speed` 2.88), bridge halved
  (1000 base, +200/stage, boss −950). Early waves ramped from 0.55 density
  and left flank thinned to 0.5 in the first quarter. SkinnedMesh soldiers,
  rifles, Super Soldiers, Boss, SFX and water shader preserved.

## [1.8.1]
- **Perf:** Z-sorted active-window queries — `getActiveEnemyRange()` binary-searches
  the non-increasing-Z enemy array so `enemyCombat.update()`/`hitTest()`,
  `_syncAlienModels()` and `_syncEliteModels()` scan only the fog/active window
  (~200–400 records) instead of ~15,000 × 4 per frame; elite 3x Super Soldier
  views are a reusable pool of 6 (nearest-first, recycled hidden) instead of
  clone-per-elite; gates and barrels/pickups are fog-distance culled
  (`visible = false` beyond `SETTINGS.sky.fogFar`); alien near tier tightened
  to `poolSize: 28` / `nearRange: 48`. SkinnedMesh soldiers/animations, rifles,
  shields/swords, Boss, glowing red eyes and water shader preserved.

## [1.8.0]
- **Perf:** bridge deck is one `InstancedMesh` (was ~106 meshes) and all 220
  projectiles are one `InstancedMesh` (inactive slots zero-scale); rifle
  static sub-geometries merged into one geometry per material and only the
  main soldier `SkinnedMesh` casts a shadow (walk/sprint + arm-right rifle
  preserved); removed the redundant `_syncAlienEyeInstances` copy pass (eye/
  glow batches written in lockstep by `_writeAlienMatrix`, flushed via
  `_matrixDirty`); camera `far` tightened to `fogFar + 40` (~300); deduped
  `_inDividerSection` into `utils.inDividerSection`. No file paths or public
  APIs changed.

## [1.7.4]
- **Fix:** removed the `floor()` cell-hash sparkle (blocky daytime pixels) and
  replaced the fragment ripple field with domain-warped, non-repeating ridged
  waves at non-orthogonal angles (0.35/1.15/2.05/2.85 rad) — smooth flowing
  crests, subtle silver-blue moonlight glints at night, golden-turquoise sun
  glints by day. Deep-azure daytime horizon: sky zenith `#1e78c8`, horizon and
  fog `#3a9bdc` (water fades via native fog to the same color) — no whitish band.

## [1.7.3]
- **Fix:** scaled water wave frequencies by 2.2x (0.21/0.33/0.55/0.90 →
  0.462/0.726/1.21/1.98) in the vertex displacement, analytic normals and
  fragment ripple field for a medium coastal swell instead of broad waves,
  and softened crest highlight contrast in both day and night modes.

## [1.7.2]
- **Fix:** replaced the parallel "plastic" water stripes (`sin(z)` bands at
  night, near-invisible by day) with organic multi-directional ripples — the
  water shader now combines four intersecting diagonal wave octaves (unique
  angles, frequencies and speeds along `uTime`) shared by the vertex
  displacement, analytic normals and per-pixel ripple shading.
- **Fix (night):** wave contrast is now subtle and natural — soft dark-navy
  ripples with gentle broken silver-blue moonlight glints along the Moon's
  path instead of harsh white stripes.
- **Fix (day):** ripples are clearly visible — rich cerulean/turquoise wave
  troughs against brighter sunlit crests, crisp golden-white sun sparkles and
  animated shoreline foam along both sides of the bridge.
- **Fix:** the "white milk" daytime horizon is gone — the sky/horizon palette
  is now a natural sunny coastal azure (`#4fa8e8` overhead → `#9cd6f7` at the
  horizon) with `scene.fog.color` matched to the horizon so the distant ocean
  and bridge blend into a crisp blue sea horizon.

## [1.7.1]
- **Fix:** restored the water plane, which was completely invisible in
  v1.7.0 — the `onBeforeCompile` patch replaced `#include <begin_vertex>`
  (which defines `transformed`) while three.js's later `<project_vertex>`
  chunk still referenced it, so the patched shader failed to compile and the
  mesh silently stopped rendering.
- **Fix:** `src/waterFx.js` is now a clean, self-contained
  `THREE.ShaderMaterial` (`fog: true`, `side: DoubleSide`, opaque) with
  native fog chunks instead of fragile string replacements — zero risk of
  shader compile failure. The plane spans 1200 × 4000 at y = -1.6 below the
  deck and tracks the player's Z every frame.
- **Feature:** richer water shader — day: turquoise ocean (#1a8fb8 →
  #29b6d8), multi-wave ripples, bright white bridge-edge foam, golden-white
  sun sparkles on the crests; night: midnight-navy water (#061024), a
  shimmering silver-blue moonlight path toward the Moon, a subtle crimson
  glint near the bridge, all blending smoothly into the horizon fog.

## [1.7.0]
- **Feature:** zero-cost procedural water — new `src/waterFx.js` patches the
  water `MeshStandardMaterial` via `onBeforeCompile` (no Reflector, no render
  targets): GPU dual-sine wave displacement with analytic normals, turquoise
  shallows near the bridge, drifting foam lines along both bridge edges,
  twinkling specular glints (golden-white sun by day, silver-blue moon by
  night) and a shimmering moonlight reflection path. The old CPU per-vertex
  wave loop in `bridge.js` is gone entirely.
- **Feature:** night sky upgrades — new `src/nightSky.js` adds a glowing
  crescent moon low on the horizon (offset left of the bridge) with an
  additive halo and a 420-point `THREE.Points` starfield in the upper sky;
  both hidden in day mode, toggled instantly by theme swaps.
- **Feature:** theme presets (`src/theme.js`) carry a `water.night` flag;
  `Bridge.applyTheme` flips the water `uNight` uniform, syncs the water
  shader's manual fog uniforms with `scene.fog`, and shows/hides the
  moon + stars — day/night/system switches are instant.
- **Chore:** version bump to 1.7.0 (`package.json` + `GAME_VERSION`).

## [1.6.2]
- **Feature:** distance-based volume attenuation — new `distanceGain(distance,
  maxDist = 110)` helper in `src/sfx.js` (full gain at ≤8 world units, smooth
  quadratic falloff to a 0.08 floor). `playExplosion(distance)` now gets a
  ~3x close-range boost (clamped before the master compressor) scaled by
  `distanceGain(distance, 120)`; `barrels.js` passes the barrel↔squad Z
  separation so blasts far down the bridge fade out naturally.
- **Feature:** `playEnemyDie(distance)` — regular enemy deaths play
  `die01.ogg` with rich variation (playbackRate 0.85–1.20, subtle stereo pan
  jitter, 60 ms cooldown so crowd kills never turn into audio mud) multiplied
  by `distanceGain(distance, 100)`; wired into bullet kills and clash deaths
  in `enemyCombat.js`.
- **Feature:** riot-shield ricochets now play `impact01.ogg`
  (playbackRate 0.92–1.15, 55 ms cooldown) instead of the synthesized ping;
  both new samples join the `sfxSamples.js` bank and decode on first gesture.
- **Chore:** pickup/gate voices (`playPickup`, `playGate`, streak tracker)
  split into a new `src/sfxPickups.js` module to keep `sfx.js` under the
  220-line module budget; `sfx.js` exports `ready` / `masterBus` / `vary` so
  the split shares one audio graph.

## [1.6.1]
- **Feature:** integrate real .ogg samples (`public/sfx/`) via a new
  `src/sfxSamples.js` bank — fetched and decoded into Web Audio AudioBuffers
  on the first user gesture. `playShoot()` plays `shoot01.ogg` with heavy
  per-shot variation (playbackRate 0.86–1.16, gain ±20 %, stereo pan
  −0.25…+0.25, 75 ms cooldown) so rapid squad fire never loops mechanically.
- **Feature:** `playFootstep()` — subtle rhythmic running footsteps
  (`footstep_01.ogg`) triggered from the `crowd.js` update loop while the
  squad marches (gain 0.08–0.12, playbackRate 0.80–1.25, random pan, 120 ms
  cooldown), quiet in the background under the gunshots.
- **Feature:** `playPickup()` and positive `playGate(true)` randomly pick
  between `pickup01.ogg` / `pickup02.ogg` with slight pitch escalation on
  rapid +1 pad streaks; `playExplosion()` plays `explosion01.ogg`
  (playbackRate 0.88–1.08). Clean synthesized fallbacks remain for events
  without samples yet (shield ricochet, red gate, sword slash).

## [1.6.0]
- **Feature:** procedural Web Audio API sound engine (`src/sfx.js`) — no audio
  assets; every SFX is synthesized live (oscillators + a shared white-noise
  buffer) through a master gain into a `DynamicsCompressorNode` limiter.
  Nine sounds: rifle shot (55 ms throttle), +1 pad / upgrade pickup blip,
  gate chime vs. negative buzz, riot-shield ping, barrel knock, barrel
  explosion, elite sword whoosh, stage-clear arpeggio and game-over fall.
  The `AudioContext` is created lazily and unlocked on the first user gesture
  (iOS Safari autoplay policy); per-sound cooldowns and ±12 % pitch jitter
  keep volleys from phasing.
- **Feature:** mute toggle — 🔊/🔇 button in the theme-switcher group
  (`#mute-btn`) plus the `M` key; state persists in `localStorage`
  (`bcs-muted`).
- **Hooks:** `crowd.js` (shoot), `pads.js` + `barrels.js` (pickups),
  `gates.js` (± panels), `barrels.js` (hit / explosion), `enemyCombat.js`
  (shield ping, sword whoosh), `main.js` (stage clear, game over).

## [1.5.1]
- **Fix:** distant alien eyes (and the whole far-tier carpet) no longer
  vanish as the player advances — Three.js frustum-culls an InstancedMesh by
  its initial origin boundingSphere, so `frustumCulled = false` is now set on
  all four far-tier batches (body, head, eyes, eyeGlow halo) in
  `enemyAliens.js`; the eye/halo batches keep copying the exact farCount
  matrices, mirroring `.count` and flagging `instanceMatrix.needsUpdate`
  every frame at night (`_syncAlienEyeInstances`).
- **Perf:** trimmed the near alien SkinnedMesh pool 120 → 40 and
  `model.nearRange` 125 → 60 in `src/settings.js` — draw calls drop from
  ~777 to ~250 and triangles to ~250k while all nearby aliens remain fully
  animated.

## [1.5.0]
- **Perf:** fog-line culling for the far-tier instanced alien batches.
  `enemyAliens.js` gains `_cullFarTier(squadZ)` (step 4 of `_syncAlienModels`,
  before `_syncAlienEyeInstances`): every frame it rebuilds the dense instance
  array from the living, non-pooled, non-debug, non-`_eliteShown` enemies
  inside `[squadZ - fogCullAhead, squadZ + fogCullBehind]`
  (`SETTINGS.enemies.fogCullAhead = 160`, `fogCullBehind = 15`), reassigns
  `e.index` to compact slots and shrinks `.count` on the body/head/eye/eyeGlow
  batches — distant enemies hidden by the fog now cost zero vertex work.
  `_hideEnemy` (alien mixin) zeroes both tiers; the dead `_farIndex` cursor,
  `_clearEnemyRefs()` and the duplicate instancing `_hideEnemy` are removed;
  the stale-index `_writeEnemyMatrix` on elite band exit is gone (culling
  re-includes the elite next frame). Debug elites carry `_debug: true` so
  compaction never steals their reserved slots.
- **Perf:** adaptive renderer settings for mobile & weak GPUs (`main.js`):
  `powerPreference: 'high-performance'`, DPR capped at 1.5 (1.25 on touch),
  `PCFShadowMap` instead of `PCFSoftShadowMap`, and on touch devices or CPUs
  with <= 4 cores shadows are disabled entirely with a 1024² sun shadow map.
- **Feature:** touch-tappable top HUD — tap STAGE to pause, SCORE/SQUAD to
  toggle the readout, the version label to toggle dev mode, and a new
  debug-only `+Super` badge spawns a Super Soldier (mirrors the P/F/G keys
  via shared `togglePause`/`toggleFps`/`toggleDebug`). The FPS overlay now
  also shows `renderer.info.render` Calls and Tris on the 0.25 s throttle.

## [1.4.2]
- **Perf:** replaced the GPU-heavy `UnrealBloomPass` night-mode post-processing
  chain with a lightweight additive halo glow on the alien eyes. `src/main.js`
  no longer builds an `EffectComposer`/`RenderPass`/`UnrealBloomPass`/
  `OutputPass` and renders with a plain `renderer.render(scene, camera)` for
  both day and night — no more fan-spinning at 120 FPS and no harsh threshold
  snap. `src/enemies/enemyEyes.js` now exports a shared radial-gradient
  `CanvasTexture` halo (`makeEyeGlowMaterial` / `getEyeGlowMaterial`, additive
  blending, `depthWrite: false`, `toneMapped: false`) plus a shared halo plane
  sized from the eye-band bounding box; `attachAlienEyes` parents a
  `alien-eyes-glow` child mesh to the eye overlay so the existing `setNight()`
  traverse toggles it automatically. FAR tier: new `alienEyeGlowInst`
  InstancedMesh sharing the eye instance matrices (synced in
  `_writeAlienMatrix`/`_syncAlienEyeInstances`, hidden in `_hideEnemy`,
  disposed with the batch). Boss: per-build additive glow planes so
  `_disposeBoss` frees them. Eye materials revert from HDR
  `Color(4.6/4.0, 0.08, 0.08)` to plain `0xff1e1e` (`toneMapped: false`).
  New settings `enemies.nightEyeGlowOpacity` (0.55) and
  `enemies.nightEyeGlowScale` (2.5).

## [1.4.1]
- **Fix:** night-mode eye bloom never actually glowed — the default
  `EffectComposer` render target is `UnsignedByteType`, which clamps HDR
  colors > 1.0 before `UnrealBloomPass` sees them. `src/main.js` now builds
  the composer on a `THREE.WebGLRenderTarget` with `type:
  THREE.HalfFloatType` and `samples: 4` (MSAA), sets the composer pixel
  ratio/size, and tunes `UnrealBloomPass` to strength 0.85 / radius 0.5 /
  threshold 1.05 with `OutputPass` last in the chain (tone mapping happens
  after bloom, never before). The alien eye materials
  (`enemyModels.js` shared material + `enemyBoss.js` boss eyes) are set to
  HDR `new THREE.Color(4.0, 0.08, 0.08)` with `toneMapped: false`, so only
  the red eyes exceed the threshold and emit a clear red neon glow at night.

## [1.4.0]
- **Feature:** selective HDR bloom in night mode — `src/main.js` now wires an
  `EffectComposer` (RenderPass → `UnrealBloomPass` threshold 1.05, strength
  0.65, radius 0.45 → OutputPass) and renders through it only when the
  resolved theme is night; day mode keeps the plain `renderer.render` path so
  daytime sharpness and MSAA stay untouched. The alien eye materials
  (`enemyModels.js` shared material + `enemyBoss.js` boss eyes) moved from
  0xff1a1a to HDR `new THREE.Color(3.5, 0.12, 0.12)` with `toneMapped:
  false`, so only the eyes exceed the 1.05 threshold and emit a soft red
  neon halo in the dark without blooming the bridge or sky.

## [1.3.5]
- **Fix:** distant instanced alien eyes (image_uZOW1k.png) no longer drift
  or float after an alien dies or switches to the near SkinnedMesh pool —
  the far-tier eye batch is now a strict 1:1 copy of the body batch every
  frame: instance matrices are copied verbatim (`getMatrixAt` →
  `setMatrixAt`, including the zero-scale matrices written for dead/pooled
  slots), `.count` is mirrored, and the eye `instanceMatrix` buffer is
  flagged for upload (the shared dirty flush only flagged body/head, so the
  GPU kept stale eye transforms).

## [1.3.4]
- **Fix:** parallax drift when viewing alien eyes from an angle — the eye
  overlay's `EYE_LIFT` was reduced from 0.004 to 0.0002 (flush against the
  face plane) and the glowing red `MeshBasicMaterial` now uses
  `polygonOffset: true`, `polygonOffsetFactor: -2`, `polygonOffsetUnits: -2`,
  so WebGL renders the eyes cleanly on top of the face with zero z-fighting
  and zero parallax shift at any viewing angle (most visible on distant
  InstancedMesh rows).

## [1.3.3]
- **Fix:** slight eye drift during the head idle animation — the near-tier
  eye overlay is now extracted with its `skinIndex`/`skinWeight` vertex
  attributes and instantiated as a `THREE.SkinnedMesh` bound to
  `headMesh.skeleton` with `headMesh.bindMatrix`, so the glowing red eyes
  follow the head bone's idle sway with zero drift.

## [1.3.2]
- **Fix:** alien eye sync in system dark mode — the ThemeManager callback in
  `src/main.js` checked `mode === 'night'`, which is false when the default
  `'system'` mode resolves to dark, so `setNight(true)` never fired on
  startup. It now checks the resolved theme (`resolved === 'night'`), so the
  glowing red eyes light up immediately in dark OS mode.
- **Fix:** the `'alien-eyes'` overlay is now attached directly to the cloned
  alien root group instead of the `'head'` bone — parenting to the bone
  applied the head-bone transform on top of the head-mesh→bone relation
  matrix, duplicating the +0.52 Y offset. The shared eye material is forced
  to `THREE.DoubleSide` so the flat fans render from both sides.
- **Chore:** removed the leftover `inspect-glb.mjs` inspection script.

## [1.3.1]
- **Fix:** alien eyes now actually glow red in night mode — `src/enemies/
  enemyEyes.js` walked the raw position buffer of `head-mesh` as if it were
  non-indexed, but `character-alien.glb`'s head-mesh is an **indexed**
  geometry, so the eye-triangle filter matched nothing and the overlay was
  never built (eyes stayed yellow). The extractor now walks the index buffer
  (with a non-indexed fallback), adds an x ∈ [−0.11, 0.11] bound alongside
  the z/y filters, and guards `position.count > 0`.
- **Fix:** eye overlay +Z lift raised 0.0015 → 0.004 (unscaled model space)
  so the red fans sit cleanly in front of the yellow head surface with no
  z-fighting or face occlusion.

## [1.3.0]
- **Feature:** day/night theme system — `src/theme.js` (`THEME_PRESETS`,
  `ThemeManager`) with day/night/system modes (persisted in `localStorage`
  `bcs-theme`, live `prefers-color-scheme` follow), a top-HUD theme switcher,
  and `Bridge.applyTheme(preset)` swapping the sky gradient + fog.
- **Feature:** glowing red alien eyes in night mode — `src/enemies/
  enemyEyes.js` extracts the alien's baked eye-fan triangles into a
  `MeshBasicMaterial` overlay (0xff1a1a, `toneMapped: false`) bound to the
  head bone for near-tier pool clones and elites (two sphere meshes for the
  boss), plus a third far-tier `InstancedMesh` batch sharing the head
  matrices; `EnemyManager.setNight()` toggles every overlay and is wired to
  the ThemeManager callback in `main.js`.
- **Docs:** compressed `ARCHITECTURE.md` to a <4 KB quick reference;
  `.clinerules` caps `CHANGELOG.md` reads at the top 15 lines.

## [1.2.0]
- **Feature:** Super Soldier 3x sword + animated two-strike melee attack. Each
  elite now carries a 3x-scaled sword (`elite.swordScale` 3, `/models/
  weapon-sword.glb` — grip at the origin, blade along +Y, ~0.448 units tall)
  parented to its `arm-right` bone at the hand (`(-0.284, 0, 0.03)` in bone
  space, where the T-pose arm geometry ends), with the local scale compensating
  for the 3x body so the sword stays proportional. Unlike the shield (root-space
  parented because the Blender-exported bone axes are twisted), the sword rides
  the bone directly, so it sweeps with the swing for free.
- **Feature:** animated melee state machine replaces the elite contact trade.
  `_updateEliteSwing` (`src/enemies/enemyCombat.js`) runs idle → windup →
  slash → recover: when the squad closes within `elite.meleeRange` (3.5) the
  elite raises its sword (windup, `swingWindup` 0.45s), swings it down/forward
  (slash, `swingSlash` 0.25s — the strike lands at the end of the phase),
  recovers (`swingRecover` 0.35s), then immediately winds up strike 2. Strike 1
  removes `strikeFractions[0]` (50%) of the squad; strike 2 removes
  `strikeFractions[1]` (100% of what remains) → game over via the existing
  `soldiers.length === 0` check. Each strike bursts impact particles at the
  squad's leading edge (`crowd.center`). The elite itself is only removed by
  bullets, never by contact.
- **Feature:** swing arm animation. `_poseEliteArms(view, e)` now drives the
  right arm through `eliteSwingArmRotation` (smoothstep-interpolated
  `SWING_POSE_REST/WINDUP/SLASH` Eulers) while the swing is active, so the
  sword sweeps overhead → down/forward toward the squad; the shield bob and the
  left-arm tuck are unchanged. Idle (or no swing yet) keeps the bind-identity
  rest pose (arm out to the side, blade straight up).
- **Change:** `swordState`/`swordReady` loader added to `enemyModels.js`
  (loaded once at startup; on failure the elites simply fight swordless).
  `enemyHordes.js` attaches swords to already-built elite views once the glb
  resolves; `enemyElites.js` `_buildEliteView`/`_attachSword` build the view and
  mount the sword (falling back to the wrap-space shield mount if the bone is
  missing).

## [1.1.11]
- **Fix:** Super Soldier shield pushed forward in front of the hand. The
  root-space shield mount moved from `z = 0.32` to `z = 1.58`
  (`SHIELD_Z` in `src/enemies/enemyElites.js`), so the slab now sits
  cleanly in front of the outstretched left hand — the posed arm reaches
  ~0.5 forward, and the old 0.32 mount let the hand poke through the front
  of the shield. The hand now stays tucked fully behind the slab. Height
  (`SHIELD_Y = 0.28`), rotation and the vertical bob are unchanged.

## [1.1.10]
- **Fix:** Super Soldier shield mount. The riot shield is now attached to the
  Super Soldier's root group (`view.wrap`) — NOT inside the bone hierarchy —
  and placed cleanly in root space at `(0, 0.28, 0.32)` with rotation
  `(0, 0, 0)`, facing +Z toward the player: in front of the lower
  chest/belly below the chin, never covering the eyes/mouth. Attaching the
  shield directly as a child of the `arm-left` bone failed because the
  Blender-exported bone local axes are twisted, sending the shield behind
  his back; root-space placement is deterministic and immune to bone-axis
  twists. A gentle vertical bob (`0.28 + sin(time * 3) * 0.02`) sways the
  slab.
- **Fix:** arm poses without T-pose. Elites no longer get an AnimationMixer
  (the glb's idle clip flailed both arm bones every frame, dragging the
  shield and resetting the pose). The glb's bind pose is a T-pose (identity
  bone rest rotations, arm geometry along ±X), so `_poseEliteArms` rotates
  both arms out of it with clean Euler angles: `arm-right` stays completely
  still at `rotation.set(0, 0, 0)` hanging down at his right side, while
  `arm-left` swings forward + inward (Z −70°, X −20°) so his left hand
  tucks behind the shield instead of sticking out sideways, its subtle
  forward swing synced with the shield bob.
- **Change:** removed the temporary `puppeteer-core` devDependency added
  during debugging; the `0`-key debug spawn position is restored to its
  committed values.

## [1.1.9]
- **Fix:** Super Soldier arm animation locked. The idle clip in
  `character-alien.glb` overrides both arm bones every frame (the arms flap
  sideways), so the mixer's output is now explicitly overwritten after every
  `mixer.update(dt)` (`_poseEliteArms`): `arm-left` points forward and
  slightly inward behind the shield (rotation ≈ `(-0.9, 0.25, -0.2)`, hand
  hidden at the shield's back center) with a subtle `sin(time * 2.5) * 0.05`
  pitch bob so the shield sways naturally with the arm, while `arm-right`
  stays completely still at the side.
- **Change:** the riot shield is now attached to `arm-left` (was `arm-right`
  in v1.1.8) at local position `(0, -0.05, 0.22)` in front of the chest
  below the mouth, rotation locked upright; the v1.1.8 per-frame world-matrix
  re-solve (`_poseEliteShield`) is removed — the shield simply rides the
  posed arm bone.

## [1.1.8]
- **Fix:** Super Soldier shield mount. The riot shield is now attached to the
  bent `arm-right` bone (the arm the idle clip already holds forward) instead
  of `arm-left`, its top edge sits below the chin/mouth so the elite's entire
  face stays clearly visible, and the slab is pushed further forward (+Z in
  model space) for clear torso-to-shield gap (`_attachShield`). Facing is
  unchanged — the elite and shield still face the player.
- **Fix:** `arm-left` no longer sticks out empty to the side. The v1.1.7
  forward-swing override is removed; the left arm hangs relaxed at the side
  in its natural idle pose (`_poseEliteShield`).

## [1.1.7]
- **Fix:** Super Soldier shield position. The riot shield sat too high
  (covering the elite's eyes/face) and flush against the chest. Its top edge
  now sits at shoulder/chin height (face clearly visible) and the slab is
  pushed further forward in front of the torso for a clear body-to-shield
  gap (`_attachShield`).
- **Fix:** arm-left grip. `character-alien.glb` has a single-bone arm-left
  (no elbow joint), so the whole arm is swung forward and tucked inward
  (rotation `(-1.2, 0.2, -0.1)`, replacing `(-0.8, 0, -0.35)`) toward the
  back center of the shield — the hand sits hidden behind the slab holding
  it up. The pose is applied on spawn and re-applied after every
  `mixer.update(dt)` so the idle clip can never reset it (`_poseEliteShield`).

## [1.1.6]
- **Fix:** missing imports left over from the v1.1.5 `enemies.js` split caused
  two startup `ReferenceError`s in the browser console: `ENEMY_BODY_GEO` (plus
  `ENEMY_HEAD_GEO` / `ENEMY_SPIKE_GEO`) was used in `enemyBoss.js` without being
  imported, breaking `_buildBoss()`; `DEBUG_CAPACITY` was used in
  `enemyAliens.js` without being imported, breaking `_createAlienInstancedMeshes()`
  (the far-tier alien batches never rendered). Both constants are now imported
  from `enemyModels.js`, the shared-resources module.

## [1.1.5]
- **Fix:** elite Super Soldier shield pose. The idle animation clip overwrites
  the `arm-left` bone every frame, so the shield (parented to that bone) drifted
  out of the elite's hand. The shield is now parented with
  `matrixAutoUpdate = false` and its local matrix re-solved every frame after
  `mixer.update(dt)` (`_poseEliteShield`), with the arm posed at
  (-0.8, 0, -0.35) so the slab reads in front of the chest.
- **Fix:** red (−N) gates no longer appear to *add* soldiers. Both gate panels
  used to apply on pass-through, so a squad locked in one lane netted the wrong
  side's delta (e.g. +5/−3 → +2 without touching the blue panel). Now only the
  panel on the squad's side of the centerline applies (`x < 0` = left, matching
  `Crowd.countSide`).
- **Change:** split the ~1400-line `src/enemies.js` monolith into `src/enemies/`
  modules, all under the 250-line target: `barrels.js` (BarrelManager + upgrade
  pickups), `enemyModels.js` (shared geos/mats, alien + shield glb loads,
  scratch objects), `enemyHordes.js` (EnemyManager core: waves, spawning,
  reset/rebuild), `enemyInstancing.js`, `enemyAliens.js`, `enemyElites.js`,
  `enemyCombat.js`, `enemyBoss.js` (prototype mixins) and `index.js` (public
  barrel — `main.js` import surface unchanged).

## [1.1.4]
- **Fix:** red (−N) gate panels no longer subtract the soldiers a paired green
  (+N) pad just added on the same gate. `Crowd.setCount()` now places every
  soldier on its formation slot immediately — previously new soldiers sat at
  the world origin until the next `update()`, and x = 0 classifies as *right*
  side, so a `sub` panel subtracted the freshly added soldiers instead of the
  real right-side ones. `removeSide()` also removes oldest-first now, so it
  can never eat the newest additions.
- **Feature:** Super Soldier riot shields are gripped at 1.25x scale
  (`elite.shieldScale`) on the `arm-left` bone, with a slight backward lean so
  the 3x elite reads as holding the slab in front of its torso.
- **Feature:** frontal shield armor — bullets landing on the elite's facing
  hemisphere are deflected by the shield and deal only
  `elite.damageMultiplier` (0.3) damage with metallic ricochet sparks;
  flank/rear hits bypass the shield and deal full damage.
- **Change:** Super Soldier HP retuned to offset the shield —
  `elite.hpFactor` 9 → 7 (a stage-1 elite has 35 HP instead of 45; frontal
  fire still needs ~117 bullets, flank fire ~35).

## [1.1.3]
- **Fix:** Super Soldier riot shields are halved (`elite.shieldHeight` 3.85 →
  1.925 world units) and re-anchored. The shield glb's origin sits at its
  bottom edge, so v1.1.1's chest-height placement actually spanned y 2.0 → 5.9
  — towering over the 3x head and covering the face. The shield is now centered
  on the torso (origin dropped by half the scaled geometry height, pulled in to
  z 0.85) and covers the chest without blocking the head.
- **Fix:** no more "ghost soldier" on top of the player at run start. three.js
  initializes every `InstancedMesh` instance matrix to the identity, so the 32
  instance slots reserved beyond the carpet for debug spawns (`DEBUG_CAPACITY`,
  `_debugSlotBase`) rendered full-size alien models stacked at the world origin
  until `spawnDebugElite` claimed them. Both instanced batches (primitive +
  alien) now zero the reserved slots at creation (scale-0 matrices, the same
  trick `_hideEnemy` uses), covering init, `reset()` and `rebuild()`.
- **Change:** Super Soldiers are 3x tougher — `elite.hpFactor` 3 → 9 (9x base
  HP; a stage-1 elite now takes 45 bullets instead of 15).
- **Change:** strict start safe zone — `enemies.startSafeRadius` (30): no
  carpet enemy may spawn within 30 Z units of the player's start position
  (`crowd.startZ`), enforced in `_spawnAllEnemies()` as defense in depth (the
  carpet already started at z −60).

## [1.1.2]
- **Fix:** Super Soldiers actually spawn now. v1.1.1 spliced the chosen elite
  out of its wave's formation but never committed it to the enemy list, so the
  elite was silently dropped and ZERO Super Soldiers appeared even though the
  spawn gate fired. The elite is now added to the horde with its instance slot.
- **Change:** deterministic elite cadence replaces the per-wave RNG roll —
  past `elite.firstEliteProgress` (25% of the bridge; the bridge runs along
  -Z, so progress is |z| / bridge length), every `elite.everyNWaves` (3)rd
  eligible wave embeds exactly one Super Soldier. The old `chance` /
  `chancePerStage` / `maxChance` knobs are removed. At most one elite per
  wave and the `clearanceRadius` personal-space cull are unchanged.
- **Feature:** developer debug mode — press `G` to toggle (yellow top-HUD
  indicator "DEV MODE (0: Spawn Super Soldier)"), then `0` spawns a Super
  Soldier at x = 0, 25 units in front of the squad via the new
  `EnemyManager.spawnDebugElite(x, z)` API (instance slots are reserved
  beyond the carpet so debug spawns can never overflow the instanced
  batches); `1`–`9` are reserved no-op hooks for future debug enemy types.

## [1.1.1]
- **Fix:** Super Soldier shields are now proper riot shields — scaled up ~3.7x
  (`elite.shieldHeight` 1.05 → 3.85 world units) and repositioned to chest
  height, held out in front of the 3x torso / left arm facing the player
  (+Z), instead of the tiny face-height slab.
- **Fix:** waves that spawn a Super Soldier now clear a personal-space radius
  (`elite.clearanceRadius` 2.0, XZ) — regular enemies inside it are dropped
  at spawn so they never clip into the 3x body + shield.
- **Fix:** at most ONE Super Soldier can spawn per wave (never a pair).
- **Fix:** no Super Soldiers in the first quarter of the bridge
  (`elite.firstEliteProgress` 0.25) — the player gets time to collect "+1"
  tiles and upgrades before facing one.
- **Change:** lower spawn frequency — base chance 0.25 (~1 in 4 waves),
  scaling slightly per stage (`chancePerStage` 0.02, capped at `maxChance`
  0.4), replacing the old flat 0.3 chance with 1–2 elites per wave.

## [1.1.0]
- **Feature:** elite "Super Soldier (Shield Brute)" enemies — each wave has a
  30% chance to embed 1–2 elites at random formation slots: 3x body scale,
  3x HP with a floating HP counter (redrawn only when the value changes), a
  wider bullet hit radius/height window, a bigger death burst, and a clash
  that cancels 3 player soldiers instead of 1.
- **Feature:** elites carry a cloned `/models/shield-rectangle.glb` shield
  (scaled to `elite.shieldHeight`), parented to the `arm-left` bone so it
  rides the idle animation, with a torso-front fallback when the bone or the
  glb is unavailable.
- **Change:** elite rendering plugs into the existing two-tier alien LOD —
  within `model.nearRange` an elite renders as a dedicated animated
  `SkeletonUtils.clone` (regular pool slots skip elites to avoid
  double-draw), beyond it the instanced batches draw it at 3x scale. All
  tuning lives in `SETTINGS.enemies.elite` (`src/settings.js`).

## [1.0.0]
- **Feature:** the player squad now marches as animated 3D soldiers — every
  soldier is a `SkeletonUtils.clone` of `/models/character-soldier.glb`
  (normalized to world height 1.35, ground-aligned, turned to face the −Z
  march direction) carrying a cloned rifle from `/models/weapon-shooter.glb`
  gripped in the right hand (`arm-right` bone).
- **Feature:** per-soldier `AnimationMixer` layering: the `walk` clip with
  its arm tracks stripped drives the legs at a randomized phase (desynced
  march), the steady `holding-right` rifle-hold pose owns the arms, and a
  one-shot `holding-right-shoot` recoil overlay replays on every shot —
  verified headlessly to leave zero residual pose after it finishes (the
  hold pose resumes exactly).
- **Change:** bullets spawn from each soldier's animated rifle muzzle
  (world position tracked per shot; y ≈ 0.24–0.32 over the walk cycle,
  inside the bullet hit-test window) instead of the fixed `muzzleY` 0.85
  offset; the primitive fallback keeps the old formula.
- **Fallback:** if either `.glb` fails to load, the blue primitive capsules
  remain (strictly an error fallback, as before). Soldiers built before the
  glb finished loading are swapped for model soldiers in place
  (`_upgradeSoldiersToModel`), preserving position and spawn animation.

## [0.9.2]
- **Perf:** restored 120 FPS — replaced the per-enemy `SkinnedMesh` clones
  (v0.9.1) with a two-tier alien LOD. NEAR tier: a bounded pool
  (`enemies.model.poolSize`, default 120) of animated `SkeletonUtils.clone`
  wrappers serves the enemies within `enemies.model.nearRange` (|Δz| < 125)
  of the squad, recycled nearest-first as enemies die or leave the band.
  FAR tier: two shared `InstancedMesh` batches (alien body + head, built
  from the glb's baked geometries + the shared `colormap` material) draw
  the whole distant carpet in 2 draw calls.
- **Change:** `enemies.model.range`/`maxActive` replaced by `nearRange`/
  `poolSize`; `_syncAlienModels()` now assigns/recycles pool slots by
  distance instead of spawning a clone per enemy.
- **Fix:** `_clearEnemies()` releases pool slots (visible/pose/mixer reset)
  and disposes the four InstancedMesh instance buffers without touching the
  template-shared geometries/materials/textures.

## [0.9.1]
- **Fix:** the LOD pop-in bug — distant enemies no longer render as red
  instanced primitives that switch to 3D alien models at the engagement
  range. EVERY living enemy now gets a skeleton-safe `SkeletonUtils.clone()`
  from the first frame the `.glb` is available, so the whole carpet renders
  as alien models all the way into the horizon fog.
- **Change:** the red `bodyInst`/`headInst` instanced primitives are hidden
  as soon as the alien model loads and are kept strictly as an error
  fallback (shown only while loading or if the `.glb` fails).
- **Perf:** `AnimationMixer` updates still run only for aliens within
  `enemies.model.range` (|Δz| < 120) of the squad, capped at
  `enemies.model.maxActive` (now 1500) concurrent mixers. Distant clones
  stay visible in their static base pose (skeleton reset via
  `skeleton.pose()` when they leave range), keeping the frame rate high.

## [0.9.0]
- **Feature:** enemy soldiers within engagement range (`enemies.model.range`,
  |Δz| < 120 of the squad) now render as animated 3D alien models loaded once
  at startup from `/models/character-alien.glb` (which references
  `Textures/colormap.png` relative to `/models/`). Each in-range enemy gets a
  skeleton-safe `SkeletonUtils.clone()` scaled/oriented to match the primitive
  soldier (facing +Z toward the squad) and plays the `idle` clip (falling back
  to `walk`) via `THREE.AnimationMixer` from a randomized time offset, so the
  ranks move naturally instead of in robotic unison.
- **Perf:** `AnimationMixer` updates and visible skinned meshes exist only for
  enemies inside the engagement range (capped at `enemies.model.maxActive`
  concurrent clones); distant enemies stay culled/hidden as skinned meshes and
  keep the cheap two-draw-call instanced primitive rendering until they enter
  range, preserving smooth 120 FPS over the full-bridge horde.
- **Fallback:** if the `.glb` fails to load, the game cleanly falls back to the
  existing red primitive instanced meshes with no visual or gameplay change.

## [0.8.0]
- **Change:** the entire stage enemy carpet now spawns and renders up front —
  red hordes stretch from the squad all the way into the horizon fog from the
  first frame (no more delayed, proximity-triggered wave activation).
- **Perf:** enemies render via two shared `THREE.InstancedMesh`es (body +
  head, two draw calls for thousands of soldiers) with computed bounding
  spheres for frustum culling; rotation/clash simulation and bullet hit tests
  are restricted to `enemies.activeRange` (140) around the squad, keeping the
  frame rate at 60 FPS over the full-bridge horde.
- **Feature:** `F` toggles a smoothed FPS counter overlay (top-left corner,
  computed from the frame delta, refreshed ~4×/s).

## [0.7.2]
- **Style:** "+1" conveyor pads now stand upright — thin glowing blue
  vertical plates on the bridge deck instead of flat floor tiles. Each
  plate faces the incoming squad (+Z), sits cleanly on the deck
  (`y = size / 2`, no clipping), and the "+1" label renders upright on its
  front face. Pickup hitbox and disappear-on-contact particle burst are
  unchanged.

## [0.7.1]
- **Fix:** instant railing release — `targetX` is now clamped to the active
  lane bounds (`_laneBoundsAt`) on every pointer move and every frame,
  instead of accumulating overshoot outside the bridge bounds and unwinding
  with ~1 s of dead-zone lag when steering away from a railing.
- **Fix:** visual wall squish against outer railings and center dividers —
  the formation is anchored at the squad center and every soldier's world X
  (`center.x + slot.x`) is clamped inside `[minX + soldierRadius, maxX −
  soldierRadius]`. Whenever soldiers get pushed inward against a wall, their
  Z offsets (`slot.z`) are redistributed proportionally to the push (capped
  by `crowd.maxZStretch`), so the circular squad visibly flattens into a
  dense vertical column along the railing / divider. Replaces the old
  whole-formation squeeze + `packX` re-pack.

## [0.7.0]
- **Fix:** squad squish against bridge railings and center dividers — when the
  squeezed formation exactly filled a divider lane, the re-pack fallback
  centered the formation's *origin* instead of its bounding box, so asymmetric
  partial rings left the squad floating off the railing (up to 0.37 units at
  n = 38–47). The fallback now centers the bounding box, so the squad presses
  against both walls at every squad size.
- **Change:** tactical gaps in enemy carpet formations — every 4th row is a
  Z-axis breathing gap, and each wave carves a lateral corridor (left-heavy,
  center-split or right-opening, cycled per wave) through its rows; pattern
  lives in `enemies.gaps` (settings) + per-wave data (level.js).

## [0.6.1]
- **Change:** squad forward march speed reduced another 20% (`crowd.speed`
  4.8 → 3.84) so shooting feels even more deliberate against dense waves;
  fire rate, projectile speed and lateral steering unchanged.

## [0.6.0]
- **Fix:** collected "+1" conveyor pads now disappear instantly on pickup —
  `pad.collected = true` one-shot guard, instance matrices written at scale 0
  (hidden immediately, no lingering pop/fade animation), pickup particle burst
  still fires; a pad can never be collected twice.
- **Fix:** "+1" pad conveyor generates right from the start of the bridge
  (`pads.startZ = −16`, in front of the player's z = 0 start) so soldiers can
  be collected within the first seconds of a run.
- **Change:** squad forward march speed reduced 20% (`crowd.speed` 6 → 4.8)
  for more time to shoot through dense waves; fire rate and projectile speed
  unchanged (identical DPS).
- Added `GAME_VERSION` export, versioned `document.title`, and a subtle HUD
  version label; added README.md and this CHANGELOG.md.

## [0.5.0]
- Pause toggle (`P`) with `#pause-overlay`; freezes all simulation updates.
- Squad formation squeezes/stretches into narrow lanes against railings and
  center dividers (`_laneBoundsAt`), no more clipping through rails.
- Enemies replaced with dense stationary carpet hordes (near-continuous
  blocks from z −30 to the boss, pad lane and divider strips kept clear).

## [0.4.0]
- Multi-stage progression: clearing a stage offers "Next Stage" (squad carries
  over) with a longer bridge (+400/stage) and scaled enemy/barrel/boss HP.
- Boss variants per stage: stage 1 red brute, stage 2 armored twin-turret,
  stage 3+ mega boss (bigger scale, faster unit drain, higher DPS).
- Procedural level layout (`level.js`) scales gates, barrels and waves per stage.

## [0.3.0]
- Stage boss with HP bar, engage radius, melee drain and sustained DPS;
  victory → "STAGE CLEAR" overlay.
- 1-to-1 clash resolution: enemies reaching the squad trade lives
  (`clashRadius` → `crowd.loseSoldier()`).

## [0.2.0]
- Lane-split gates (add/sub/mult applied per side of the centerline) with
  center divider railing sections and lane locking.
- Destructible barrels dropping fire-rate and spread-shot upgrade pickups.

## [0.1.0]
- Initial 3D bridge scene (deck, railings, animated water, gradient sky) with
  a marching shooting squad: drag/keyboard steering, automatic forward fire,
  pooled projectiles, particle effects, score HUD.
