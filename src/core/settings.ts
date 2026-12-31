// The player's settings (메뉴 › 설정, spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md §4):
// how fast story text types out, how long auto waits, how 막기 is judged and whether 회상 shows a
// locked 결속 장면's blurred picture and teaser (통합 할 일 5), and who stands in the lobby (the 대표
// 동료 a team chip picks, critique 66), and the battle's AUTO and 2× as last left (critique 42, 통합
// 할 일 10: applied from a save's second hunt, battleStart), the dialogue's type size and whether a battle's
// field (and a story's `[화면: 흔들림]`) shakes (critique 31, 53; 통합 할 일 10, 13), and whether the story lowers its window over a new CG
// (CG 감상, critique 새2, 통합 할 일 9), whether CGs and scene thumbnails stay hidden (공공장소 가리기,
// critique 45), which seen CG stands behind the lobby and the care room (통합 할 일 9 §4) and how loud
// the music and the sound effects play (소리, 통합 할 일 13). Kept under their own key beside the save, so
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

/** The dialogue window's type: the usual size, or large (theme text dialogueLarge, the window grown upward). */
export type TextSize = 'normal' | 'large';

/** Whether a battle's field shakes on a landed hit, and a story's screen on `[화면: 흔들림]`. */
export type Shake = 'on' | 'off';

/** CG 감상: whether the story lowers its window when a new CG comes in (off: the window goes sheer over it). */
export type CgView = 'on' | 'off';

/** 공공장소 가리기: on, no CG or scene thumbnail shows anywhere (spec 2026-12-28-cg-viewing-design §4). */
export type Cover = 'on' | 'off';

/** 소리: how loud the music and the sound effects play; off, no sound device is made at all (spec 2026-12-30-sound-design rule 2). */
export type Sound = 'off' | 'low' | 'normal';

/** The settings a player can change. */
export type Settings = {
  textSpeed: Speed;
  autoSpeed: Speed;
  block: BlockAssist;
  lockedPreview: LockedPreview;
  /** The dialogue window's type size (대사 글자 크기). */
  textSize: TextSize;
  /** The battle field's shake on a landed hit, and the story's on `[화면: 흔들림]` (화면 흔들림); off, they stand still. */
  shake: Shake;
  /** CG 감상; off (the default), the window only goes sheer over a CG, as before. */
  cgView: CgView;
  /** 공공장소 가리기; off (the default), CGs and thumbnails show as before. */
  cover: Cover;
  /** 소리; 보통 (the default) plays at config volume, 작게 at volumeLow, 끄기 not at all. */
  sound: Sound;
  /**
   * The character id the player put in the lobby (a team chip tap), who then also greets; absent
   * until the player picks one. Kept per device: a new game keeps it while he is on its roster.
   */
  lobbyRep?: string;
  /** AUTO as the player last left it in battle; absent until he first presses it (battleStart). */
  battleAuto?: boolean;
  /** 2× as the player last left it in battle; absent until he first presses 1× or 2× (battleStart). */
  battleFast?: boolean;
  /**
   * The CG key the player made the lobby's and care room's backdrop (the album's 배경으로); absent
   * until he picks one. It shows only while that CG is in the album and 가리기 is off (core/album.ts albumStage).
   */
  stageCg?: string;
};

/** Storage key of the settings (the same store as the save). */
export const SETTINGS_KEY = 'funch.settings';

/** The settings of a new install. */
export const DEFAULT_SETTINGS: Settings = { textSpeed: 'normal', autoSpeed: 'normal', block: 'tap', lockedPreview: 'on', textSize: 'normal', shake: 'on', cgView: 'off', cover: 'off', sound: 'normal' };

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

/** The dialogue type sizes in menu order, with their labels. */
export const TEXT_SIZES: readonly { id: TextSize; label: string }[] = [
  { id: 'normal', label: '보통' }, { id: 'large', label: '크게' },
];

/** The shake settings in menu order, with their labels. */
export const SHAKES: readonly { id: Shake; label: string }[] = [
  { id: 'on', label: '켜기' }, { id: 'off', label: '끄기' },
];

/** The CG 감상 settings in menu order, with their labels. */
export const CG_VIEWS: readonly { id: CgView; label: string }[] = [
  { id: 'on', label: '켜기' }, { id: 'off', label: '끄기' },
];

/** The 공공장소 가리기 settings in menu order, with their labels. */
export const COVERS: readonly { id: Cover; label: string }[] = [
  { id: 'on', label: '켜기' }, { id: 'off', label: '끄기' },
];

/** The 소리 settings in menu order, quietest first, with their labels. */
export const SOUNDS: readonly { id: Sound; label: string }[] = [
  { id: 'off', label: '끄기' }, { id: 'low', label: '작게' }, { id: 'normal', label: '보통' },
];

/** A character id as the lobby pick stores it. */
const REP_ID = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;

/** A picture key as the backdrop pick stores it (a script line's `cg`, the file name without its extension). */
const PICTURE_KEY = /^[A-Za-z0-9_-]{1,128}$/;

/** How much longer than config the 막기 windows are with `easy`. */
const EASY_BLOCK = 1.8;

/** Typing speed factor on config textSpeed, per step. */
const TEXT_FACTOR: Record<Speed, number> = { slow: 0.6, normal: 1, fast: 1.8 };
/** Auto's wait factor on config autoWaitBaseMs / autoWaitPerCharMs, per step (fast waits less). */
const AUTO_FACTOR: Record<Speed, number> = { slow: 1.5, normal: 1, fast: 0.55 };

