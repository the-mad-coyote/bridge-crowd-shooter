import * as THREE from 'three';
import { SETTINGS, GAME_VERSION, bridgeConfigForStage } from './settings.js';
import { ThemeManager } from './theme.js';
import { Bridge } from './bridge.js';
import { Crowd } from './crowd.js';
import { ProjectileSystem } from './projectiles.js';
import { Effects } from './effects.js';
import { GateManager } from './gates.js';
import { EnemyManager, BarrelManager } from './enemies/index.js';
import { buildLevelLayout } from './level.js';
import { PadTrack } from './pads.js';
import { toggleMute, isMuted, unlockAudio, playStageClear, playGameOver } from './sfx.js';

// --- Renderer / scene / camera -------------------------------------------------
document.title = `Bridge Crowd Shooter v${GAME_VERSION}`;
const app = document.getElementById('app');

// v1.5.0: adaptive quality for mobile & weak GPUs. Touch devices and CPUs
// with <= 4 cores get shadows disabled, a 1.25x DPR cap and a 1024^2 sun
// shadow map; desktop keeps a 1.5x cap. PCFShadowMap replaces
// PCFSoftShadowMap everywhere — at this light angle the softer taps are
// barely visible and cost extra texture fetches per shadowed fragment.
const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const lowPower = isTouch || navigator.hardwareConcurrency <= 4;
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.25 : 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = !lowPower;
renderer.shadowMap.type = THREE.PCFShadowMap;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();

const cam = SETTINGS.camera;
const camera = new THREE.PerspectiveCamera(
  cam.fov,
  window.innerWidth / window.innerHeight,
  0.1,
  320 // v1.9.2: Moon/Sun anchored 210 ahead of camera — well inside far
);
camera.position.set(0, cam.height, SETTINGS.crowd.startZ + cam.distance);

// v1.4.2: the heavy UnrealBloomPass post-processing chain was removed — it
// spun up MacBook fans at 120 FPS and its threshold snapped harshly. Night-mode
// alien eyes now carry a lightweight additive halo glow instead (see
// enemies/enemyEyes.js), so both day and night render through the plain
// renderer path with near-zero GPU overhead.

// --- Lights --------------------------------------------------------------------
const hemi = new THREE.HemisphereLight(0xbfe3ff, 0x3a5b3a, 0.9);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(20, 35, 15);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(lowPower ? 1024 : 2048); // v1.5.0: 1024^2 on low-power
sun.shadow.camera.left = -25;
sun.shadow.camera.right = 25;
sun.shadow.camera.top = 25;
sun.shadow.camera.bottom = -25;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 100;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.02;
scene.add(sun);
scene.add(sun.target);

// Warm fill light — only lit at night (campfire-ish glow over the squad)
const fill = new THREE.PointLight(0xffa85c, 0, 40, 2);
scene.add(fill);

// --- Game objects ----------------------------------------------------------------
let currentStage = 1; // stage the player is on; scales bridge length + difficulty
let layout = buildLevelLayout(currentStage);
let bridge = new Bridge(scene, bridgeConfigForStage(currentStage));
const projectiles = new ProjectileSystem(scene);
const effects = new Effects(scene);
const crowd = new Crowd(scene, projectiles, effects);
const gates = new GateManager(scene, layout);
const enemies = new EnemyManager(scene, effects, crowd, layout);
const barrels = new BarrelManager(scene, effects, crowd, layout);
const pads = new PadTrack(scene, effects, crowd, layout.bossZ);

// Bullets are consumed when they hit a barrel or an enemy soldier
projectiles.onHit = (pos, dmgMult) => barrels.hitTest(pos) || enemies.hitTest(pos, dmgMult);
crowd.targetProvider = () => enemies.getPerimeterTargets(); // v1.10.0

