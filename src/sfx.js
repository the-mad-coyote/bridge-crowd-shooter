// v1.6.0: procedural Web Audio API sound engine — no audio assets, every SFX
// is synthesized live. The AudioContext is created lazily on the first user
// gesture (iOS Safari autoplay policy), routed through a master gain into a
// DynamicsCompressorNode limiter. Mute state persists in localStorage.
const STORAGE_KEY = 'bcs-muted';

let ctx = null;
let master = null;
let noiseBuf = null;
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
  ensureCtx();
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

/** Random pitch multiplier in ±12% — desyncs repeated one-shots. */
function pitch() {
  return 1 + (Math.random() * 2 - 1) * 0.12;
}

/** Shared 1s white-noise buffer, reused by every noise-based SFX. */
function noise(c) {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

/** One oscillator voice: optional exponential freq glide + AD envelope. */
function tone(c, type, freq, endFreq, dur, vol, when = 0) {
  const t = c.currentTime + when;
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(Math.max(endFreq, 1), t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** One filtered noise burst voice (bandpass/lowpass/highpass sweep). */
function noiseHit(c, dur, vol, filterType, freq, endFreq, when = 0) {
  const t = c.currentTime + when;
  const src = c.createBufferSource();
  src.buffer = noise(c);
  src.loop = true;
  const f = c.createBiquadFilter();
  f.type = filterType;
  f.frequency.setValueAtTime(freq, t);
  if (endFreq) f.frequency.exponentialRampToValueAtTime(Math.max(endFreq, 20), t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f);
  f.connect(g);
  g.connect(master);
  src.start(t, Math.random());
  src.stop(t + dur + 0.02);
}

/** Rifle shot: 45ms filtered noise crack + low-mid transient thump (55ms throttle). */
export function playShoot() {
  const c = ready('shoot', 55);
  if (!c) return;
  const p = pitch();
  noiseHit(c, 0.045, 0.5, 'bandpass', 1900 * p, 700 * p);
  tone(c, 'triangle', 190 * p, 55, 0.06, 0.45);
}

/** +1 pad / upgrade pickup: quick rising two-note blip. */
export function playPickup() {
  const c = ready('pickup', 60);
  if (!c) return;
  const p = pitch();
  tone(c, 'sine', 660 * p, null, 0.07, 0.3);
  tone(c, 'sine', 990 * p, null, 0.09, 0.3, 0.06);
}

/** Math gate: bright rising chime (positive panel) or low buzz (negative). */
export function playGate(isPositive) {
  const c = ready(isPositive ? 'gate+' : 'gate-', 100);
  if (!c) return;
  const p = pitch();
  if (isPositive) {
    tone(c, 'sine', 520 * p, 780 * p, 0.16, 0.32);
    tone(c, 'sine', 780 * p, 1170 * p, 0.18, 0.28, 0.09);
  } else {
    tone(c, 'sawtooth', 220 * p, 90 * p, 0.25, 0.25);
  }
}

/** Elite riot-shield deflection: short metallic ping + tick. */
export function playShieldHit() {
  const c = ready('shield', 80);
  if (!c) return;
  const p = pitch();
  tone(c, 'square', 2400 * p, 1600 * p, 0.05, 0.12);
  noiseHit(c, 0.04, 0.2, 'highpass', 4000 * p);
}

/** Bullet thunk on a barrel: dull low knock. */
export function playBarrelHit() {
  const c = ready('barrelHit', 60);
  if (!c) return;
  const p = pitch();
  tone(c, 'sine', 150 * p, 70 * p, 0.07, 0.35);
  noiseHit(c, 0.05, 0.25, 'lowpass', 900 * p, 300);
}

/** Barrel explosion: noise blast with a falling lowpass + sub thump. */
export function playExplosion() {
  const c = ready('boom', 80);
  if (!c) return;
  const p = pitch();
  noiseHit(c, 0.45, 0.7, 'lowpass', 2200 * p, 120);
  tone(c, 'sine', 120 * p, 35, 0.4, 0.6);
}

/** Elite sword slash: descending bandpass noise whoosh. */
export function playSwordSlash() {
  const c = ready('slash', 150);
  if (!c) return;
  noiseHit(c, 0.22, 0.4, 'bandpass', 3200 * pitch(), 500);
}

/** Stage clear fanfare: rising major arpeggio. */
export function playStageClear() {
  const c = ready('clear', 500);
  if (!c) return;
  tone(c, 'triangle', 523, null, 0.16, 0.3);
  tone(c, 'triangle', 659, null, 0.16, 0.3, 0.14);
  tone(c, 'triangle', 784, null, 0.3, 0.32, 0.28);
  tone(c, 'triangle', 1047, null, 0.45, 0.3, 0.42);
}

/** Game over: slow descending minor fall. */
export function playGameOver() {
  const c = ready('over', 500);
  if (!c) return;
  tone(c, 'sawtooth', 330, null, 0.3, 0.2);
  tone(c, 'sawtooth', 262, null, 0.3, 0.2, 0.26);
  tone(c, 'sawtooth', 196, 98, 0.7, 0.22, 0.52);
}