const isAssist = (v: unknown): v is BlockAssist => BLOCK_ASSISTS.some((a) => a.id === v);
const isSpeed = (v: unknown): v is Speed => v === 'slow' || v === 'normal' || v === 'fast';
const isPreview = (v: unknown): v is LockedPreview => v === 'on' || v === 'off';
const isTextSize = (v: unknown): v is TextSize => v === 'normal' || v === 'large';
const isShake = (v: unknown): v is Shake => v === 'on' || v === 'off';
const isCgView = (v: unknown): v is CgView => v === 'on' || v === 'off';
const isCover = (v: unknown): v is Cover => v === 'on' || v === 'off';
const isSound = (v: unknown): v is Sound => v === 'off' || v === 'low' || v === 'normal';
const isPicture = (v: unknown): v is string => typeof v === 'string' && PICTURE_KEY.test(v);
const isRep = (v: unknown): v is string => typeof v === 'string' && v.length <= 64 && REP_ID.test(v);

/**
 * Settings from their stored text; a missing, broken or partial one fills in from the defaults.
 * @example parseSettings(await store.get(SETTINGS_KEY))
 */
export function parseSettings(text: string | null, unreadable?: () => void): Settings {
  try {
    const v = text === null ? null : (JSON.parse(text) as Partial<Record<keyof Settings, unknown>> | null);
    if (text !== null && (!v || typeof v !== 'object' || Array.isArray(v) || ('cover' in v && !isCover(v.cover)))) unreadable?.();
    const out: Settings = {
      textSpeed: isSpeed(v?.textSpeed) ? v.textSpeed : DEFAULT_SETTINGS.textSpeed,
      autoSpeed: isSpeed(v?.autoSpeed) ? v.autoSpeed : DEFAULT_SETTINGS.autoSpeed,
      block: isAssist(v?.block) ? v.block : DEFAULT_SETTINGS.block,
      lockedPreview: isPreview(v?.lockedPreview) ? v.lockedPreview : DEFAULT_SETTINGS.lockedPreview,
      textSize: isTextSize(v?.textSize) ? v.textSize : DEFAULT_SETTINGS.textSize,
      shake: isShake(v?.shake) ? v.shake : DEFAULT_SETTINGS.shake,
      cgView: isCgView(v?.cgView) ? v.cgView : DEFAULT_SETTINGS.cgView,
      cover: isCover(v?.cover) ? v.cover : DEFAULT_SETTINGS.cover,
      sound: isSound(v?.sound) ? v.sound : DEFAULT_SETTINGS.sound,
    };
    if (isRep(v?.lobbyRep)) out.lobbyRep = v.lobbyRep;
    if (typeof v?.battleAuto === 'boolean') out.battleAuto = v.battleAuto;
    if (typeof v?.battleFast === 'boolean') out.battleFast = v.battleFast;
    if (isPicture(v?.stageCg)) out.stageCg = v.stageCg;
    return out;
  } catch {
    unreadable?.();
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * How a hunt's battles start, AUTO and 2×: the session's own while one launch goes on (`carried`,
 * the last run's), else the ones `s` remembers, but never on a save's first hunt (critique 42: it
 * opens manual at 1× so the first battles teach; settings outlive 데이터 초기화, the save does not).
 * @example battleStart(ctx.settings, prev, foughtBefore(ctx.progress, ctx.pack)) // { auto: true, fast: false }
 */
export function battleStart(s: Pick<Settings, 'battleAuto' | 'battleFast'>, carried: { auto: boolean; fast: boolean } | null, fought: boolean): { auto: boolean; fast: boolean } {
  if (carried) return { auto: carried.auto, fast: carried.fast };
  return fought ? { auto: s.battleAuto ?? false, fast: s.battleFast ?? false } : { auto: false, fast: false };
}

/**
 * The tuning the game plays with under `s`: config's text speed, auto waits and 막기 windows scaled per
 * step; the dialogue window large or not; CG 감상 on or off; with shake off, every shake of the battle field (a hit's, a
 * crit's, an ultimate's) and the story's `[화면: 흔들림]` at no amplitude, so it never moves (its `[화면: 번쩍]` still flashes).
 * @example ctx.tuning = applySettings(baseTuning, settings)
 */
export function applySettings(base: Tuning, s: Settings): Tuning {
  const a = AUTO_FACTOR[s.autoSpeed], room = s.block === 'easy' ? EASY_BLOCK : 1;
  const still = s.shake === 'off';
  return {
    ...base,
    largeDialogue: s.textSize === 'large',
    cgView: s.cgView === 'on',
    battle: still ? { ...base.battle, shakePx: 0, shakeCritPx: 0, cutinShakePx: 0 } : base.battle,
    storyShakeIntensity: still ? 0 : base.storyShakeIntensity,
    textSpeed: base.textSpeed * TEXT_FACTOR[s.textSpeed],
    autoWaitBaseMs: Math.round(base.autoWaitBaseMs * a),
    autoWaitPerCharMs: Math.round(base.autoWaitPerCharMs * a),
    blockGoodMs: base.blockGoodMs * room,
    blockPerfectMs: base.blockPerfectMs * room,
  };
}