// Score awards (values in SETTINGS.score)
enemies.onEnemyKilled = () => { score += SETTINGS.score.enemyKill; };
barrels.onBarrelDestroyed = () => { score += SETTINGS.score.barrel; };
let cameraShake = 0; // v1.9.1: barrel contact detonation
barrels.onContactExplosion = () => { cameraShake = 1.0; }; // v1.9.4: 5x blast shake
barrels.onExplosion = (x, z) => { enemies.applyBlast(x, z); cameraShake = Math.max(cameraShake, 0.8); };

// --- HUD -------------------------------------------------------------------------
const squadCountEl = document.getElementById('squad-count');
const scoreEl = document.getElementById('score');
const overlayEl = document.getElementById('overlay');
const overlayTitleEl = document.getElementById('overlay-title');
const overlaySubEl = document.getElementById('overlay-sub');
const overlayBtnEl = document.getElementById('overlay-btn');
const bossHpEl = document.getElementById('boss-hp');
const bossFillEl = document.getElementById('boss-hp-fill');
const stageEl = document.getElementById('stage-count');
const overlayBtn2El = document.getElementById('overlay-btn-2');
const versionLabelEl = document.getElementById('version-label');
const fpsEl = document.getElementById('fps-counter');
const debugEl = document.getElementById('debug-indicator');
const godEl = document.getElementById('god-indicator'); // v1.11.2: God Mode badge
const debugSuperEl = document.getElementById('debug-super'); // v1.5.0: +Super tap badge

// --- Theme (day / night / system) --------------------------------------------------
// ThemeManager resolves the mode (persisted in localStorage; 'system' follows
// prefers-color-scheme) and pushes the preset to lights, sky and fog. The
// callback also syncs the .active state of the three switcher buttons.
const themeButtons = {
  day: document.getElementById('theme-day'),
  night: document.getElementById('theme-night'),
  system: document.getElementById('theme-system'),
};

const theme = new ThemeManager((resolved, preset, mode) => {
  hemi.color.set(preset.hemi.sky);
  hemi.groundColor.set(preset.hemi.ground);
  hemi.intensity = preset.hemi.intensity;
  sun.color.set(preset.sun.color);
  sun.intensity = preset.sun.intensity;
  fill.color.set(preset.fill.color);
  fill.intensity = preset.fill.intensity;
  fill.distance = preset.fill.distance;
  bridge.applyTheme(preset);
  // v1.3.2: use the RESOLVED theme, not the raw mode — 'system' resolving to
  // dark must fire setNight(true) on startup (mode === 'night' was false then).
  enemies.setNight(resolved === 'night'); // v1.3.0: glowing red alien eyes at night
  for (const [m, btn] of Object.entries(themeButtons)) {
    btn.classList.toggle('active', m === mode);
  }
});

for (const [mode, btn] of Object.entries(themeButtons)) {
  btn.addEventListener('click', () => theme.setMode(mode));
}

// --- Sound (v1.6.0) ----------------------------------------------------------------
// Procedural Web Audio SFX (src/sfx.js) with a persistent mute toggle: the
// HUD button in the theme-switcher group and the M key. The AudioContext is
// created lazily, so the first pointer/key gesture unlocks playback.
const muteBtn = document.getElementById('mute-btn');

function syncMuteBtn() {
  muteBtn.textContent = isMuted() ? '🔇' : '🔊';
  muteBtn.setAttribute('aria-label', isMuted() ? 'Unmute sound (M)' : 'Mute sound (M)');
}

function flipMute() {
  toggleMute();
  syncMuteBtn();
}

syncMuteBtn();
muteBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  flipMute();
});
window.addEventListener('pointerdown', unlockAudio, { once: true });
window.addEventListener('keydown', unlockAudio, { once: true });

// Subtle version tag in the HUD corner + start screen sub-line
versionLabelEl.textContent = `v${GAME_VERSION}`;

let state = 'start'; // 'start' | 'playing' | 'victory' | 'gameover'
let paused = false; // P-key pause toggle (only meaningful while playing)
let debugMode = false; // G-key developer debug mode (0 = God Mode, 1 = Super Soldier)
let score = 0; // HUD score counter; zeroed by startStage(1, false)
const pauseOverlayEl = document.getElementById('pause-overlay');

