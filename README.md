# Bridge Crowd Shooter

**Version:** v1.11.2 · Vite + vanilla ES modules + three.js

## Overview / Gameplay Features

Cross a long bridge over water, grow your squad, mow down the enemy horde, and defeat the stage boss. Your squad marches as animated 3D soldiers carrying rifles — desynced walk cycles, a steady rifle-hold pose, and a recoil kick on every shot — firing automatically from the animated rifle muzzle.

- **Crowd combat:** hexagonal formation, continuous forward march, lateral steering, and 360° perimeter targeting — outer soldiers engage flank/rear threats while the inner core fires forward.
- **Growing squad:** `+1` pads along the bridge and blue/red gates (add, subtract, multiply) that reward lane choice inside center-divider sections.
- **Enemy horde:** a dense carpet of animated 3D aliens rendered with a two-tier LOD system (animated skinned clones near the squad, fog-line-culled instanced batches far away), plus viscous crowd-vs-horde clash physics.
- **Elite Super Soldiers:** 3x shield brutes wielding a 3x sword with a floating HP bar and an animated two-strike melee combo.
- **Barrels & upgrades:** explosive barrels deal a large blast to enemies; destroyed barrels drop fire-rate and spread upgrades.
- **Stage boss:** each stage has a longer bridge and a tougher boss variant (brute, twin-turret, mega). Clearing a stage carries your squad into the next.
- **Day / Night:** toggle lighting in the top HUD — at night the alien horde's eyes glow red and a moon and starfield rise over moonlit water.
- **Performance:** adaptive pixel-ratio and shadow settings on mobile / weak GPUs; FPS + draw-call / triangle readout available in-game.

## Controls & Dev Mode

| Input | Action |
|---|---|
| Drag (pointer) | Steer the squad left/right |
| `A` / `D` or `←` / `→` | Steer the squad left/right |
| `P` | Pause / resume (while playing) |
| `F` | Toggle the FPS + Calls/Tris readout (top-left overlay) |
| `G` | Toggle developer debug mode (top-HUD indicator) |
| `0` (debug mode) | Toggle God Mode — squad invulnerable to melee contact, barrel explosions, and boss hits (`GOD` badge shown) |
| `1` (debug mode) | Spawn a Super Soldier at a randomized bridge position (x between the rails, 12–34 units ahead of the squad) |
| Tap STAGE | Pause / resume (touch) |
| Tap SCORE / SQUAD | Toggle the FPS + Calls/Tris readout (touch) |
| Tap version label | Toggle developer debug mode (touch) |
| Tap +Super (debug mode) | Spawn a Super Soldier at a randomized position (touch) |
| Theme buttons (top HUD) | Day / Night / System lighting |
| Overlay button | Start · Next Stage · Restart Run |

Shooting is fully automatic — soldiers fire on a round-robin cadence. God Mode is a dev-only aid: it is cleared when leaving dev mode or starting a fresh run.

## Tech Stack & Project Structure

- **three.js** (WebGL rendering, GLTF animated models) via **Vite** and vanilla ES modules — no framework.
- `index.html` / `style.css` — HUD, overlays, and styling.
- `src/main.js` — bootstrap, render loop, state machine, input, and HUD wiring.
- `src/settings.js` — `GAME_VERSION` and all tuning constants.
- `src/crowd.js` — squad formation, steering, firing, and casualty handling.
- `src/enemies/` — enemy carpet, elites, boss, barrels, instancing, and models.
- `src/bridge.js`, `src/level.js`, `src/gates.js`, `src/pads.js` — world, layout, gates, and pickups.
- `src/projectiles.js`, `src/effects.js`, `src/sfx.js`, `src/theme.js` — combat feedback, procedural audio, and day/night themes.

Version is kept in sync in `package.json` and `GAME_VERSION` in `src/settings.js`; release history lives in `CHANGELOG.md`. See `ARCHITECTURE.md` for the codebase reference.

## Getting Started

```bash
npm install
npm run dev     # dev server
npm run build   # production build → dist/
npm run preview # preview the production build
```
