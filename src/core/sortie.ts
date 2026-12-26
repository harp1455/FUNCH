// The party the lobby proposes when it opens the party screen for a sortie, and a story proposes
// when it goes on into its run (spec 2026-12-26-chapter-advance-design §1, "출격 편성"; the
// lobby's departFor, StoryScene goOn). Only the party screen saves progress.party,
// and withJoined (progress.ts) puts a member who joins during play on the roster alone, so without
// this 무진 would wait outside a saved party of two until the player added him by hand. Pure: no
// Phaser, and the save is only read.
import { isOverheated } from './care';
import type { Progress } from './progress';
import type { Tuning } from './tuning';
import type { ContentPack } from './types';

/**
 * The draft the party screen opens with for a sortie from the lobby or a story's run (PartyData `draft`): first the
 * saved party's members who are on the roster, in the pack and not overheated, in party order; then
 * each roster member not in the saved party who joined during play (his character has `joins`
 * conditions), has not fought yet (no exp) and is not overheated, in roster order; at most
 * `partyMax`. So a new member comes along on his first sortie, while a starting member the player
 * left out, or a member taken out after he has fought, stays out.
 * @example this.go('Party', { runId, draft: sortieDraft(ctx.progress, ctx.pack, ctx.tuning) });
 */
export function sortieDraft(p: Progress, pack: ContentPack, tuning: Pick<Tuning, 'overheatAt' | 'partyMax'>): string[] {
  const able = (id: string): boolean => Object.hasOwn(pack.characters, id) && p.roster.includes(id) && !isOverheated(p, id, tuning);
  const isNew = (id: string): boolean => (pack.characters[id].joins?.length ?? 0) > 0 && (p.exp[id] ?? 0) === 0;
  const kept = p.party.filter(able);
  const fresh = p.roster.filter((id) => !p.party.includes(id) && able(id) && isNew(id));
  return [...new Set([...kept, ...fresh])].slice(0, tuning.partyMax);
}