function showOverlay(title, sub, btnText, btn2Text = null) {
  overlayTitleEl.textContent = title;
  overlaySubEl.textContent = sub;
  overlayBtnEl.textContent = btnText;
  if (btn2Text) {
    overlayBtn2El.textContent = btn2Text;
    overlayBtn2El.classList.remove('hidden');
  } else {
    overlayBtn2El.classList.add('hidden');
  }
  overlayEl.classList.remove('hidden');
}

function hideOverlay() {
  overlayEl.classList.add('hidden');
}

enemies.onVictory = () => {
  if (state !== 'playing') return;
  score += SETTINGS.score.boss;
  playStageClear(); // v1.6.0: rising major arpeggio fanfare
  state = 'victory';
  bossHpEl.classList.add('hidden');
  showOverlay(
    `STAGE ${currentStage} CLEAR!`,
    'The boss has fallen. A longer bridge and a tougher boss await — your squad carries over.',
    'Next Stage',
    'Restart Run'
  );
};

/** Rebuild everything that depends on stage geometry (bridge, gates, enemies, pads). */
function rebuildWorld(stage) {
  bridge.dispose();
  bridge = new Bridge(scene, bridgeConfigForStage(stage));
  theme.apply(); // fresh bridge builds the day sky — re-push the active theme
  gates.rebuild(layout);
  enemies.rebuild(layout);
  barrels.rebuild(layout);
  pads.rebuild(layout.bossZ);
}

/**
 * Start (or restart) a stage. `keepCrowd` carries the surviving squad into
 * the next stage; otherwise the run restarts from stage 1 with a fresh crowd.
 */
function startStage(stage, keepCrowd) {
  const stageChanged = stage !== currentStage;
  currentStage = stage;
  layout = buildLevelLayout(stage);

  if (stageChanged) {
    rebuildWorld(stage);
  } else {
    gates.reset();
    enemies.reset();
    barrels.reset();
    pads.reset();
  }

  if (!keepCrowd) {
    score = 0;
    crowd.reset();
    godEl.classList.add('hidden'); // v1.11.2: reset() clears God Mode
  }

  // Hold the squad just in front of the boss so they fight instead of
  // marching off the end of the bridge.
  crowd.zLimit = layout.bossZ + SETTINGS.boss.engageRadius - 1.0;
  effects.reset();
  projectiles.reset();
  bossHpEl.classList.add('hidden');
  stageEl.textContent = String(stage);
  state = 'playing';
  paused = false;
  pauseOverlayEl.classList.add('hidden');
  hideOverlay();
}

overlayBtnEl.addEventListener('click', () => {
  if (state === 'victory') {
    startStage(currentStage + 1, true); // Next Stage: the squad carries over
  } else {
    startStage(1, false); // Start / Play Again / Restart Run
  }
});
overlayBtn2El.addEventListener('click', () => startStage(1, false));

showOverlay(
  'BRIDGE CROWD SHOOTER',
  'Cross the bridge, grow your squad, mow down the horde and defeat the boss.',
  'Start'
);

function refreshHud() {
  squadCountEl.textContent = String(crowd.soldiers.length);
  scoreEl.textContent = String(score);
}
refreshHud();

// --- Input: pointer drag + keyboard ------------------------------------------------
let dragging = false;
let lastPointerX = 0;

renderer.domElement.addEventListener('pointerdown', (e) => {
  dragging = true;
  lastPointerX = e.clientX;
});
window.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  crowd.steerByDrag(e.clientX - lastPointerX);
  lastPointerX = e.clientX;
});
window.addEventListener('pointerup', () => {
  dragging = false;
});
window.addEventListener('pointercancel', () => {
  dragging = false;
});

const keys = { left: false, right: false };

