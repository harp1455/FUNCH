// The player's settings (메뉴 › 설정, spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md §4):
// how fast story text types out and how long auto waits. Kept under their own key beside the save, so
// a new game or a broken save never loses them; anything unreadable falls back to the defaults.
// Pure: no Phaser.
import type { Tuning } from './tuning';

/** A three-step speed. */
export type Speed = 'slow' | 'normal' | 'fast';

/** The settings a player can change. */
export type Settings = { textSpeed: Speed; autoSpeed: Speed };

/** Storage key of the settings (the same store as the save). */
export const SETTINGS_KEY = 'funch.settings';

/** The settings of a new install. */
export const DEFAULT_SETTINGS: Settings = { textSpeed: 'normal', autoSpeed: 'normal' };

/** The three steps in menu order, with their labels. */
export const SPEEDS: readonly { id: Speed; label: string }[] = [
  { id: 'slow', label: '느리게' }, { id: 'normal', label: '보통' }, { id: 'fast', label: '빠르게' },
];

/** Typing speed factor on config textSpeed, per step. */
const TEXT_FACTOR: Record<Speed, number> = { slow: 0.6, normal: 1, fast: 1.8 };
/** Auto's wait factor on config autoWaitBaseMs / autoWaitPerCharMs, per step (fast waits less). */
const AUTO_FACTOR: Record<Speed, number> = { slow: 1.5, normal: 1, fast: 0.55 };

const isSpeed = (v: unknown): v is Speed => v === 'slow' || v === 'normal' || v === 'fast';

/**
 * Settings from their stored text; a missing, broken or partial one fills in from the defaults.
 * @example parseSettings(await store.get(SETTINGS_KEY))
 */
export function parseSettings(text: string | null): Settings {
  try {
    const v = text === null ? null : (JSON.parse(text) as Partial<Record<keyof Settings, unknown>> | null);
    return {
      textSpeed: isSpeed(v?.textSpeed) ? v.textSpeed : DEFAULT_SETTINGS.textSpeed,
      autoSpeed: isSpeed(v?.autoSpeed) ? v.autoSpeed : DEFAULT_SETTINGS.autoSpeed,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * The tuning the game plays with under `s`: config's text speed and auto waits scaled per step.
 * @example ctx.tuning = applySettings(baseTuning, settings)
 */
export function applySettings(base: Tuning, s: Settings): Tuning {
  const a = AUTO_FACTOR[s.autoSpeed];
  return {
    ...base,
    textSpeed: base.textSpeed * TEXT_FACTOR[s.textSpeed],
    autoWaitBaseMs: Math.round(base.autoWaitBaseMs * a),
    autoWaitPerCharMs: Math.round(base.autoWaitPerCharMs * a),
  };
}
