import type { ContentPack } from './types';
import { defaultTuning } from './tuning';
import { joinedIds, newProgress, PROGRESS_VERSION, withJoined, type Progress } from './progress';

/** Minimal async key-value storage; implemented per platform in `src/platform/storage.ts`. */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, v: string): Promise<void>;
  /**
   * Takes `key` away, so a later `get` answers null (메뉴 › 데이터 초기화, src/platform/resetData.ts).
   * Optional: only the reset calls it, and a store without it cannot be reset.
   */
  remove?(key: string): Promise<void>;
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
  // v2 -> v3: the story cast joins (D8). Before it every pack character went on the roster at once, so
  // an old save holds characters whose `joins` are not met (doyun without join_doyun). Drop those known
  // ids, once, from roster and party; sanitize then refills the party. Ids the pack does not know stay.
  2: (raw, pack) => {
    const out: Raw = { ...raw, version: 3 };
    if (!isStrArr(raw.roster) || !isStrArr(raw.party) || !isStrArr(raw.flags)) return out; // isProgress rejects it
    const joined = new Set(joinedIds(pack, raw as unknown as Progress));
    const keep = (id: string): boolean => !(id in pack.characters) || joined.has(id);
    return { ...out, roster: raw.roster.filter(keep), party: raw.party.filter(keep) };
  },
  // v3 -> v4: 피로도 and 케어 기회 (spec 2026-12-21-lobby-care-overheat). Nobody is tired yet and every
  // care chance is there.
  3: (raw) => ({ ...raw, fatigue: isObj(raw.fatigue) ? raw.fatigue : {}, careLeft: isNum(raw.careLeft) ? raw.careLeft : defaultTuning.careMax, version: 4 }),
};

const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const isRecordOf = (v: unknown, test: (x: unknown) => boolean): boolean =>
  isObj(v) && Object.values(v).every(test);
/** A finite number (JSON's 1e400 parses to Infinity). */
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
/** An upgrade level: a whole number, 0 or more. */
const isLevel = (x: unknown): boolean => isNum(x) && Number.isInteger(x) && x >= 0;
/**
 * A hunt's record (progress.ts HuntRecord): an object whose known keys have their shape; keys this
 * build does not know are let through, so a later build's additions never make the save unreadable.
 */
const isHunt = (x: unknown): boolean => isObj(x) && (x.lost === undefined || isLevel(x.lost));

/**
 * True when every Progress field has the right shape. The optional season fields (eventClaims,
 * titles, title; spec 2026-12-23-season-events §2.3), `repairs` and `hunts` may be absent, as in every
 * older save and a new game, but when present they are lists of text like the other lists (title: a
 * text; hunts: a record per hunt, isHunt): anything else makes the save unreadable, as a wrong type in
 * any field does.
 */
function isProgress(v: Raw): v is Progress {
  return (
    v.version === SAVE_VERSION &&
    typeof v.chapter === 'string' &&
    isStrArr(v.questsDone) &&
    isStrArr(v.flags) &&
    isStrArr(v.seenScenes) &&
    isRecordOf(v.affection, isNum) &&
    // Per character, per stat (G-04): a "?" level would turn the upgrade rows' numbers into NaN.
    isRecordOf(v.upgradeLevels, (x) => isRecordOf(x, isLevel)) &&
    isRecordOf(v.sceneBonuses, (x) => isRecordOf(x, isNum)) &&
    isRecordOf(v.outfit, (x) => typeof x === 'string') &&
    isStrArr(v.party) &&
    isStrArr(v.roster) &&
    isRecordOf(v.exp, isNum) &&
    isNum(v.currency) &&
    typeof v.playerName === 'string' &&
    isRecordOf(v.fatigue, isNum) &&
    isNum(v.careLeft) &&
    (v.eventClaims === undefined || isStrArr(v.eventClaims)) &&
    (v.titles === undefined || isStrArr(v.titles)) &&
    (v.title === undefined || typeof v.title === 'string') &&
    (v.repairs === undefined || isStrArr(v.repairs)) &&
    (v.hunts === undefined || isRecordOf(v.hunts, isHunt))
  );
}

