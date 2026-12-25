# Bridge Crowd Shooter

**Version:** v0.9.0 · Vite + vanilla ES modules + three.js

Cross the bridge, grow your squad with "+1" pads and gates, mow down the
stationary enemy horde and defeat the stage boss. Enemies within engagement
range are animated 3D alien models (idle/walk clips); the horde beyond falls
back to instanced primitives. Clear a stage to carry your squad into a longer,
harder bridge.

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
| `F` | Toggle the FPS counter (top-left overlay) |
| Overlay button | Start · Next Stage · Restart Run |

Shooting is fully automatic — soldiers fire forward on a round-robin cadence.

## Versioning

Every change bumps the semantic version in **both** `package.json` and
`GAME_VERSION` in `src/settings.js`, and is documented in `CHANGELOG.md`.
See `ARCHITECTURE.md` for the codebase reference.
