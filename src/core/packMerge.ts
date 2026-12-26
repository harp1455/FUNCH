// How content packs merge (moved out of content.ts, spec 2026-12-23-season-events §2.1):
// the season events' module (events.ts) and the boot (boot.ts) merge packs without depending on
// content.ts, which reads the md scripts as it loads. content.ts re-exports both names.
import type { ContentPack, UpgradeDef } from './types';

/**
 * A pack's collections keyed by id, which merge id by id. `scriptTitles`, `scriptTeasers` and
 * `events` are optional in a pack (ContentPack): a pack without them counts as having none.
 */
export const COLLECTIONS = ['characters', 'skills', 'enemies', 'augments', 'runs', 'scenes', 'chapters', 'scripts', 'scriptTitles', 'scriptTeasers', 'events'] as const;

/** One of COLLECTIONS. */
export type Collection = (typeof COLLECTIONS)[number];

/**
 * Merges packs in order: a later pack overrides an earlier one by id in each
 * collection; `upgrades` replace by `stat`; id/version come from the last pack.
 * The result has `scriptTitles`, `scriptTeasers` and `events` only when some input has them, so packs without them
 * merge exactly as before. Inputs are not mutated.
 * @example const pack = mergePacks([loadBasePack(), installed]);
 */
export function mergePacks(packs: ContentPack[]): ContentPack {
  if (packs.length === 0) throw new Error('mergePacks: no packs');
  const last = packs[packs.length - 1];
  const out = structuredClone({ ...last, upgrades: [] as UpgradeDef[] }) as ContentPack;
  const into = out as unknown as Record<Collection, Record<string, unknown>>;
  for (const c of COLLECTIONS) into[c] = {};
  const ups = new Map<string, UpgradeDef>();
  for (const p of packs) {
    for (const c of COLLECTIONS) Object.assign(into[c], structuredClone(p[c]));
    for (const u of p.upgrades) ups.set(u.stat, structuredClone(u));
  }
  out.upgrades = [...ups.values()];
  if (!packs.some((p) => p.events !== undefined)) delete out.events;
  if (!packs.some((p) => p.scriptTitles !== undefined)) delete out.scriptTitles;
  if (!packs.some((p) => p.scriptTeasers !== undefined)) delete out.scriptTeasers;
  return out;
}
