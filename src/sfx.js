// v1.6.1: hybrid Web Audio sound engine — real .ogg samples (public/sfx/,
// decoded on first gesture, see sfxSamples.js) with heavy per-hit variation
// (playbackRate / gain / stereo pan) for shoot, footstep, pickup and
// explosion; synthesized fallbacks (sfxSynth.js) remain for events without
// samples yet and until the samples finish decoding. The AudioContext is
// created lazily on the first user gesture (iOS Safari autoplay policy),
// routed through a master gain into a DynamicsCompressorNode limiter.
// Mute state persists in localStorage.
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

/** Gate a sound: mute check + per-name cooldown. Returns the live context. */
function ready(name, cooldownMs) {
  if (muted) return null;
  const now = performance.now();
  if (cooldownMs && now - (lastPlayed[name] || -1e9) < cooldownMs) return null;
  const c = ensureCtx();
  if (!c) return null;
  lastPlayed[name] = now;
  return c;
}

/** Random float in [lo, hi) — per-hit variation for the sample voices. */
function vary(lo, hi) {
  return lo + Math.random() * (hi - lo);
}

// v1.6.1: rapid +1 pad / blue-gate streak tracker — consecutive pickups within
// 1.4s escalate the sample pitch slightly, resetting after a quiet gap.
let pickupStreak = 0;
let lastPickupAt = -1e9;

function streakRate() {
  const now = performance.now();
  pickupStreak = now - lastPickupAt < 1400 ? Math.min(pickupStreak + 1, 8) : 0;
  lastPickupAt = now;
  return 1 + pickupStreak * 0.035;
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

/** +1 pad / upgrade pickup: pickup01/pickup02 sample chosen at random, with a
 * slight pitch escalation on rapid streaks; synthesized blip as fallback. */
export function playPickup() {
  const c = ready('pickup', 60);
  if (!c) return;
  const rate = streakRate();
  if (hasSample('pickup01') || hasSample('pickup02')) {
    const name = hasSample('pickup02') && (!hasSample('pickup01') || Math.random() < 0.5)
      ? 'pickup02'
      : 'pickup01';
    playSample(c, master, name, { rate, gain: vary(0.9, 1.1), pan: vary(-0.15, 0.15) });
    return;
  }
  const p = pitch();
  tone(c, master, 'sine', 660 * p, null, 0.07, 0.3);
  tone(c, master, 'sine', 990 * p, null, 0.09, 0.3, 0.06);
}

/** Math gate: positive panels play the pickup sample (streak-escalated);
 * negative panels keep the synthesized low buzz. */
export function playGate(isPositive) {
  const c = ready(isPositive ? 'gate+' : 'gate-', 100);
  if (!c) return;
  if (isPositive) {
    const rate = streakRate();
    if (hasSample('pickup01') || hasSample('pickup02')) {
      const name = hasSample('pickup02') && (!hasSample('pickup01') || Math.random() < 0.5)
        ? 'pickup02'
        : 'pickup01';
      playSample(c, master, name, { rate, gain: vary(0.85, 1.05), pan: vary(-0.15, 0.15) });
      return;
    }
    const p = pitch();
    tone(c, master, 'sine', 520 * p, 780 * p, 0.16, 0.32);
    tone(c, master, 'sine', 780 * p, 1170 * p, 0.18, 0.28, 0.09);
  } else {
    const p = pitch();
    tone(c, master, 'sawtooth', 220 * p, 90 * p, 0.25, 0.25);
  }
}

/** Elite riot-shield deflection: short metallic ping + tick. */
export function playShieldHit() {
  const c = ready('shield', 80);
  if (!c) return;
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

/** Barrel explosion: real explosion01.ogg sample (rate 0.88–1.08) with the
 * synthesized noise blast + sub thump as fallback. */
export function playExplosion() {
  const c = ready('boom', 80);
  if (!c) return;
  if (hasSample('explosion')) {
    playSample(c, master, 'explosion', { rate: vary(0.88, 1.08), gain: vary(0.9, 1.15), pan: vary(-0.2, 0.2) });
    return;
  }
  const p = pitch();
  noiseHit(c, master, 0.45, 0.7, 'lowpass', 2200 * p, 120);
  tone(c, master, 'sine', 120 * p, 35, 0.4, 0.6);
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