// v1.6.1: real .ogg sample bank for the SFX engine (src/sfx.js). Buffers are
// fetched + decoded into Web Audio AudioBuffers on the first user gesture
// (unlockAudio); until they arrive, sfx.js falls back to its synthesized
// voices so gameplay audio is never silent.
const SAMPLE_URLS = {
  shoot: '/sfx/shoot01.ogg',
  footstep: '/sfx/footstep_01.ogg',
  pickup01: '/sfx/pickup01.ogg',
  pickup02: '/sfx/pickup02.ogg',
  explosion: '/sfx/explosion01.ogg',
  impact: '/sfx/impact01.ogg', // v1.6.2: shield ricochets
  die: '/sfx/die01.ogg', // v1.6.2: enemy deaths
};

const buffers = Object.create(null);
let loadStarted = false;

/** Fetch + decode every sample once; failures simply leave the synth fallback. */
export function loadSamples(ctx) {
  if (loadStarted) return;
  loadStarted = true;
  for (const [name, url] of Object.entries(SAMPLE_URLS)) {
    fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
      .then((data) => ctx.decodeAudioData(data))
      .then((buf) => {
        buffers[name] = buf;
      })
      .catch(() => {
        /* keep the synthesized fallback for this sound */
      });
  }
}

/** True when the named sample buffer is decoded and ready to play. */
export function hasSample(name) {
  return buffers[name] != null;
}

/**
 * Play a decoded sample with per-hit variation: playbackRate (pitch), gain and
 * stereo pan are randomized by the caller so rapid volleys never sound like a
 * machine loop. Returns false when the sample is unavailable (caller falls
 * back to synthesis).
 */
export function playSample(ctx, dest, name, { rate = 1, gain = 1, pan = 0 } = {}) {
  const buf = buffers[name];
  if (!buf) return false;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(g);
  if (ctx.createStereoPanner && pan !== 0) {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p);
    p.connect(dest);
  } else {
    g.connect(dest);
  }
  src.start(t);
  return true;
}
