# Bridge Crowd Shooter — Architecture Reference

> **Versioning rule (every session):** bump the semantic version in **both**
> `package.json` and `GAME_VERSION` in `src/settings.js`, add a `CHANGELOG.md`
> entry (read only its top ~15 lines), and keep this file in sync.

Vite + vanilla ES modules + three.js. Build: `npm run build` · Dev: `npm run dev`

> **v1.11.0:** Viscous clash: `_resolveCrowdClash` (contact 0.85, heavy wedge
> push, rail/divider clamps) smooths `crowd.clashDrag` 0→0.62; `Crowd.update`
> scales forward to ~38% / lateral to ~45% at max drag; melee extra-loss
> probability +40%..+85% with drag.
>
> **v1.10.0:** Continuous forward march (no hold-the-line halt); enemies
> `z >= squad.center.z - 28` pursue the squad center. 360° perimeter
> targeting: outer ring (`hypot(slot) >= radius*0.62`, all if ≤6) scans 24
> units, distributes distinct targets, smooth yaw, muzzle-aligned fire at
> 1.45×; inner core yaw π / -Z at 0.55× (`Crowd._assignPerimeterTargets`,
> `ProjectileSystem.fire(x,y,z,dirX,dirZ,dmgMult)`).
>
> **v1.9.3:** Moon y 18 / Sun y 26 (lowered 16, clear of top edge); soldier
> death fall (`Crowd._spawnDeath`/`updateDying`, die/fall clip if present,
> else `rotation.x` → -π/2 over 0.55s); `dying` state pauses 1.4s before
> Game Over (movement/shooting halted, camera steady).
>
> **v1.9.1:** Moon/Sun camera-anchored (X+Z, frustumCulled=false); DaySky sun disc + water sun reflection path; barrel contact detonation (-2, shake, playExplosion(0)).
>
> **v1.9.0:** Hold-the-Line — squad halts on front-line enemies
> (`hasFrontLineEnemy`/`Crowd.holdLine`); near enemies charge at
> `holdTheLine.chargeSpeed` with walk animation + pool priority; crowd 25%
> slower, bridge halved; early density/left-flank ramp (`earlyDensity`).
>
> **v1.8.1:** `getActiveEnemyRange()` binary-searches the Z-sorted enemy array
> (fog/active window only in combat, alien and elite sync); elite views pooled
> (cap 6, nearest-first); gates/barrels fog-distance culled; alien near tier
> `poolSize: 28`, `nearRange: 48`.
>
> **v1.8.0:** bridge deck and projectiles are single `InstancedMesh`es; rifle
> static geometries are merged (one mesh per material, cached); only the main
> soldier `SkinnedMesh` casts a shadow; far-tier eye/glow batches are written
> in lockstep by `_writeAlienMatrix` (no `_syncAlienEyeInstances` copy pass);
> camera `far = SETTINGS.sky.fogFar + 40`; `_inDividerSection` deduped into
> `utils.inDividerSection`. All file paths and public APIs unchanged.

## File Map