/**
 * Fits a loaded save to the booted pack.
 * - `roster` keeps every saved id, also ones this pack does not know: the pack that has them may
 *   be missing only at this boot (a bad download boots with the base pack), so they are never
 *   dropped for good. Every character who has joined (withJoined) and is missing is appended, in
 *   pack order; a character who has not joined is not. Readers use only the ids the pack knows.
 * - `party` keeps only ids the pack knows (the player picks again), refilled with the joined
 *   characters, up to `partyMax`, when that leaves it empty.
 * Per-character records (affection, exp, …) are left as they are.
 */
function sanitize(p: Progress, pack: ContentPack): Progress {
  const known = (id: string): boolean => id in pack.characters;
  const { roster } = withJoined(p, pack);
  let party = p.party.filter(known);
  if (party.length === 0) party = joinedIds(pack, p).slice(0, defaultTuning.partyMax);
  return { ...p, roster, party };
}

/**
 * True when `text` is a save loadSave reads back as it is (review P-04): a progress holding a value
 * of the wrong type (a pack's flag 1) would make the next launch start over.
 */
function loadsBack(text: string): boolean {
  try {
    const v: unknown = JSON.parse(text);
    return isObj(v) && isProgress(v);
  } catch {
    return false;
  }
}

/** Serialises progress to the JSON string stored under `SAVE_KEY`. */
export function serialize(p: Progress): string {
  return JSON.stringify(p);
}

/** Writes the progress to the main save key. */
export async function writeSave(store: KeyValueStore, p: Progress): Promise<void> {
  await store.set(SAVE_KEY, serialize(p));
}

/** A save function for the scenes: `save(p)` resolves true once written, false when the write failed. */
export type Saver = ((p: Progress) => Promise<boolean>) & {
  /**
   * Resolves once every write asked for so far has finished. A retry that is not due yet (writes
   * failing, G-02) is not waited for: `seal` is what stops it.
   */
  flush(): Promise<void>;
  /**
   * Stops all writing (메뉴 › 데이터 초기화, src/platform/resetData.ts): a write queued but not
   * started, a later save and a pending retry all leave the store alone and resolve false. Resolves
   * once a write already under way has finished, so nothing this saver does can land after it.
   */
  seal(): Promise<void>;
  /** Undoes `seal` (a reset that failed): the newest progress is written again if a write was kept back or writes were failing. */
  unseal(): void;
};

/** What `createSaver` reports and how it retries (all optional). */
export type SaverOptions = {
  /** Called with false when saving starts failing and with true when a write works again. */
  onStatus?: (ok: boolean) => void;
  /** How long after a failed write the newest progress is written again (ms). */
  retryMs?: number;
  /** Runs `fn` after `ms`; setTimeout in the game, a list a test drives by hand. */
  schedule?: (fn: () => void, ms: number) => void;
};

/** Default wait before a failed save is written again (ms). */
export const SAVE_RETRY_MS = 5000;

/**
 * A save function for the scenes. Writes run one after another in call order (the last call's
 * progress is what ends up stored), and a failed write never rejects: it resolves `false`, and
 * the first failure is reported through `warn` (later ones stay quiet) so play goes on — a full
 * or private-mode localStorage must not crash the game. While writes fail (G-02), `onStatus(false)`
 * is called once and the newest progress is written again every `retryMs` until a write works,
 * then `onStatus(true)`; so a failure does not leave the newest progress only in memory.
 * A progress the next launch could not read back (P-04: a value of the wrong type) counts as a
 * failed write and is never written: the last good save stays.
 * @example const save = createSaver(defaultStore(), console.warn, { onStatus: ok => notice(ok) }); await save(next);
 */
