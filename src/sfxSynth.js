// v1.6.1: synthesized Web Audio voices — the clean fallback layer for SFX
// without .ogg samples (shield ricochet, red gate, sword slash) and for the
// brief window before the sample bank finishes decoding. Shared by sfx.js.

/** Random pitch multiplier in ±12% — desyncs repeated one-shots. */
export function pitch() {
  return 1 + (Math.random() * 2 - 1) * 0.12;
}

let noiseBuf = null;

/** Shared 1s white-noise buffer, reused by every noise-based SFX. */
export function noise(c) {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

/** One oscillator voice: optional exponential freq glide + AD envelope. */
export function tone(c, master, type, freq, endFreq, dur, vol, when = 0) {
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
export function noiseHit(c, master, dur, vol, filterType, freq, endFreq, when = 0) {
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