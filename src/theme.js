import { SETTINGS } from './settings.js';

/**
 * Day / night theme presets. Each preset drives the sky gradient, fog,
 * hemisphere light, the sun/moon directional light and the warm night fill
 * PointLight (intensity 0 in the day preset).
 */
export const THEME_PRESETS = {
  day: {
    sky: { top: SETTINGS.sky.top, horizon: SETTINGS.sky.horizon },
    fog: { color: SETTINGS.sky.fogColor, near: SETTINGS.sky.fogNear, far: SETTINGS.sky.fogFar },
    hemi: { sky: 0xbfe3ff, ground: 0x3a5b3a, intensity: 0.9 },
    sun: { color: 0xffffff, intensity: 1.4 },
    fill: { color: 0xffa85c, intensity: 0, distance: 40 },
    water: { night: false },
  },
  night: {
    sky: { top: '#070b19', horizon: '#1c2a4a' },
    fog: { color: 0x0a1024, near: 55, far: 210 },
    hemi: { sky: 0x2a3a6a, ground: 0x0c1420, intensity: 0.35 },
    sun: { color: 0x9db4ff, intensity: 0.55 }, // cool moonlight
    fill: { color: 0xffa85c, intensity: 55, distance: 40 }, // warm campfire glow over the squad
    water: { night: true }, // moonlit water: silver glints + starfield + crimson tint
  },
};

const STORAGE_KEY = 'bcs-theme';
const MODES = ['day', 'night', 'system'];

/**
 * Three-way theme switcher (day / night / system). The chosen mode is
 * persisted in localStorage; `'system'` follows `prefers-color-scheme: dark`
 * and re-applies live when the OS setting changes.
 */
export class ThemeManager {
  /**
   * @param {(resolved: 'day' | 'night', preset: object, mode: string) => void} onApply
   *   Called on construction and on every mode/system change with the
   *   resolved theme name, its preset and the raw mode.
   */
  constructor(onApply) {
    this.onApply = onApply;
    this.mode = 'system';
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (MODES.includes(saved)) this.mode = saved;
    } catch {
      // Storage unavailable (e.g. private browsing) — fall back to system.
    }
    this._mql = window.matchMedia('(prefers-color-scheme: dark)');
    this._mql.addEventListener('change', () => {
      if (this.mode === 'system') this.apply();
    });
    this.apply();
  }

  /** Resolve the active mode to a concrete theme name. */
  resolve() {
    if (this.mode === 'system') return this._mql.matches ? 'night' : 'day';
    return this.mode;
  }

  /** Switch mode (persisted) and re-apply. No-op for unknown or same modes. */
  setMode(mode) {
    if (!MODES.includes(mode) || mode === this.mode) return;
    this.mode = mode;
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // Storage unavailable — the mode still applies for this session.
    }
    this.apply();
  }

  /** Push the resolved preset to the game (lights, sky, fog, HUD). */
  apply() {
    const resolved = this.resolve();
    this.onApply(resolved, THEME_PRESETS[resolved], this.mode);
  }
}