// v1.6.2: hybrid Web Audio sound engine — real .ogg samples (public/sfx/,
// decoded on first gesture, see sfxSamples.js) with heavy per-hit variation
// (rate / gain / pan) plus distance-based volume attenuation (distanceGain).
// Synthesized fallbacks (sfxSynth.js) cover events without samples yet. The
// AudioContext is created lazily on the first user gesture (iOS Safari
// autoplay policy), routed through a master gain into a limiter.
import { loadSamples, hasSample, playSample } from './sfxSamples.js';
import { pitch, tone, noiseHit } from './sfxSynth.js';

const STORAGE_KEY = 'bcs-muted';

let ctx = null;
let master = null;
let muted = localStorage.getItem(STORAGE_KEY) === '1';
const lastPlayed = Object.create(null);

/** Lazily create the audio graph; call from a user gesture to unlock iOS. */
function ensureCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.knee.value = 10;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    master.connect(limiter);
    limiter.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

/** Call on the first user gesture (pointerdown/keydown) to unlock playback. */
export function unlockAudio() {
  const c = ensureCtx();
  if (c) loadSamples(c); // v1.6.1: decode the real .ogg sample bank
}

export function isMuted() {
  return muted;
}

/** Toggle mute (persisted in localStorage). Returns the new muted state. */
export function toggleMute() {
  muted = !muted;
  localStorage.setItem(STORAGE_KEY, muted ? '1' : '0');
  if (!muted) ensureCtx();
  return muted;
}

/** Gate a sound: mute check + per-name cooldown. Returns the live context.
 * Exported (v1.6.2) so sibling sfx modules (sfxPickups.js) share the graph. */
export function ready(name, cooldownMs) {
  if (muted) return null;
  const now = performance.now();
  if (cooldownMs && now - (lastPlayed[name] || -1e9) < cooldownMs) return null;
  const c = ensureCtx();
  if (!c) return null;
  lastPlayed[name] = now;
  return c;
}

/** Random float in [lo, hi) — per-hit variation for the sample voices.
 * Exported (v1.6.2) for sibling sfx modules. */
export function vary(lo, hi) {
  return lo + Math.random() * (hi - lo);
}

/** Master gain bus (post-ensureCtx) — exported (v1.6.2) for sibling modules. */
export function masterBus() {
  return master;
}

/** v1.6.2: distance attenuation — 1.0 at distance <= 8, quadratic falloff to
 * a 0.08 floor at maxDist. `distance` is the Z separation in world units. */
export function distanceGain(distance, maxDist = 110) {
  const d = Math.abs(distance) || 0; // NaN/undefined → 0 (full gain)
  if (d <= 8) return 1;
  const t = Math.min(1, (d - 8) / Math.max(1, maxDist - 8));
  const falloff = 1 - t * t * 0.92; // 1.0 → 0.08
  return Math.max(0.08, falloff);
}

/** Rifle shot: real shoot01.ogg sample, heavily varied so squad volleys never
 * loop mechanically (rate 0.86–1.16, gain ±20 %, pan ±0.25, 75ms throttle). */
export function playShoot() {
  const c = ready('shoot', 75);
  if (!c) return;
  if (hasSample('shoot')) {
    playSample(c, master, 'shoot', {
      rate: vary(0.86, 1.16),
      gain: vary(0.8, 1.2),
      pan: vary(-0.25, 0.25),
    });
    return;
  }
  // Synthesized fallback: 45ms filtered noise crack + low-mid transient thump.
  const p = pitch();
  noiseHit(c, master, 0.045, 0.5, 'bandpass', 1900 * p, 700 * p);
  tone(c, master, 'triangle', 190 * p, 55, 0.06, 0.45);
}

/** v1.6.1: subtle running footstep (footstep_01.ogg) — quiet background bed
 * under the squad march (gain 0.08–0.12, rate 0.80–1.25, random pan, 120ms
 * cooldown) so it never overpowers the gunshots. */
export function playFootstep() {
  const c = ready('footstep', 120);
  if (!c) return;
  if (hasSample('footstep')) {
    playSample(c, master, 'footstep', {
      rate: vary(0.8, 1.25),
      gain: vary(0.08, 0.12),
      pan: vary(-0.5, 0.5),
    });
    return;
  }
  // Fallback: very quiet lowpassed noise tap.
  noiseHit(c, master, 0.05, 0.06, 'lowpass', 500 * pitch(), 150);
}