| File | Summary |
|---|---|
| `index.html` | Canvas, `#top-hud` (score/squad/stage, `#boss-hp`, `#debug-indicator`, `#debug-super`), `#theme-switch` (day/night/system + v1.6.0 `#mute-btn`), `#overlay` + `#pause-overlay` |
| `style.css` | HUD, boss bar, theme switcher, overlays |
| `src/main.js` | Bootstrap, render loop, state machine, input (drag/keys; P pause, F fps, G debug, M mute, 0 debug elite; v1.5.0 tap HUD: STAGE pause, SCORE/SQUAD fps, version debug, +Super elite), overlay + theme wiring, adaptive DPR/shadow setup |
| `src/sfx.js` | v1.6.2 hybrid Web Audio SFX: real `.ogg` samples (`public/sfx/`, decoded on first gesture via `sfxSamples.js`) with per-hit playbackRate/gain/pan variation for shoot, footstep, explosion, shield ricochet (`impact01`) and enemy deaths (`die01`) + synthesized fallbacks; v1.6.2 `distanceGain(distance, maxDist)` attenuation (1.0 at ≤8 → 0.08 floor) fed Z-distances from `barrels.js`/`enemyCombat.js`; lazy `AudioContext` + master gain → compressor limiter, `localStorage` `bcs-muted`, per-sound cooldowns; `unlockAudio` / `isMuted` / `toggleMute` + `play*` one-shots incl. `playFootstep` (crowd march bed) |
| `src/sfxSamples.js` | v1.6.2 sample bank: fetch + `decodeAudioData` of `shoot01/footstep_01/pickup01/pickup02/explosion01/impact01/die01.ogg` on `unlockAudio`; `playSample(ctx, dest, name, {rate, gain, pan})` with StereoPanner; missing buffers fall back to synthesis |
| `src/sfxSynth.js` | v1.6.1 synthesized fallback voices extracted from `sfx.js`: shared white-noise buffer, `tone` (oscillator + AD envelope) and `noiseHit` (filtered noise sweep) — used for shield/red-gate/slash and pre-decode fallbacks |
| `src/sfxPickups.js` | v1.6.2 pickup/gate voices split out of `sfx.js` (module-size rule): `playPickup` / `playGate` with the rapid-streak pitch tracker, sharing the `sfx.js` graph via exported `ready` / `masterBus` / `vary` |
| `src/settings.js` | `SETTINGS` tunables + `GAME_VERSION`; helpers `bridgeLengthForStage`, `bossZForStage`, `bridgeConfigForStage` |
| `src/crowd.js` | `Crowd`: formation, steering, lane lock + `_laneBoundsAt` squeeze, auto-fire, model soldiers (glb + mixers), add/remove |
| `src/theme.js` | `THEME_PRESETS.day/night` + `ThemeManager` (day/night/system, `localStorage` `bcs-theme`, live `prefers-color-scheme` follow, `onApply(resolved, preset, mode)`) |
| `src/bridge.js` | `Bridge(scene, cfg)`: deck/railings/water/sky; water is a self-contained `ShaderMaterial` plane (`waterFx.js`) + `NightSky` (moon/stars); `applyTheme(preset)` swaps sky + fog + water `uNight` + night-sky visibility; `update(elapsed, followZ, camera)`; `dispose()` |
| `src/waterFx.js` | v1.7.2 zero-cost water: `makeWaterMaterial(uniforms)` + `makeWaterUniforms(bridgeHalfWidth)` — self-contained `THREE.ShaderMaterial` (`fog: true`, DoubleSide, opaque; no onBeforeCompile patching, no Reflector / render targets): four intersecting diagonal wave octaves (vertex swell + analytic normals + per-pixel ripple shading) for organic multi-directional ripples — day: cerulean/turquoise troughs vs sunlit crests + edge foam + golden sparkles, night: soft dark-navy ripples + broken silver-blue moonlight glints + crimson glint, native fog blend |
| `src/nightSky.js` | v1.7.0 `NightSky(scene)`: glowing moon sprite + additive halo low on the horizon (offset left of the bridge) and a 420-point starfield; `setVisible(bool)` toggles instantly on theme swaps; `update(elapsed, camera)` follows the camera + twinkles the halo |
| `src/level.js` | `buildLevelLayout(stage)`: procedural gate/barrel/wave lists over the full bridge |
| `src/gates.js` | `GateManager`: lane-split panels; only the squad's side of x=0 applies |
| `src/pads.js` | `PadTrack`: "+1" pad conveyor (instanced upright plates), instant hide on pickup |
| `src/projectiles.js` | `ProjectileSystem`: pooled bullets, `onHit(pos)` callback |
| `src/effects.js` | `Effects`: additive sprite pool — `burst`, `pickupBurst`, `hitFlash`, `reset` |
| `src/enemies/` | `barrels.js` (BarrelManager + pickups), `enemyModels.js` (shared geos/mats, alien/shield glb state), `enemyHordes.js` (EnemyManager core: waves, spawn, reset/rebuild, `setNight`), mixins `enemyInstancing.js`/`enemyAliens.js`/`enemyElites.js`/`enemyCombat.js`/`enemyBoss.js`, `enemyEyes.js` (v1.3.0 eye overlay), `index.js` barrel |

## Enemies & LOD

- Two-tier alien LOD: NEAR = bounded pool of `SkeletonUtils.clone` wrappers
  (`model.poolSize` 120 within `nearRange` 125, idle/walk mixers); FAR = baked
  instanced body+head batches (`DynamicDrawUsage`, `_matrixDirty` flush);
  v1.5.0 `_cullFarTier` rebuilds the dense array inside the fog window
  (`fogCullAhead` 160 / `fogCullBehind` 15) each frame and shrinks `.count`.
  Red primitives are the glb-failure fallback.
- **Glowing red eyes (v1.3.0, v1.4.2 glow):** `enemyEyes.js` extracts the 18
  baked eye-fan triangles (EYE_Z 0.1596 ±0.002, y 0.45–0.545) into `eyeGeo`;
  `attachAlienEyes(body, geo, mat, visible)` parents an untonemapped
  `MeshBasicMaterial` (0xff1e1e) overlay named `alien-eyes` to the clone, with
  an `alien-eyes-glow` additive halo child (shared radial-gradient
  `CanvasTexture`, `enemies.nightEyeGlowOpacity/Scale`). FAR tier: `alienEyeInst`
  + `alienEyeGlowInst` batches sharing the head matrices. Boss (no skeleton):
  two sphere meshes + per-build glow planes. `EnemyManager.setNight()`
  (ThemeManager callback in `main.js`) toggles the batches + every overlay;
  `_eyesNight` is cached so later-built views start correct. v1.4.2 removed
  the `UnrealBloomPass` composer chain — night mode renders through the plain
  `renderer.render` path like day.
- Elites: at most one per wave past progress 0.25, every 3rd wave; 3x animated
  clone + shield (`arm-left`) + 3x sword (`arm-right`, v1.2.0 two-strike melee).
- Boss variants per stage (brute / twin-turret / mega); `_disposeBoss` frees
  per-build geo/mat. `hitTest(pos)`: regulars then boss. `spawnDebugElite`
  uses 32 reserved slots (`_debugSlotBase + n`, `_debug: true` so the v1.5.0
  `_cullFarTier` compaction never steals them; `_zeroReservedSlots` hides
  unclaimed slots until then).
- Spawn: stationary carpet grids skip pad lane, divider strips, gates/barrels,
  start safe zone (30 Z), per-wave tactical gaps.

## Coordinates & States

- Forward is −Z; squad z 0 → `bossZ` (stage 1 −950, −200/stage). Deck top
  y 0; X clamped to railings / divider lanes; gates apply by x side.
- States: `start` → `playing` → `victory` | `gameover`. Sim gated on
  `playing && !paused` (P / tap STAGE); render/camera always run; pause
  freezes water.
- Score: enemyKill 10, barrel 5, boss 100. `crowd.zLimit = bossZ +
  engageRadius − 1`, set in `startStage()`.