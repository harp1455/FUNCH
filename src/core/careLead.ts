// 태호가 케어 방으로 이끌기 (critique 55, spec docs/superpowers/specs/2026-12-26-chapter-advance-design.md
// §5): after 「첫 과열」 nobody told the player what to do next. While the care lead is on (config
// careLead's companion and condition hold, this device has not seen the care guide, guides are on),
// the lobby stands that companion as its 대표 for now, his speech panel says a line of
// guide_lobby_care and the primary button calls to the care room (chapter.ts nextStep `lead`); the
// care room's first visit shows the guide card with a line of guide_care and the rule line below,
// and closing it stores the care guide as seen (scenes/seenGuides.ts, the battle guides' list).
// Pure: no Phaser.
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
 * The companion who calls the player to the care room now, or null: `lead` is given, guides are
 * on (`guidesOn`: window.__funchGuide is not false), the device has not seen the care guide
 * (`seen` lacks CARE_GUIDE; null while the list is not read yet counts as no lead), the companion is
 * a character of the pack on the roster, and every one of `lead.requires` is met.
 * @example const lead = careLeadOn(ctx.tuning.careLead, ctx.pack, ctx.progress, statsOf(ctx), seen?.ids() ?? null, guidesOn());
 */
export function careLeadOn(
  lead: CareLead | null | undefined, pack: Pick<ContentPack, 'characters'>, p: Progress, statsOf: (char: string) => StatBlock,
  seen: readonly string[] | null, guidesOn: boolean,
): string | null {
  if (!lead || !guidesOn || seen === null || seen.includes(CARE_GUIDE)) return null;
  if (!Object.hasOwn(pack.characters, lead.char) || !p.roster.includes(lead.char)) return null;
  return evaluate(Array.isArray(lead.requires) ? lead.requires : [], p, statsOf).ok ? lead.char : null;
}

/** What careRuleLine reads of a care action (data/care_actions.json, core/care.ts CareAction). */
export type CareRuleAction = { label: string; affection: number; fatigue: number };

/** The rule line's last sentence: how an overheated companion is brought down. */
const CALM_SENTENCE = '과열되면 「과열 진정」으로 풀어 준다.';

/**
 * The care room guide card's rule line, from the care actions as the data has them (so it stays
 * true when their numbers change, and names no gauge): the action that adds the most affection is
 * the closest (the first of a tie), the actions whose `fatigue` is above 0 make the heat rise, and
 * an overheated companion is calmed with 과열 진정. With today's data/care_actions.json it reads
 * "상담이 가장 가까워지고, 함께 훈련은 가까워지는 만큼 열이 오른다. 과열되면 「과열 진정」으로 풀어 준다.".
 * A rising action that adds no affection only "열이 오른다"; when the closest one makes the heat rise
 * itself it "가장 가까워지지만 열이 오른다"; with none rising, the closest "가장 가까워진다"; with no
 * actions, only the calm sentence is left.
 * @example careRuleLine(CARE_ACTIONS)
 */
export function careRuleLine(actions: readonly CareRuleAction[]): string {
  if (actions.length === 0) return CALM_SENTENCE;
  const top = actions.reduce((best, a) => (a.affection > best.affection ? a : best));
  const closest = withSubject(top.label), topHot = top.fatigue > 0;
  const rising = actions.filter((a) => a !== top && a.fatigue > 0);
  if (rising.length === 0) return `${closest} ${topHot ? '가장 가까워지지만 열이 오른다' : '가장 가까워진다'}. ${CALM_SENTENCE}`;
  // "A", "A와 B", "A, B와 C": the topic particle follows the last one.
  const names = rising.map((a) => a.label), last = names.at(-1)!, before = names.slice(0, -1);
  const joined = before.length === 0 ? last : `${[...before.slice(0, -1), withAnd(before.at(-1)!)].join(', ')} ${last}`;
  const risesBy = `${withTopic(joined)} ${rising.every((a) => a.affection > 0) ? '가까워지는 만큼 열이 오른다' : '열이 오른다'}`;
  if (topHot) return `${closest} 가장 가까워지지만 열이 오른다. ${risesBy}. ${CALM_SENTENCE}`;
  return `${closest} 가장 가까워지고, ${risesBy}. ${CALM_SENTENCE}`;
}