function applyKeyDir() {
  crowd.keyDir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
}

// v1.5.0: the P / F / G key toggles are shared with the touch-tappable HUD
// (STAGE counter, SCORE/SQUAD counters, version label) so the game is fully
// playable without a keyboard.
function togglePause() {
  if (state !== 'playing') return;
  // Pause toggle: freezes movement, shooting, enemies and timers in place
  paused = !paused;
  pauseOverlayEl.classList.toggle('hidden', !paused);
}

function toggleFps() {
  // FPS counter toggle (top-left overlay, smoothed frame-rate readout)
  fpsVisible = !fpsVisible;
  fpsEl.classList.toggle('hidden', !fpsVisible);
}

function toggleDebug() {
  // Developer debug mode toggle (top-HUD indicator + number-key hooks)
  debugMode = !debugMode;
  debugEl.classList.toggle('hidden', !debugMode);
  debugSuperEl.classList.toggle('hidden', !debugMode);
  if (!debugMode) { crowd.godMode = false; godEl.classList.add('hidden'); } // leaving dev mode drops God Mode
}

function toggleGodMode() {
  // v1.11.2: squad invulnerability — Crowd guards loseSoldier/blastKill/remove
  crowd.godMode = !crowd.godMode;
  godEl.classList.toggle('hidden', !crowd.godMode);
}

function spawnRandomDebugElite() {
  // v1.11.2: random bridge x (between rails) and z 12–34 ahead of the squad
  const rail = SETTINGS.bridge.width / 2 - SETTINGS.bridge.railInnerX - SETTINGS.crowd.soldierRadius;
  const x = (Math.random() * 2 - 1) * rail;
  const z = crowd.center.z - (12 + Math.random() * 22);
  enemies.spawnDebugElite(x, z);
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
    keys.left = true;
    applyKeyDir();
  } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
    keys.right = true;
    applyKeyDir();
  } else if (e.code === 'KeyP' && state === 'playing') {
    togglePause();
  } else if (e.code === 'KeyF') {
    toggleFps();
  } else if (e.code === 'KeyG') {
    toggleDebug();
  } else if (e.code === 'KeyM') {
    flipMute(); // v1.6.0: mute / unmute toggle
  } else if (debugMode && e.code === 'Digit0') {
    toggleGodMode(); // v1.11.2: God Mode on/off
  } else if (debugMode && e.code === 'Digit1') {
    if (state === 'playing') spawnRandomDebugElite(); // v1.11.2: randomized spawn
  } else if (debugMode && e.code.startsWith('Digit')) {
    // Digits 2-9: reserved hooks for future debug enemy types (clean no-op)
  }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
    keys.left = false;
    applyKeyDir();
  } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
    keys.right = false;
    applyKeyDir();
  }
});

// v1.5.0: touch-tappable HUD. #hud is pointer-events:none, so only the
// tappable children opt back in (style.css). pointerdown (not click) reacts
// with zero latency on touch; stopPropagation keeps HUD taps from reaching
// the canvas drag-steering handlers.
const tapToggle = (el, fn) =>
  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    fn();
  });
tapToggle(document.getElementById('stage-counter'), togglePause);
tapToggle(document.getElementById('score-counter'), toggleFps);
tapToggle(document.getElementById('squad-counter'), toggleFps);
tapToggle(versionLabelEl, toggleDebug);
tapToggle(debugSuperEl, () => {
  if (state === 'playing') spawnRandomDebugElite(); // v1.11.2: same randomized spawn as Digit1
});

// --- Resize ------------------------------------------------------------------------
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Main loop ------------------------------------------------------------------------
const clock = new THREE.Clock();
let elapsed = 0;
let dyingTimer = 0; // v1.9.3: 1.4s wipeout pause before the Game Over overlay

// FPS counter state (F toggles visibility): exponential smoothing over the
// raw frame delta, with the text refreshed ~4x per second to stay readable.
let fpsVisible = false;
let fpsSmooth = 60;
let fpsTextTimer = 0;

