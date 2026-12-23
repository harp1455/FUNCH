// The titles the player earns from season rewards (core/events.ts claimReward appends them to
// Progress.titles) and the one he shows with his name in the lobby (Progress.title). Not the
// honorific the scripts call him by (config meta.playerTitle, `{{title}}`). Pure: no Phaser.
import type { Progress } from './progress';
import type { ContentPack } from './types';

/**
 * The title the player shows: `p.title` when it is one of the titles he has earned (`p.titles`),
 * else null (none chosen, or a save whose earned titles no longer hold it).
 * @example const t = shownTitle(ctx.progress); chip.setVisible(t !== null);
 */
export function shownTitle(p: Progress): string | null {
  const t = p.title;
  return typeof t === 'string' && (p.titles ?? []).includes(t) ? t : null;
}

/**
 * Progress showing `title` with the player's name, or none (null: the `title` field is taken out,
 * as on a save that never chose one). Throws an Error for a title the player has not earned
 * (not in `p.titles`): the picker offers only earned ones. `p` is not mutated.
 * @example void commitProgress(this, withTitle(ctx.progress, '눈길 개척자'));
 */
export function withTitle(p: Progress, title: string | null): Progress {
  const { title: _old, ...rest } = p;
  if (title === null) return rest;
  if (!(p.titles ?? []).includes(title)) throw new Error(`withTitle: '${title}' is not an earned title`);
  return { ...rest, title };
}

/** Digits read in Korean end with a final consonant (batchim) for 0 영, 1 일, 3 삼, 6 육, 7 칠, 8 팔. */
const DIGIT_BATCHIM = new Set(['0', '1', '3', '6', '7', '8']);

/**
 * The object particle for `word`: '을' after a final consonant, '를' after a vowel, '을(를)'
 * when the last character is neither a Hangul syllable nor a digit.
 * @example objectParticle('개척자') // '를'
 */
export function objectParticle(word: string): string {
  const last = word.trimEnd().slice(-1);
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 === 0 ? '를' : '을';
  if (/^[0-9]$/.test(last)) return DIGIT_BATCHIM.has(last) ? '을' : '를';
  return '을(를)';
}

/**
 * The toast a claimed title shows (spec D7): "칭호 「눈길 개척자」를 얻었어요", the particle
 * following the title's last sound (objectParticle).
 * @example toast(titleGainedText(reward.title))
 */
export function titleGainedText(title: string): string {
  return `칭호 「${title}」${objectParticle(title)} 얻었어요`;
}

/**
 * The toast a claimed title shows when the claim also put it on the player's name plate
 * (titleAfterClaim): "칭호 「눈길 개척자」를 얻어 이름판에 달았어요".
 * @example toast(shown === reward.title ? titleShownText(reward.title) : titleGainedText(reward.title))
 */
export function titleShownText(title: string): string {
  return `칭호 「${title}」${objectParticle(title)} 얻어 이름판에 달았어요`;
}

/**
 * Progress `after` a reward claim, also showing the first title the claim earned when `before`
 * showed none (shownTitle null): a player's first title goes on his name plate by itself, and a
 * later one never replaces the title he chose (he picks it from the plate). A claim that earned
 * no title, or a player already showing one: `after` itself. Neither progress is mutated.
 * @example void commitProgress(this, titleAfterClaim(ctx.progress, claimAll(ctx.progress, ev, pack, now, statsOf).progress));
 */
export function titleAfterClaim(before: Progress, after: Progress): Progress {
  if (shownTitle(before) !== null) return after;
  const had = new Set(before.titles ?? []);
  const first = (after.titles ?? []).find((t) => !had.has(t));
  return first === undefined ? after : withTitle(after, first);
}

/** What the title picker's first row says: show no title. */
export const TITLE_NONE_TEXT = '칭호 없음';

/** One row of the title picker. */
export type TitleChoice = {
  /** The title, or null for none. */
  title: string | null;
  /** What the row says: the title, or TITLE_NONE_TEXT. */
  text: string;
  /** The event whose reward gives the title, while the pack still has it ("겨울 지부 송년회"), else null. */
  from: string | null;
  /** True for the row the player shows now (shownTitle; none when he shows none). */
  current: boolean;
};

/**
 * The title picker's rows: none first, then every earned title in the order he earned them, each
 * with the event that gives it (the first event in pack order with a reward of that title, so an
 * original comes before its reruns). Exactly one row is `current`.
 * @example titleChoices(ctx.progress, ctx.pack).map(c => c.text) // ['칭호 없음', '눈길 개척자']
 */
export function titleChoices(p: Progress, pack: Pick<ContentPack, 'events'>): TitleChoice[] {
  const shown = shownTitle(p);
  const from = (title: string): string | null =>
    Object.values(pack.events ?? {}).find((ev) => (ev.rewards ?? []).some((r) => r.title === title))?.title ?? null;
  const earned = [...new Set(p.titles ?? [])];
  return [
    { title: null, text: TITLE_NONE_TEXT, from: null, current: shown === null },
    ...earned.map((title) => ({ title, text: title, from: from(title), current: title === shown })),
  ];
}
