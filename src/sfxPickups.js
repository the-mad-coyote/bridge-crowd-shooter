// v1.6.2: pickup / math-gate voices split out of sfx.js (module-size rule) —
// +1 pad & upgrade pickup samples with rapid-streak pitch escalation, and the
// positive/negative gate chimes. Shares the sfx.js audio graph via the
// exported `ready` gate and `masterBus`.
import { hasSample, playSample } from './sfxSamples.js';
import { pitch, tone } from './sfxSynth.js';
import { ready, masterBus, vary } from './sfx.js';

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
    playSample(c, masterBus(), name, { rate, gain: vary(0.9, 1.1), pan: vary(-0.15, 0.15) });
    return;
  }
  const p = pitch();
  tone(c, masterBus(), 'sine', 660 * p, null, 0.07, 0.3);
  tone(c, masterBus(), 'sine', 990 * p, null, 0.09, 0.3, 0.06);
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
      playSample(c, masterBus(), name, { rate, gain: vary(0.85, 1.05), pan: vary(-0.15, 0.15) });
      return;
    }
    const p = pitch();
    tone(c, masterBus(), 'sine', 520 * p, 780 * p, 0.16, 0.32);
    tone(c, masterBus(), 'sine', 780 * p, 1170 * p, 0.18, 0.28, 0.09);
  } else {
    const p = pitch();
    tone(c, masterBus(), 'sawtooth', 220 * p, 90 * p, 0.25, 0.25);
  }
}