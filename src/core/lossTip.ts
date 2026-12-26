// 패배 요령과 연패 도움 (spec docs/superpowers/specs/2026-12-26-battle-teaching-design.md §5): what the
// result of a lost hunt tells the player. The tip goes by why the battle was lost (battleGuide.ts
// lossCause) and whether AUTO was on then; the help comes once the same hunt has been lost
// tuning.lossHelpAt times in a row (progress.ts lostInRow) and goes by the 막기 판정 setting:
//   직접      offers 넉넉하게 (wider 막기 windows)
//   넉넉하게  offers 자동 (an untapped ring is met 'good')
//   자동      points to 편성·강화 (nothing left to ease in the setting)
// The words are screen copy, so they live here like the guides' rule lines. Pure: no Phaser.
import type { LossCause } from './battleGuide';
import type { BlockAssist } from './settings';

/** Each loss cause's short name, after "진 까닭" on the result. */
export const LOSS_CAUSE_NAMES: Readonly<Record<LossCause, string>> = { big: '큰 공격', rounds: '시간 초과', worn: '버티지 못함' };

/** The tip per cause (spec §5 table), one sentence a line. */
const TIPS: Readonly<Record<LossCause, readonly string[]>> = {
  big: ['큰 공격은 고리가 원에 닿을 때 눌러 막는다.'],
  rounds: ['약점을 찔러 자세를 무너뜨리고 전원 협공으로 몰아친다.'],
  worn: ['편성에서 강화하면 버티기 쉽다.', '약점 스킬로 자세를 깎는다.'],
};

/** The line the big-attack tip gets when AUTO was on: AUTO only picks actions, it does not block. */
const AUTO_BLOCK_LINE = 'AUTO 중에도 막기는 직접 누른다.';

/**
 * The result's tip for a battle lost for `cause`, one sentence a line; `auto` is whether AUTO was on
 * when it was lost (only the big-attack tip says more then). A new list each call.
 * @example lossTip('big', true) // ['큰 공격은 고리가 원에 닿을 때 눌러 막는다.', 'AUTO 중에도 막기는 직접 누른다.']
 */
export function lossTip(cause: LossCause, auto: boolean): string[] {
  return cause === 'big' && auto ? [...TIPS.big, AUTO_BLOCK_LINE] : [...TIPS[cause]];
}

/** Which help the result offers: 'easy' and 'auto' the 막기 판정 they switch to, 'party' 편성·강화. */
export type LossHelpKind = 'easy' | 'auto' | 'party';

/** The help a lost result offers first after a streak of losses of one hunt (lossHelp). */
export type LossHelp = {
  kind: LossHelpKind;
  /** Runs of the hunt lost in a row, this one included. */
  lost: number;
  /** Its first line: how many in a row. */
  line: string;
  /** Its second line: what the help would change. */
  hint: string;
  /**
   * The button that switches 막기 판정: its label, its label once pressed, and the setting it stores.
   * Null for 'party': the result's 편성·강화 button is lit instead.
   */
  offer: { label: string; done: string; block: BlockAssist } | null;
};

/** What each help says and offers, by the setting it eases from. */
const HELPS: Readonly<Record<BlockAssist, Pick<LossHelp, 'kind' | 'hint' | 'offer'>>> = {
  tap: { kind: 'easy', hint: '막기 판정이 넉넉하면 막기 창이 넓어진다', offer: { label: '넉넉하게로 바꾸기', done: '넉넉하게로 바꿨다', block: 'easy' } },
  easy: { kind: 'auto', hint: '자동이면 누르지 않아도 좋음으로 막는다', offer: { label: '자동으로 바꾸기', done: '자동으로 바꿨다', block: 'auto' } },
  auto: { kind: 'party', hint: '편성·강화에서 동료를 키워 다시 도전하자', offer: null },
};

/**
 * The help a lost result offers first, given the 막기 판정 setting `block`, the runs of the hunt
 * lost in a row with this one (progress.ts lostInRow, after the loss is settled) and the threshold
 * `at` (tuning.lossHelpAt); null below the threshold.
 * @example lossHelp(ctx.settings.block, lostInRow(after, runId), ctx.tuning.lossHelpAt)
 */
export function lossHelp(block: BlockAssist, lost: number, at: number): LossHelp | null {
  if (lost < at) return null;
  const h = HELPS[block];
  return { ...h, offer: h.offer ? { ...h.offer } : null, lost, line: `같은 토벌에서 ${lost}번 연달아 졌다` };
}