export function createSaver(
  store: KeyValueStore,
  warn: (...args: unknown[]) => void = console.warn,
  opts: SaverOptions = {},
): Saver {
  const retryMs = opts.retryMs ?? SAVE_RETRY_MS;
  const schedule = opts.schedule ?? ((fn: () => void, ms: number) => void setTimeout(fn, ms));
  let queue: Promise<unknown> = Promise.resolve();
  let warned = false;
  let failing = false;
  let retrying = false;
  let sealed = false;
  // A write seal() kept from the store: unseal() writes the newest progress again.
  let dropped = false;
  let latest = '';
  const write = (text: string): Promise<boolean> => {
    const run = queue.then(async () => {
      if (sealed) {
        dropped = true;
        return false;
      }
      try {
        if (!loadsBack(text)) throw new Error('this progress would not load back (a value of the wrong type); the last good save is kept');
        await store.set(SAVE_KEY, text);
        if (failing) {
          failing = false;
          opts.onStatus?.(true);
        }
        return true;
      } catch (e) {
        if (!warned) {
          warned = true;
          warn('save: could not write the save; playing on and trying again', e);
        }
        if (!failing) {
          failing = true;
          opts.onStatus?.(false);
        }
        if (!retrying) {
          retrying = true;
          schedule(() => {
            retrying = false;
            if (failing && !sealed) void write(latest);
          }, retryMs);
        }
        return false;
      }
    });
    queue = run;
    return run;
  };
  const save = (p: Progress): Promise<boolean> => write((latest = serialize(p)));
  const flush = (): Promise<void> => queue.then(() => undefined);
  return Object.assign(save, {
    flush,
    seal: () => { sealed = true; return flush(); },
    unseal: () => {
      if (!sealed) return;
      sealed = false;
      if (failing || dropped) {
        dropped = false;
        void write(latest);
      }
    },
  });
}

/**
 * The save function when the stored save could not be read (G-01): it never writes, so the
 * only copy of the player's progress is not overwritten by this launch's new game.
 * @example const save = locked ? lockedSaver() : createSaver(store);
 */
export function lockedSaver(): Saver {
  return Object.assign(async (_p: Progress) => false, { flush: async () => undefined, seal: async () => undefined, unseal: () => {} });
}

/** What `loadSave` found. */
export type LoadResult = {
  progress: Progress;
  /** The stored save could not be used, so this is a new game (the title says so). */
  recovered: boolean;
  /**
   * The stored save is still the only copy: it could not be read at all, or it was unreadable and
   * could not be backed up. Nothing may be written over it this launch (use `lockedSaver`).
   */
  locked: boolean;
};

/** How many times a failing read of the save is tried before the launch gives up on it. */
const READ_TRIES = 3;

/**
 * Loads progress. Never throws: a missing save gives a new game; an unreadable
 * one (bad JSON, wrong shape, a version that is not a whole number, newer version) is copied raw
 * to `SAVE_CORRUPT_KEY` and a new game is returned with `recovered: true`. The main key is never
 * overwritten here. When the save cannot be read (READ_TRIES failed reads) or its backup cannot be
 * written, the result is also `locked: true` (G-01).
 */
export async function loadSave(store: KeyValueStore, pack: ContentPack): Promise<LoadResult> {
  const fresh = (recovered: boolean, locked = false): LoadResult => ({ progress: newProgress(pack), recovered, locked });
  let text: string | null | undefined;
  for (let i = 0; i < READ_TRIES && text === undefined; i++) {
    try {
      text = (await store.get(SAVE_KEY)) ?? null; // a store that answers undefined for a missing key
    } catch {
      /* tried again below; after the last try the save stays unread and locked */
    }
  }
  if (text === undefined) return fresh(true, true);
  if (text === null) return fresh(false);
  const raw0 = text;
  const bad = async (): Promise<LoadResult> => {
    try {
      await store.set(SAVE_CORRUPT_KEY, raw0);
    } catch {
      return fresh(true, true);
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
  // Only a missing version means an old (v0) save; "4", null or 1.5 is not a save this game wrote (G-04).
  if (raw.version !== undefined && !(typeof raw.version === 'number' && Number.isInteger(raw.version))) return bad();
  let version = typeof raw.version === 'number' ? raw.version : 0;
  if (version < 0 || version > SAVE_VERSION) return bad();
  while (version < SAVE_VERSION) {
    const step = migrations[version];
    if (!step) return bad();
    raw = step(raw, pack);
    version = typeof raw.version === 'number' ? raw.version : -1;
  }
  if (!isProgress(raw)) return bad();
  return { progress: sanitize(raw, pack), recovered: false, locked: false };
}
