// The titles the player earns from season rewards (core/events.ts claimReward appends them to
// Progress.titles) and the one he shows with his name in the lobby (Progress.title). Not the
// honorific the scripts call him by (config meta.playerTitle, `{{title}}`). Pure: no Phaser.
import type { Progress } from './progress';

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