function frame() {
  requestAnimationFrame(frame);

  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.05); // clamp to avoid tab-switch jumps
  if (!paused) elapsed += dt; // frozen while paused (stops water/timer animation too)

  if (fpsVisible) {
    fpsSmooth += (1 / Math.max(rawDt, 1e-4) - fpsSmooth) * 0.1;
    fpsTextTimer -= rawDt;
    if (fpsTextTimer <= 0) {
      fpsTextTimer = 0.25;
      // v1.5.0: draw-call / triangle readout from the last rendered frame —
      // the fog-culling payoff is visible here (Tris drop with distance).
      const ri = renderer.info.render;
      fpsEl.textContent =
        `FPS: ${Math.round(fpsSmooth)} · Calls: ${ri.calls} · Tris: ${ri.triangles}`;
    }
  }

  // Sun + night fill follow the squad. The light position is snapped to a
  // 0.5-unit grid so sub-texel movement never makes shadows shimmer.
  const snapZ = Math.round(crowd.center.z * 2) / 2;
  sun.position.set(20, 35, snapZ + 15);
  sun.target.position.set(0, 0, snapZ);
  fill.position.set(crowd.center.x, 3.5, snapZ);

  if (state === 'playing' && !paused) {
    crowd.update(dt); // v1.10.0: continuous march, no hold-the-line halt
    projectiles.update(dt);
    effects.update(dt);
    gates.update(dt, crowd);
    pads.update(dt, crowd.center);
    barrels.update(dt, crowd.center);
    enemies.update(dt, crowd.center);

    // Squad wiped out (clashes or a -N gate) -> v1.9.3 dramatic pause:
    // halt movement/shooting, let final soldiers collapse, then Game Over.
    if (state === 'playing' && crowd.soldiers.length === 0) {
      state = 'dying';
      dyingTimer = 1.4;
      playGameOver(); // v1.6.0: slow descending fall
      bossHpEl.classList.add('hidden');
    }

    // Boss HP bar appears as the squad nears the end of the bridge
    const boss = enemies.boss;
    if (state === 'playing' && boss.alive) {
      const near = crowd.center.z < layout.bossZ + SETTINGS.boss.hudRange;
      bossHpEl.classList.toggle('hidden', !near);
      if (near) {
        bossFillEl.style.width = `${Math.max(0, (boss.hpLeft / boss.hpMax) * 100)}%`;
      }
    }

    // Elevated behind-and-above follow camera
    const follow = 1 - Math.exp(-cam.followLerp * dt);
    camera.position.x += (crowd.center.x * 0.85 - camera.position.x) * follow;
    camera.position.y = cam.height;
    camera.position.z = crowd.center.z + cam.distance;
    if (cameraShake > 0) { // v1.9.1: decaying contact-explosion shake
      camera.position.x += (Math.random() - 0.5) * cameraShake;
      camera.position.y += (Math.random() - 0.5) * cameraShake * 0.6;
      cameraShake = Math.max(0, cameraShake - dt * 1.2);
    }
    camera.lookAt(crowd.center.x, 1.2, crowd.center.z - cam.lookAhead);
  }

  // v1.9.3: dying pause — camera holds steady (no follow block above),
  // only the collapse animation + effects advance until the overlay shows.
  if (state === 'dying' && !paused) {
    dyingTimer -= dt;
    crowd.updateDying(dt);
    effects.update(dt);
    if (dyingTimer <= 0) {
      state = 'gameover';
      showOverlay('GAME OVER', 'Your squad was wiped out.', 'Play Again');
    }
  }

  // v1.9.2: after camera smoothing — Moon/Sun re-anchor to settled camera
  // position every frame, so lateral steering never clips them past far.
  bridge.update(elapsed, crowd.center.z, camera);

  refreshHud();
  // v1.4.2: plain renderer path for both day and night (bloom composer removed)
  renderer.render(scene, camera);
}

frame();