/** Elite riot-shield deflection: v1.6.2 plays impact01.ogg (rate 0.92–1.15,
 * 55ms cooldown) so rapid ricochets sound metallic and crisp; the synthesized
 * ping + tick remains as the pre-decode fallback. */
export function playShieldHit() {
  const c = ready('shield', 55);
  if (!c) return;
  if (hasSample('impact')) {
    playSample(c, master, 'impact', {
      rate: vary(0.92, 1.15),
      gain: vary(0.7, 0.95),
      pan: vary(-0.2, 0.2),
    });
    return;
  }
  const p = pitch();
  tone(c, master, 'square', 2400 * p, 1600 * p, 0.05, 0.12);
  noiseHit(c, master, 0.04, 0.2, 'highpass', 4000 * p);
}

/** Bullet thunk on a barrel: dull low knock. */
export function playBarrelHit() {
  const c = ready('barrelHit', 60);
  if (!c) return;
  const p = pitch();
  tone(c, master, 'sine', 150 * p, 70 * p, 0.07, 0.35);
  noiseHit(c, master, 0.05, 0.25, 'lowpass', 900 * p, 300);
}

/** Barrel explosion: v1.6.2 distance-attenuated blast. `distance` is the Z
 * separation from the squad (world units). Close-range gain is boosted ~3x
 * (clamped before the master compressor) and scales down with
 * distanceGain(distance, 120) for barrels far down the bridge. */
export function playExplosion(distance = 0) {
  const c = ready('boom', 80);
  if (!c) return;
  const gain = Math.min(3, 3 * distanceGain(distance, 120));
  if (hasSample('explosion')) {
    playSample(c, master, 'explosion', {
      rate: vary(0.88, 1.08),
      gain: gain * vary(0.9, 1.15),
      pan: vary(-0.2, 0.2),
    });
    return;
  }
  const p = pitch();
  noiseHit(c, master, 0.45, 0.7 * gain, 'lowpass', 2200 * p, 120);
  tone(c, master, 'sine', 120 * p, 35, 0.4, 0.6 * gain);
}

/** v1.6.2: regular enemy death — die01.ogg with rich variation (rate
 * 0.85–1.20, subtle stereo pan jitter, 60ms cooldown so crowd kills never
 * turn into audio mud) multiplied by distanceGain(distance, 100) so nearby
 * kills are crisp and distant kills sound softer. Synthesized thud fallback. */
export function playEnemyDie(distance = 0) {
  const c = ready('die', 60);
  if (!c) return;
  const gain = distanceGain(distance, 100);
  if (hasSample('die')) {
    playSample(c, master, 'die', {
      rate: vary(0.85, 1.2),
      gain: gain * vary(0.85, 1.1),
      pan: vary(-0.3, 0.3),
    });
    return;
  }
  const p = pitch();
  tone(c, master, 'sawtooth', 300 * p, 90 * p, 0.14, 0.3 * gain);
  noiseHit(c, master, 0.08, 0.25 * gain, 'lowpass', 1200 * p, 250);
}

/** Elite sword slash: descending bandpass noise whoosh. */
export function playSwordSlash() {
  const c = ready('slash', 150);
  if (!c) return;
  noiseHit(c, master, 0.22, 0.4, 'bandpass', 3200 * pitch(), 500);
}

/** Stage clear fanfare: rising major arpeggio. */
export function playStageClear() {
  const c = ready('clear', 500);
  if (!c) return;
  tone(c, master, 'triangle', 523, null, 0.16, 0.3);
  tone(c, master, 'triangle', 659, null, 0.16, 0.3, 0.14);
  tone(c, master, 'triangle', 784, null, 0.3, 0.32, 0.28);
  tone(c, master, 'triangle', 1047, null, 0.45, 0.3, 0.42);
}

/** Game over: slow descending minor fall. */
export function playGameOver() {
  const c = ready('over', 500);
  if (!c) return;
  tone(c, master, 'sawtooth', 330, null, 0.3, 0.2);
  tone(c, master, 'sawtooth', 262, null, 0.3, 0.2, 0.26);
  tone(c, master, 'sawtooth', 196, 98, 0.7, 0.22, 0.52);
}