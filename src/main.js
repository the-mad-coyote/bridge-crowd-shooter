import * as THREE from 'three';
import { SETTINGS, GAME_VERSION, bridgeConfigForStage } from './settings.js';
import { Bridge } from './bridge.js';
import { Crowd } from './crowd.js';
import { ProjectileSystem } from './projectiles.js';
import { Effects } from './effects.js';
import { GateManager } from './gates.js';
import { EnemyManager, BarrelManager } from './enemies/index.js';
import { buildLevelLayout } from './level.js';
import { PadTrack } from './pads.js';

// --- Renderer / scene / camera -------------------------------------------------
document.title = `Bridge Crowd Shooter v${GAME_VERSION}`;
const app = document.getElementById('app');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();

const cam = SETTINGS.camera;
const camera = new THREE.PerspectiveCamera(
  cam.fov,
  window.innerWidth / window.innerHeight,
  0.1,
  500
);
camera.position.set(0, cam.height, SETTINGS.crowd.startZ + cam.distance);

// --- Lights --------------------------------------------------------------------
const hemi = new THREE.HemisphereLight(0xbfe3ff, 0x3a5b3a, 0.9);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(20, 35, 15);
scene.add(sun);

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
projectiles.onHit = (pos) => barrels.hitTest(pos) || enemies.hitTest(pos);

// Score awards (values in SETTINGS.score)
enemies.onEnemyKilled = () => { score += SETTINGS.score.enemyKill; };
barrels.onBarrelDestroyed = () => { score += SETTINGS.score.barrel; };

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

// Subtle version tag in the HUD corner + start screen sub-line
versionLabelEl.textContent = `v${GAME_VERSION}`;

let state = 'start'; // 'start' | 'playing' | 'victory' | 'gameover'
let paused = false; // P-key pause toggle (only meaningful while playing)
let debugMode = false; // G-key developer debug mode (0 = spawn Super Soldier)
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

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
    keys.left = true;
    applyKeyDir();
  } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
    keys.right = true;
    applyKeyDir();
  } else if (e.code === 'KeyP' && state === 'playing') {
    // Pause toggle: freezes movement, shooting, enemies and timers in place
    paused = !paused;
    pauseOverlayEl.classList.toggle('hidden', !paused);
  } else if (e.code === 'KeyF') {
    // FPS counter toggle (top-left overlay, smoothed frame-rate readout)
    fpsVisible = !fpsVisible;
    fpsEl.classList.toggle('hidden', !fpsVisible);
  } else if (e.code === 'KeyG') {
    // Developer debug mode toggle (top-HUD indicator + number-key hooks)
    debugMode = !debugMode;
    debugEl.classList.toggle('hidden', !debugMode);
  } else if (debugMode && e.code === 'Digit0') {
    // Spawn a Super Soldier right in front of the squad (x = 0) for testing
    if (state === 'playing') enemies.spawnDebugElite(0, crowd.center.z - 25);
  } else if (debugMode && e.code.startsWith('Digit')) {
    // Digits 1-9: reserved hooks for future debug enemy types (clean no-op)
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

// --- Resize ------------------------------------------------------------------------
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Main loop ------------------------------------------------------------------------
const clock = new THREE.Clock();
let elapsed = 0;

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
      fpsEl.textContent = `FPS: ${Math.round(fpsSmooth)}`;
    }
  }

  // Water keeps following the squad even on the start screen
  bridge.update(elapsed, crowd.center.z);

  if (state === 'playing' && !paused) {
    crowd.update(dt);
    projectiles.update(dt);
    effects.update(dt);
    gates.update(dt, crowd);
    pads.update(dt, crowd.center);
    barrels.update(dt, crowd.center);
    enemies.update(dt, crowd.center);

    // Squad wiped out (clashes or a -N gate) -> game over
    if (state === 'playing' && crowd.soldiers.length === 0) {
      state = 'gameover';
      bossHpEl.classList.add('hidden');
      showOverlay('GAME OVER', 'Your squad was wiped out.', 'Play Again');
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
    camera.lookAt(crowd.center.x, 1.2, crowd.center.z - cam.lookAhead);
  }

  refreshHud();
  renderer.render(scene, camera);
}

frame();