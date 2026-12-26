// 태호가 케어 방으로 이끌기 (critique 55, spec docs/superpowers/specs/2026-12-26-chapter-advance-design.md
// §5): after 「첫 과열」 nobody told the player what to do next. While the care lead is on (config
// careLead's companion and condition hold, this device has not seen the care guide, guides are on),
// the lobby stands that companion as its 대표 for now, his speech panel says a line of
// guide_lobby_care and the primary button calls to the care room (chapter.ts nextStep `lead`); the
// care room's first visit once the same condition holds shows the guide card with a line of
// guide_care and the rule line below, and closing it stores the care guide as seen
// (scenes/seenGuides.ts, the battle guides' list). Pure: no Phaser.
import { evaluate } from './conditions';
import type { Progress } from './progress';
import { withAnd, withSubject, withTopic } from './text';
import type { Condition, ContentPack, StatBlock } from './types';

/**
 * Who calls the player to the care room, and when (data/config.json `careLead`, read into
 * Tuning.careLead): the companion's character id and the conditions that start the call (shipped:
 * 태호, once 「첫 과열」 has been seen). Not a tuning number: an object of its own in the config.
 */
export type CareLead = { char: string; requires: Condition[] };

/** The care guide's id in the device's seen guides (platform/guidesSeen.ts, beside the battle guides' ids). */
export const CARE_GUIDE = 'care';

/** The line pools of the care guide: the lobby's call (`lobby`) and the care room card's line (`room`). */
export const CARE_GUIDE_POOL = { lobby: 'guide_lobby_care', room: 'guide_care' } as const;

/**
 * The care guide's line pool ids: the pack loader reads these md scripts though no scene names them
 * (design/narrative/scripts/lines-care-guide.md; a content server script of the same id wins).
 */
export const CARE_GUIDE_POOLS: readonly string[] = Object.values(CARE_GUIDE_POOL);

/**
 * True while the care guide is due on this device: `lead` is given, guides are on (`guidesOn`:
 * window.__funchGuide is not false), the device has not seen the care guide (`seen` lacks
 * CARE_GUIDE; null while the list is not read yet counts as not due), and every one of
 * `lead.requires` is met (a lead whose `requires` is not a list is never due). The care room shows
 * its card only then, so a visit before 「첫 과열」 neither teaches nor stores the guide the lobby's
 * call waits on.
 * @example if (careGuideDue(ctx.tuning.careLead, ctx.progress, statsOf(ctx), seen.ids(), guidesOn())) showCard();
 */
export function careGuideDue(
  lead: CareLead | null | undefined, p: Progress, statsOf: (char: string) => StatBlock, seen: readonly string[] | null, guidesOn: boolean,
): boolean {
  if (!lead || !guidesOn || seen === null || seen.includes(CARE_GUIDE) || !Array.isArray(lead.requires)) return false;
  return evaluate(lead.requires, p, statsOf).ok;
}

/**
 * The companion who calls the player to the care room now, or null: the care guide is due
 * (careGuideDue) and the companion is a character of the pack on the roster.
 * @example const lead = careLeadOn(ctx.tuning.careLead, ctx.pack, ctx.progress, statsOf(ctx), seen?.ids() ?? null, guidesOn());
 */
export function careLeadOn(
  lead: CareLead | null | undefined, pack: Pick<ContentPack, 'characters'>, p: Progress, statsOf: (char: string) => StatBlock,
  seen: readonly string[] | null, guidesOn: boolean,
): string | null {
  if (!lead || !Object.hasOwn(pack.characters, lead.char) || !p.roster.includes(lead.char)) return null;
  return careGuideDue(lead, p, statsOf, seen, guidesOn) ? lead.char : null;
}

/** What careRuleLine reads of a care action (data/care_actions.json, core/care.ts CareAction). */
export type CareRuleAction = { label: string; affection: number; fatigue: number };

/** The rule line's last sentence: how an overheated companion is brought down. */
const CALM_SENTENCE = '과열되면 「과열 진정」으로 풀어 준다.';
/** A line that names 과열 진정 already (a plain or a no-break space between the words). */
const NAMES_CALM = /과열\s진정/;

/**
 * The care room guide card's rule line, from the care actions as the data has them (so it stays
 * true when their numbers change, and names no gauge): the action that adds the most affection is
 * the closest (the first of a tie; none when no action adds any), the actions whose `fatigue` is
 * above 0 make the heat rise, and an overheated companion is calmed with 과열 진정. With today's
 * data/care_actions.json it reads
 * "상담이 가장 가까워지고, 함께 훈련은 가까워지는 만큼 열이 오른다. 과열되면 「과열 진정」으로 풀어 준다.".
 * A rising action that adds no affection only "열이 오른다"; when the closest one makes the heat rise
 * itself it "가장 가까워지지만 열이 오른다"; with none rising, the closest "가장 가까워진다"; with no
 * actions (or none that adds affection or makes the heat rise), only the calm sentence is left.
 * @example careRuleLine(CARE_ACTIONS)
 */
export function careRuleLine(actions: readonly CareRuleAction[]): string {
  const said = actionsSentence(actions);
  return said === '' ? CALM_SENTENCE : `${said} ${CALM_SENTENCE}`;
}

/**
 * The rule line as the care room's guide card shows it: careRuleLine, but only the calm sentence
 * while the companion is `overheated` (the action buttons are hidden then), and without the calm
 * sentence when the companion's line on the card (`said`) already names 과열 진정 (so the card
 * does not say it twice). '' when nothing is left (overheated, and his line says it).
 * @example careCardRule(CARE_ACTIONS, { overheated: false, said: line.text })
 */
export function careCardRule(actions: readonly CareRuleAction[], opts: { overheated: boolean; said: string }): string {
  const calmSaid = NAMES_CALM.test(opts.said);
  if (opts.overheated) return calmSaid ? '' : CALM_SENTENCE;
  return calmSaid ? actionsSentence(actions) : careRuleLine(actions);
}

/** The rule line's sentences about the actions (careRuleLine), without the calm sentence; '' with nothing to say. */
function actionsSentence(actions: readonly CareRuleAction[]): string {
  const top = actions.reduce<CareRuleAction | null>((best, a) => (a.affection > (best?.affection ?? 0) ? a : best), null);
  const rising = actions.filter((a) => a !== top && a.fatigue > 0);
  // "A", "A와 B", "A, B와 C": the topic particle follows the last one.
  const names = rising.map((a) => a.label), last = names.at(-1), before = names.slice(0, -1);
  const joined = last === undefined ? '' : before.length === 0 ? last : `${[...before.slice(0, -1), withAnd(before.at(-1)!)].join(', ')} ${last}`;
  const risesBy = last === undefined ? '' : `${withTopic(joined)} ${rising.every((a) => a.affection > 0) ? '가까워지는 만큼 열이 오른다' : '열이 오른다'}`;
  if (!top) return risesBy === '' ? '' : `${risesBy}.`;
  const closest = withSubject(top.label), topHot = top.fatigue > 0;
  if (risesBy === '') return `${closest} ${topHot ? '가장 가까워지지만 열이 오른다' : '가장 가까워진다'}.`;
  if (topHot) return `${closest} 가장 가까워지지만 열이 오른다. ${risesBy}.`;
  return `${closest} 가장 가까워지고, ${risesBy}.`;
}
