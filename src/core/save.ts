import type { ContentPack } from './types';
import { newProgress, PROGRESS_VERSION, type Progress } from './progress';

/** Minimal async key-value storage; implemented per platform in `src/platform/storage.ts`. */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, v: string): Promise<void>;
}

/** Current save schema version (same value as `PROGRESS_VERSION`). */
export const SAVE_VERSION = PROGRESS_VERSION;
/** Storage key of the main save. */
export const SAVE_KEY = 'funch.save';
/** Storage key where an unreadable save's raw text is preserved. */
export const SAVE_CORRUPT_KEY = 'funch.save.corrupt';

type Raw = Record<string, unknown>;

/** Migration steps keyed by the version they upgrade FROM; each returns the next version's shape. */
const migrations: Record<number, (raw: Raw, pack: ContentPack) => Raw> = {
  // v0 (no version field): fill any missing fields from fresh defaults.
  0: (raw, pack) => ({ ...newProgress(pack), ...raw, version: 1 }),
  // v1 -> v2: the player-named protagonist (R24). A v1 save has no name yet, so the title asks.
  1: (raw) => ({ ...raw, playerName: typeof raw.playerName === 'string' ? raw.playerName : '', version: 2 }),
};

const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const isRecordOf = (v: unknown, test: (x: unknown) => boolean): boolean =>
  isObj(v) && Object.values(v).every(test);

/** True when every Progress field has the right shape. */
function isProgress(v: Raw): v is Progress {
  return (
    v.version === SAVE_VERSION &&
    typeof v.chapter === 'string' &&
    isStrArr(v.questsDone) &&
    isStrArr(v.flags) &&
    isStrArr(v.seenScenes) &&
    isRecordOf(v.affection, (x) => typeof x === 'number') &&
    isRecordOf(v.upgradeLevels, isObj) &&
    isRecordOf(v.sceneBonuses, isObj) &&
    isRecordOf(v.outfit, (x) => typeof x === 'string') &&
    isStrArr(v.party) &&
    isStrArr(v.roster) &&
    isRecordOf(v.exp, (x) => typeof x === 'number') &&
    typeof v.currency === 'number' &&
    typeof v.playerName === 'string'
  );
}

/**
 * Fits a loaded save to the booted pack.
 * - `roster` keeps every saved id, also ones this pack does not know: the pack that has them may
 *   be missing only at this boot (a bad download boots with the base pack), so they are never
 *   dropped for good. Every pack character the roster lacks is appended, in pack order (R4: the
 *   skeleton's roster is every pack character). Readers use only the ids the pack knows.
 * - `party` keeps only ids the pack knows (the player picks again), refilled with the first roster
 *   member the pack knows when that leaves it empty.
 * Per-character records (affection, exp, …) are left as they are.
 */
function sanitize(p: Progress, pack: ContentPack): Progress {
  const known = (id: string): boolean => id in pack.characters;
  const roster = [...p.roster, ...Object.keys(pack.characters).filter((id) => !p.roster.includes(id))];
  let party = p.party.filter(known);
  const first = roster.find(known);
  if (party.length === 0 && first !== undefined) party = [first];
  return { ...p, roster, party };
}

/** Serialises progress to the JSON string stored under `SAVE_KEY`. */
export function serialize(p: Progress): string {
  return JSON.stringify(p);
}

/** Writes the progress to the main save key. */
export async function writeSave(store: KeyValueStore, p: Progress): Promise<void> {
  await store.set(SAVE_KEY, serialize(p));
}

/**
 * A save function for the scenes. Writes run one after another in call order (the last call's
 * progress is what ends up stored), and a failed write never rejects: it resolves `false`, and
 * the first failure is reported through `warn` (later ones stay quiet) so play goes on — a full
 * or private-mode localStorage must not crash the game.
 * @example const save = createSaver(defaultStore()); await save(next);
 */
export function createSaver(
  store: KeyValueStore,
  warn: (...args: unknown[]) => void = console.warn,
): (p: Progress) => Promise<boolean> {
  let queue: Promise<unknown> = Promise.resolve();
  let warned = false;
  return (p) => {
    const text = serialize(p);
    const run = queue.then(async () => {
      try {
        await store.set(SAVE_KEY, text);
        return true;
      } catch (e) {
        if (!warned) {
          warned = true;
          warn('save: could not write the save; playing on without saving', e);
        }
        return false;
      }
    });
    queue = run;
    return run;
  };
}

/**
 * Loads progress. Never throws: a missing save gives a new game; an unreadable
 * one (bad JSON, wrong shape, newer version) is copied raw to `SAVE_CORRUPT_KEY`
 * and a new game is returned with `recovered: true`. The main key is never
 * overwritten here.
 */
export async function loadSave(
  store: KeyValueStore,
  pack: ContentPack,
): Promise<{ progress: Progress; recovered: boolean }> {
  const fresh = (recovered: boolean) => ({ progress: newProgress(pack), recovered });
  let text: string | null;
  try {
    text = await store.get(SAVE_KEY);
  } catch {
    return fresh(true);
  }
  if (text === null) return fresh(false);
  const bad = async () => {
    try {
      await store.set(SAVE_CORRUPT_KEY, text);
    } catch {
      /* backup is best effort */
    }
    return fresh(true);
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return bad();
  }
  if (!isObj(parsed)) return bad();
  let raw: Raw = parsed;
  let version = typeof raw.version === 'number' && Number.isInteger(raw.version) ? raw.version : 0;
  if (version < 0 || version > SAVE_VERSION) return bad();
  while (version < SAVE_VERSION) {
    const step = migrations[version];
    if (!step) return bad();
    raw = step(raw, pack);
    version = typeof raw.version === 'number' ? raw.version : -1;
  }
  if (!isProgress(raw)) return bad();
  return { progress: sanitize(raw, pack), recovered: false };
}
