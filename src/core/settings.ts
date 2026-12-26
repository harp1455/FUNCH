// The player's settings (메뉴 › 설정, spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md §4):
// how fast story text types out, how long auto waits, how 막기 is judged and whether 회상 shows a
// locked 결속 장면's blurred picture and teaser (통합 할 일 5), and who stands in the lobby (the 대표
// 동료 a team chip picks, critique 66). Kept under their own key beside the save, so
// a new game or a broken save never loses them; anything unreadable falls back to the defaults.
// Pure: no Phaser.
import type { Tuning } from './tuning';

/** A three-step speed. */
export type Speed = 'slow' | 'normal' | 'fast';

/**
 * How 막기 is judged in battle (spec 2026-12-22-battle-break §2): by the tap, by the tap with more
 * room, or met well enough by itself.
 */
export type BlockAssist = 'tap' | 'easy' | 'auto';

/** Whether 회상 shows a locked 결속 장면's blurred picture and one-line teaser. */
export type LockedPreview = 'on' | 'off';

/** The settings a player can change. */
export type Settings = {
  textSpeed: Speed;
  autoSpeed: Speed;
  block: BlockAssist;
  lockedPreview: LockedPreview;
  /**
   * The character id the player put in the lobby (a team chip tap), who then also greets; absent
   * until the player picks one. Kept per device: a new game keeps it while he is on its roster.
   */
  lobbyRep?: string;
};

/** Storage key of the settings (the same store as the save). */
export const SETTINGS_KEY = 'funch.settings';

/** The settings of a new install. */
export const DEFAULT_SETTINGS: Settings = { textSpeed: 'normal', autoSpeed: 'normal', block: 'tap', lockedPreview: 'on' };

/** The three steps in menu order, with their labels. */
export const SPEEDS: readonly { id: Speed; label: string }[] = [
  { id: 'slow', label: '느리게' }, { id: 'normal', label: '보통' }, { id: 'fast', label: '빠르게' },
];

/** The 막기 settings in menu order, with their labels. */
export const BLOCK_ASSISTS: readonly { id: BlockAssist; label: string }[] = [
  { id: 'tap', label: '직접' }, { id: 'easy', label: '넉넉하게' }, { id: 'auto', label: '자동' },
];

/** The locked-preview settings in menu order, with their labels. */
export const LOCKED_PREVIEWS: readonly { id: LockedPreview; label: string }[] = [
  { id: 'on', label: '보이기' }, { id: 'off', label: '숨기기' },
];

/** A character id as the lobby pick stores it. */
const REP_ID = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;

/** How much longer than config the 막기 windows are with `easy`. */
const EASY_BLOCK = 1.8;

/** Typing speed factor on config textSpeed, per step. */
const TEXT_FACTOR: Record<Speed, number> = { slow: 0.6, normal: 1, fast: 1.8 };
/** Auto's wait factor on config autoWaitBaseMs / autoWaitPerCharMs, per step (fast waits less). */
const AUTO_FACTOR: Record<Speed, number> = { slow: 1.5, normal: 1, fast: 0.55 };

const isAssist = (v: unknown): v is BlockAssist => BLOCK_ASSISTS.some((a) => a.id === v);
const isSpeed = (v: unknown): v is Speed => v === 'slow' || v === 'normal' || v === 'fast';
const isPreview = (v: unknown): v is LockedPreview => v === 'on' || v === 'off';
const isRep = (v: unknown): v is string => typeof v === 'string' && v.length <= 64 && REP_ID.test(v);

/**
 * Settings from their stored text; a missing, broken or partial one fills in from the defaults.
 * @example parseSettings(await store.get(SETTINGS_KEY))
 */
export function parseSettings(text: string | null): Settings {
  try {
    const v = text === null ? null : (JSON.parse(text) as Partial<Record<keyof Settings, unknown>> | null);
    const out: Settings = {
      textSpeed: isSpeed(v?.textSpeed) ? v.textSpeed : DEFAULT_SETTINGS.textSpeed,
      autoSpeed: isSpeed(v?.autoSpeed) ? v.autoSpeed : DEFAULT_SETTINGS.autoSpeed,
      block: isAssist(v?.block) ? v.block : DEFAULT_SETTINGS.block,
      lockedPreview: isPreview(v?.lockedPreview) ? v.lockedPreview : DEFAULT_SETTINGS.lockedPreview,
    };
    if (isRep(v?.lobbyRep)) out.lobbyRep = v.lobbyRep;
    return out;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * The tuning the game plays with under `s`: config's text speed, auto waits and 막기 windows scaled per step.
 * @example ctx.tuning = applySettings(baseTuning, settings)
 */
export function applySettings(base: Tuning, s: Settings): Tuning {
  const a = AUTO_FACTOR[s.autoSpeed], room = s.block === 'easy' ? EASY_BLOCK : 1;
  return {
    ...base,
    textSpeed: base.textSpeed * TEXT_FACTOR[s.textSpeed],
    autoWaitBaseMs: Math.round(base.autoWaitBaseMs * a),
    autoWaitPerCharMs: Math.round(base.autoWaitPerCharMs * a),
    blockGoodMs: base.blockGoodMs * room,
    blockPerfectMs: base.blockPerfectMs * room,
  };
}
