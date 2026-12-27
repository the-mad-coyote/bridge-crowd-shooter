import * as THREE from 'three';
import { SETTINGS } from './settings.js';

/** Wooden plank texture for the bridge deck (procedural, no image files). */
export function makePlankTexture(base, dark) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);

  const plankH = 32;
  for (let y = 0; y < 256; y += plankH) {
    // seam between planks
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, y, 256, 2);
    // per-plank tint variation
    ctx.fillStyle = `rgba(0,0,0,${0.04 + Math.random() * 0.1})`;
    ctx.fillRect(0, y + 2, 256, plankH - 2);
    // grain streaks
    for (let i = 0; i < 22; i++) {
      ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.09})`;
      ctx.fillRect(
        Math.random() * 256,
        y + 3 + Math.random() * (plankH - 5),
        18 + Math.random() * 46,
        1
      );
    }
    // occasional nail dots
    ctx.fillStyle = dark;
    ctx.fillRect(6, y + plankH / 2, 3, 3);
    ctx.fillRect(247, y + plankH / 2, 3, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Vertical gradient sky texture used as scene.background. */
export function makeSkyTexture(topColor, horizonColor) {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, topColor);
  grad.addColorStop(0.65, horizonColor);
  grad.addColorStop(1, horizonColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft radial glow texture (muzzle flashes, hit sparks, bullets). */
export function makeGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Canvas-rendered text as a sprite (used later for HP counters / gate labels).
 * Returns a THREE.Sprite whose world scale keeps the text readable.
 */
export function makeTextSprite(text, { fontSize = 64, color = '#ffffff', outline = 'rgba(0,0,0,0.85)', worldHeight = 1 } = {}) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `800 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
  ctx.font = font;
  const metrics = ctx.measureText(text);
  const pad = Math.round(fontSize * 0.35);
  canvas.width = Math.ceil(metrics.width) + pad * 2;
  canvas.height = fontSize + pad * 2;

  // Re-set font after resize (resizing a canvas resets its context state)
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = outline;
  ctx.lineWidth = Math.round(fontSize * 0.16);
  ctx.strokeText(text, canvas.width / 2, canvas.height / 2);
  ctx.fillStyle = color;
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(worldHeight * (canvas.width / canvas.height), worldHeight, 1);
  return sprite;
}

/** Striped wooden barrel texture (procedural). */
export function makeBarrelTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#a8703f';
  ctx.fillRect(0, 0, 128, 128);

  // Vertical staves
  for (let x = 0; x < 128; x += 16) {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(x, 0, 2, 128);
    ctx.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.12})`;
    ctx.fillRect(x + 2, 0, 14, 128);
  }

  // Metal bands
  for (const y of [18, 96]) {
    ctx.fillStyle = '#4a4a52';
    ctx.fillRect(0, y, 128, 13);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(0, y + 2, 128, 3);
  }

  // Hazard chevrons in the middle
  ctx.fillStyle = 'rgba(230,180,40,0.85)';
  for (let x = -16; x < 144; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 52);
    ctx.lineTo(x + 12, 52);
    ctx.lineTo(x + 24, 76);
    ctx.lineTo(x + 12, 76);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** True when z falls inside one of the bridge divider sections (v1.8.0 dedup).
 *  v1.9.9: `margin` pads both ends (±0.9 by default) so enemies/squad treat
 *  the -Z tip as blocked until 0.9 units clear past it. */
export function inDividerSection(z, margin = 0.9) {
  for (const sec of SETTINGS.bridge.dividerSections) {
    if (z <= sec.zStart + margin && z >= sec.zEnd - margin) return true;
  }
  return false;
}

/** Clamp a number to [min, max]. */
export function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}