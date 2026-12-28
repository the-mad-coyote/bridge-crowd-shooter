# Bridge Crowd Shooter

**Version:** v1.11.1 · Vite + vanilla ES modules + three.js

v1.11.1: heavier viscous drag (forward 18% / lateral 25% at max drag),
melee damage radius 1.05 from the nearest soldier (no dead-zone vs the
0.85 push-out), and flank/rear turn-to-target — outer soldiers prioritize
enemies within 7 units, yaw at 28/s, and fire only along the aimed muzzle.

v1.11.0: viscous crowd-vs-horde clash — 0.85 physical contact, heavy wedge
parting, smoothed `clashDrag` slowing forward to ~38% and lateral steering
to ~45% in dense crowds, melee attrition +40%..+85% in clinches.

v1.10.4: alien SkinnedMesh pool enlarged 28→48, nearRange 48→52; moving
aliens strictly prioritized (nearest-first, evicting farthest stationary
pooled slots) and walk/sprint clip guaranteed playing on the frame they
start moving — no more sliding packs on the static far tier.

v1.10.3: divider-separated enemies stand still facing +Z until the squad
draws level (`enemy.z >= squad.center.z - 1.0`), then pursue along -Z;
every `moving` enemy gets near-pool priority and the walk/sprint clip;
3-iteration 2D separation (minDist 0.88) runs after all movement/clamping.

v1.10.2: overtaken/divider-separated enemies in `squad.z - 28..squad.z + 14`
never freeze (behind margin >= 18, separated enemies run forward along their
lane, overtaken enemies pursue); outer soldiers (all when count <= 8) target
trailing enemies up to `squad.z + 14` within 22 units, prioritizing flank/rear
threats and rotating full 360°.

v1.10.1: enemies in the engagement band (squad.z − 28 to squad.z + 14, not
divider-separated) always walk/advance toward the squad until melee contact;
red eye overlays and halos are night-only (`isNight && facingCamera`); pursuit
runs at 0.85× squad speed (2.448) and stops past squad.z + 14, as does
perimeter targeting of trailing enemies.

v1.10.0: squad marches continuously forward (no hold-the-line halt); outer-ring
soldiers (formation radius ≥ 62%, or all when ≤6) scan 360° within 24 units,
distribute across distinct enemies, rotate smoothly and fire from the rifle
muzzle at 1.45× damage, while the inner core fires forward (-Z) at 0.55×.
Enemies beside/behind the squad (z ≥ squad.z − 28) pursue and converge.

Enemy state machine: enemies beyond 28 units ahead stand still facing +Z;
within 28 units ahead on open bridge (no divider) they proactively converge
laterally and charge head-on (+Z, facing velocity) into the squad; at/past
the line, divider-separated enemies (opposite lane and either
inDividerSection(enemy.z, 1.0) or inDividerSection(squad.center.z, 0.5))
run forward (-Z, abs(x) ≥ 0.5, yaw = π) past the divider corner without
halting the squad, then charge the squad center (halting it); 2-pass
separation (≥0.85 units, 3 iterations) applies to every moving enemy
against all nearby alive enemies — charging rear-row aliens are pushed
outward/back around stationary front-row aliens (full push vs stationary,
50/50 split vs moving), clamped inside bridge rails and outside active
dividers.

Enemies separated from the squad by a center divider wall no longer stall
the squad: they pursue forward along their own lane (clamped from x = 0)
until the divider ends, then steer across the open bridge to ambush the squad.

Barrel explosions keep their large 9-unit 5× blast against enemies/boss, but
friendly-fire is point-blank only: soldiers beyond 2.2 units from a detonated
barrel are never hurt, so shooting barrels from a safe distance is safe.

Fallen soldiers fall radially outward from the squad center (or blast origin)
and are separated to ≥0.65 units so bodies never clip; barrel blasts scatter
soldiers with radial knockback and an upward arc. Center dividers are now
19-unit islands with open gaps, preventing lane softlocks.

Fallen soldiers now freeze completely on death-fall (`mixer.stopAllAction()`
+ `timeScale = 0`, no walk/recoil updates), and counter-marching enemies
can no longer cross the center divider (x = 0) inside divider sections —
they stay clamped to their starting lane (±0.45) until past the divider end.

Moon and Sun discs anchored 210 units ahead of the camera (inside
`camera.far` = 320) and re-anchored after camera smoothing each frame, so
lateral steering never clips them past the far plane.

Cross the bridge, grow your squad with "+1" pads and gates, mow down the
stationary enemy horde and defeat the stage boss. Your squad marches as
animated 3D soldiers carrying rifles — desynced walk cycles, a steady
rifle-hold pose and a recoil kick on every shot — firing from the animated
rifle muzzle. The entire enemy carpet
renders as animated 3D alien models all the way to the horizon (no LOD
pop-in) via a two-tier LOD system — animated skinned clones near the
squad, fog-line-culled instanced alien batches far away — holding 120
FPS. Mobile and weak GPUs get adaptive pixel-ratio and shadow settings.
The red instanced primitives are strictly a fallback if the model fails
to load. Elite
**Super Soldiers** — 3x shield brutes wielding a 3x sword and a floating HP
bar — appear on a
deterministic cadence: one every 3rd wave past the first quarter of the
bridge (never in the first quarter, at most one per wave). When the squad
closes within melee range the Super Soldier swings its 3x sword in an animated
two-strike combo: the first strike cuts down half the squad, the second wipes
out the rest — game over. Clear a stage to carry your squad into a longer, harder
bridge. Toggle **day/night** in the top HUD — at night the alien horde's eyes
glow red, a glowing moon and starfield rise over the horizon, and the water
turns moonlit: silver-blue glints shimmer along a reflection path while
turquoise shallows and drifting foam line the bridge edges by day.

## Run

```bash
npm install
npm run dev     # dev server
npm run build   # production build → dist/
npm run preview # preview the production build
```

## Controls

| Input | Action |
|---|---|
| Drag (pointer) | Steer the squad left/right |
| `A` / `D` or `←` / `→` | Steer the squad left/right |
| `P` | Pause / resume (while playing) |
| `F` | Toggle the FPS + Calls/Tris readout (top-left overlay) |
| `G` | Toggle developer debug mode (top-HUD indicator) |
| `0` (debug mode) | Spawn a Super Soldier in front of the squad |
| Tap STAGE | Pause / resume (touch) |
| Tap SCORE / SQUAD | Toggle the FPS + Calls/Tris readout (touch) |
| Tap version label | Toggle developer debug mode (touch) |
| Tap +Super (debug mode) | Spawn a Super Soldier in front of the squad (touch) |
| Theme buttons (top HUD) | Day / Night / System lighting |
| Overlay button | Start · Next Stage · Restart Run |

Shooting is fully automatic — soldiers fire forward on a round-robin cadence.

## Versioning

Every change bumps the semantic version in **both** `package.json` and
`GAME_VERSION` in `src/settings.js`, and is documented in `CHANGELOG.md`.
See `ARCHITECTURE.md` for the codebase reference.
