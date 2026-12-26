// The content store on the device (spec 2026-12-26-first-run-and-content-download §3.4,
// docs/handoff/06-distribution.md §5): what the game has of the distribution server's release, and
// how a newer release gets there. In the FileStore (the app's data folder on Android, IndexedDB on the web):
//
//   packs/<packId>/manifest.json   the installed list (the pointer). Never changes while the game runs
//   packs/<packId>/next.json       the downloaded list. Becomes the installed list at the next start
//   packs/<packId>/partial.json    a note of files a download or a switch may leave behind (for cleaning up)
//   packs/<packId>/files/<sha256>  a file's content, kept once and named by its sha256
//   packs/<packId>/<version>/<path>  files as builds before this store installed them: read, never written
//
// Three steps, each its own function, so a screen can ask before the next one:
//   checkContent  reads the server's list and says what there is to do. Writes nothing.
//   stageUpdate   downloads a release beside the installed one: only the files whose content the
//                 device does not have. The installed list and its files are not touched.
//   commitStaged  at a start, before anything reads the content: the downloaded list becomes the
//                 installed one (one write of the pointer), then the files no list points at go.
// A file is in at most one place however many versions list it, so two versions can be on the
// device at once and the running game keeps reading its own. Pure apart from the injected store
// and fetch: no Phaser, no DOM.
import type { ContentPack } from './types';

/**
 * One file of a pack. The server lists `path`, `sha256` and `size`. The lists kept on the device
 * (installed, downloaded) add `at`: where the device keeps that content. A device list with no
 * `at` is from a build before this store, and its files are under `packs/<packId>/<version>/`
 * (see {@link fileAt}).
 */
export type ManifestFile = { path: string; sha256: string; size: number; at?: string };

/** Pack manifest served at `<baseUrl>/manifest.json` and stored at `packs/<packId>/manifest.json`. */
export type Manifest = {
  packId: string;
  version: string;
  minAppVersion: string;
  files: ManifestFile[];
};

/** Result of comparing the installed manifest with the server's. */
export type UpdatePlan = { action: 'none' | 'download' | 'needAppUpdate'; files: string[] };

/** Minimal async byte store (IndexedDB on web, Filesystem on native). */
export interface FileStore {
  /** Bytes at `path`, or null when missing. */
  read(path: string): Promise<Uint8Array | null>;
  /** Create or overwrite `path`. */
  write(path: string, data: Uint8Array): Promise<void>;
  /** Delete `path`; a missing path is a no-op. */
  remove(path: string): Promise<void>;
  /** Move `from` to `to`, replacing any existing file. */
  rename(from: string, to: string): Promise<void>;
  /** How many bytes `path` holds, or null when missing. Does not read the file. */
  size(path: string): Promise<number | null>;
}

/**
 * What one background content check ended in, as Boot logs it (`content update: <result>`).
 * 'updated': a newer release was downloaded just now and waits for the reload. 'staged': it was
 * downloaded by an earlier check and still waits. 'wrongPack': the server's manifest names another
 * pack than the one the game loads, so nothing was downloaded. 'invalid': the release's `pack.json`
 * failed the content check (P-02), so the installed version is kept. 'skipped': the release already
 * failed this launch and was left alone (src/core/updateWatch.ts releaseTries).
 */
export type UpdateResult = 'disabled' | 'none' | 'updated' | 'staged' | 'needAppUpdate' | 'failed' | 'offline' | 'wrongPack' | 'invalid' | 'skipped';

/**
 * Checks a downloaded `pack.json` (parsed, any shape) before it replaces the installed version:
 * the problems found, none when the game can boot with it (boot.ts packProblems: merged with the
 * base pack, validatePack).
 */
export type PackCheck = (pack: unknown) => string[];

/**
 * What {@link checkContent} found. 'disabled': the build has no server. 'offline': the server's
 * list could not be fetched or is not a manifest. 'wrongPack': it names another pack than the one
 * the game loads. 'needAppUpdate': the release needs a newer app. 'none': the installed release is
 * the server's (or newer). 'staged': the server's release is already downloaded and waits for the
 * next start. 'update': there is a newer release; `bytes` and `count` are what a download would
 * fetch (the files whose content neither the installed nor the downloaded list has).
 */
export type ContentCheck =
  | { kind: 'disabled' | 'offline' | 'wrongPack' | 'needAppUpdate' | 'none' }
  | { kind: 'staged'; version: string }
  | { kind: 'update'; remote: Manifest; bytes: number; count: number };

/**
 * How {@link stageUpdate} ended. 'staged': the release is downloaded whole and waits for the next
 * start. 'cancelled': `cancelled()` said stop. 'invalid': its `pack.json` failed the content check
 * (P-02). 'failed': anything else (a fetch, a hash, a write). In the last three the files already
 * verified stay on the device and the next try does not fetch them again.
 */
export type StageResult = 'staged' | 'failed' | 'invalid' | 'cancelled';

/**
 * How {@link commitStaged} ended. 'none': nothing was downloaded. 'committed': `version` is now the
 * installed release. 'dropped': the download was thrown away and the installed release stays:
 * `why` is 'old' (not newer than the installed one), 'incomplete' (a file is missing, cut short or
 * changed) or 'invalid' (its `pack.json` fails the content check, P-02). 'failed': the store could
 * not be read or the pointer not written; the download is kept for the next start.
 */
export type CommitResult =
  | { kind: 'none' }
  | { kind: 'committed'; version: string }
  | { kind: 'dropped'; version: string; why: 'old' | 'incomplete' | 'invalid' }
  | { kind: 'failed'; version: string };

/** Thrown inside stageUpdate when the content check rejects the release's pack. */
class InvalidPack extends Error {}

const MANIFEST_NAME = 'manifest.json';
const STAGED_NAME = 'next.json';
const PARTIAL_NAME = 'partial.json';
const PACK_FILE = 'pack.json';
const BLOB_DIR = 'files';
/** The store's own files in a pack's folder: no list may place a file there. */
const OWN_NAMES: ReadonlySet<string> = new Set([MANIFEST_NAME, STAGED_NAME, PARTIAL_NAME]);
/** How many files are looked at (by size) at a time. Not a download: the device's own storage. */
const LOOK_AT_ONCE = 8;

const encode = (v: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(v));
const decode = (b: Uint8Array): string => new TextDecoder().decode(b);

function parseVersion(v: string): number[] {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
  if (!m) throw new Error(`malformed version: ${v}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Compare two `major.minor.patch` versions numerically. Throws on malformed input. */
export function compareVersions(a: string, b: string): -1 | 0 | 1 {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i]! !== pb[i]!) return pa[i]! < pb[i]! ? -1 : 1;
  }
  return 0;
}

/** Decide whether to download, and which files, given installed (or null) and remote manifests. */
export function planUpdate(local: Manifest | null, remote: Manifest, appVersion: string): UpdatePlan {
  if (compareVersions(remote.minAppVersion, appVersion) > 0) return { action: 'needAppUpdate', files: [] };
  const sameLine = local !== null && local.packId === remote.packId;
  if (sameLine && compareVersions(remote.version, local.version) <= 0) return { action: 'none', files: [] };
  const have = new Map<string, string>();
  if (sameLine) for (const f of local.files) have.set(f.path, f.sha256);
  const files = remote.files.filter((f) => have.get(f.path) !== f.sha256).map((f) => f.path);
  return { action: 'download', files };
}

async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', data as BufferSource));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

const PACK_ID_RE = /^[A-Za-z0-9_-]+$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;

/** A relative path with `/` between its steps: not empty, no leading `/`, no backslash, no empty, `.` or `..` step. */
function isRelative(path: unknown): path is string {
  if (typeof path !== 'string' || path === '') return false;
  if (path.startsWith('/') || path.includes('\\')) return false;
  return path.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

function isSafePath(path: unknown): path is string {
  return isRelative(path) && path !== MANIFEST_NAME;
}

function packDir(packId: string): string {
  return `packs/${packId}/`;
}

/** Whether `at` is a place a list of pack `packId` may keep a file: under the pack's own folder, and none of the store's own files. */
function isDevicePath(packId: string, at: unknown): at is string {
  if (typeof at !== 'string' || !at.startsWith(packDir(packId))) return false;
  const rest = at.slice(packDir(packId).length);
  return isRelative(rest) && !OWN_NAMES.has(rest);
}

/**
 * Structural and safety validation of a manifest from the server or a list on the device: packId
 * `[A-Za-z0-9_-]+`, numeric 3-part versions, relative unique file paths (no `..`, no leading `/`,
 * no backslash, not `manifest.json`), lowercase 64-hex sha256, non-negative integer size, and an
 * `at` only when it is a safe path under `packs/<packId>/` that is not one of the store's lists.
 * @example isManifest(JSON.parse(text)) // true for what the content workflow publishes
 */
export function isManifest(v: unknown): v is Manifest {
  if (typeof v !== 'object' || v === null) return false;
  const m = v as Record<string, unknown>;
  if (typeof m.packId !== 'string' || !PACK_ID_RE.test(m.packId)) return false;
  if (typeof m.version !== 'string' || !VERSION_RE.test(m.version)) return false;
  if (typeof m.minAppVersion !== 'string' || !VERSION_RE.test(m.minAppVersion)) return false;
  if (!Array.isArray(m.files)) return false;
  const seen = new Set<string>();
  for (const f of m.files) {
    const e = f as Record<string, unknown> | null;
    if (typeof e !== 'object' || e === null) return false;
    if (!isSafePath(e.path) || seen.has(e.path)) return false;
    seen.add(e.path);
    if (typeof e.sha256 !== 'string' || !SHA256_RE.test(e.sha256)) return false;
    if (typeof e.size !== 'number' || !Number.isInteger(e.size) || e.size < 0) return false;
    if (e.at !== undefined && !isDevicePath(m.packId, e.at)) return false;
  }
  return true;
}

/** `m` as the server may give it: its four fields and each file's path, sha256 and size. Every `at` is dropped, so the server never says where the device keeps a file. */
function serverManifest(m: Manifest): Manifest {
  return {
    packId: m.packId, version: m.version, minAppVersion: m.minAppVersion,
    files: m.files.map((f) => ({ path: f.path, sha256: f.sha256, size: f.size })),
  };
}

/**
 * Where the device keeps the content with hash `sha256` of pack `packId`: `packs/<packId>/files/<sha256>`.
 * One place per content, whatever versions and paths list it.
 * @example blobPath('adult', entry.sha256) // 'packs/adult/files/9f86d0…'
 */
export function blobPath(packId: string, sha256: string): string {
  return `${packDir(packId)}${BLOB_DIR}/${sha256}`;
}

/**
 * Where the device keeps `entry` of its list `manifest` (installed or downloaded): the entry's
 * `at`, or for a list from a build before this store (no `at`) `packs/<packId>/<version>/<path>`.
 * @example const bytes = await store.read(fileAt(manifest, entry));
 */
export function fileAt(manifest: Manifest, entry: ManifestFile): string {
  return entry.at ?? `${packDir(manifest.packId)}${manifest.version}/${entry.path}`;
}

/** Whether `data` is the file `entry` lists: its size and sha256 match. */
export async function verified(data: Uint8Array | null, entry: ManifestFile): Promise<boolean> {
  return data !== null && data.length === entry.size && (await sha256Hex(data)) === entry.sha256;
}

function pointerPath(packId: string): string {
  return `${packDir(packId)}${MANIFEST_NAME}`;
}

function stagedPath(packId: string): string {
  return `${packDir(packId)}${STAGED_NAME}`;
}

function partialPath(packId: string): string {
  return `${packDir(packId)}${PARTIAL_NAME}`;
}

async function readJson(store: FileStore, path: string): Promise<unknown> {
  try {
    const bytes = await store.read(path);
    return bytes ? JSON.parse(decode(bytes)) : null;
  } catch {
    return null;
  }
}

/** Installed pointer manifest of `packId` (`packs/<packId>/manifest.json`), or null when missing, unparsable or invalid. */
export async function readLocalManifest(store: FileStore, packId: string): Promise<Manifest | null> {
  const v = await readJson(store, pointerPath(packId));
  return isManifest(v) && v.packId === packId ? v : null;
}

/**
 * The downloaded list of `packId` (`packs/<packId>/next.json`): the release that becomes the
 * installed one at the next start, or null when there is none or it cannot be read.
 * @example const waiting = (await readStagedManifest(files, 'adult'))?.version ?? null;
 */
export async function readStagedManifest(store: FileStore, packId: string): Promise<Manifest | null> {
  const v = await readJson(store, stagedPath(packId));
  return isManifest(v) && v.packId === packId ? v : null;
}

/** The note of files a download or a switch may leave behind (`partial.json`): the version it was written for and the places. */
type LeftNote = { version: string; files: string[] };

/** `packs/<packId>/partial.json`, or null. Only places a list of this pack could name are kept from it. */
async function readPartial(store: FileStore, packId: string): Promise<LeftNote | null> {
  const v = await readJson(store, partialPath(packId));
  if (typeof v !== 'object' || v === null) return null;
  const p = v as Record<string, unknown>;
  if (typeof p.version !== 'string' || !Array.isArray(p.files)) return null;
  return { version: p.version, files: p.files.filter((f): f is string => isDevicePath(packId, f)) };
}

/** Every place `manifest` points at. */
function places(manifest: Manifest | null): string[] {
  return manifest ? manifest.files.map((f) => fileAt(manifest, f)) : [];
}

/** Removes each of `paths` (places in pack `packId` only). True when every one is gone. Never throws. */
async function removeAll(store: FileStore, packId: string, paths: readonly string[]): Promise<boolean> {
  let all = true;
  for (const p of paths) {
    if (!isDevicePath(packId, p)) continue;
    try {
      await store.remove(p);
    } catch {
      all = false;
    }
  }
  return all;
}

/**
 * Runs `job` on each of `items`, at most `limit` at a time, starting them in order. Before each
 * start `stop()` is asked: once it is true, or a job threw, no more are started. Resolves when the
 * started ones have all finished; a job's error is thrown then (the first one).
 */
async function each<T>(items: readonly T[], limit: number, job: (item: T) => Promise<void>, stop: () => boolean = () => false): Promise<void> {
  let next = 0, halted = false;
  const failures: unknown[] = [];
  const worker = async (): Promise<void> => {
    while (!halted && next < items.length) {
      if (stop()) {
        halted = true;
        return;
      }
      const item = items[next++]!;
      try {
        await job(item);
      } catch (error) {
        failures.push(error);
        halted = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(Math.floor(limit) || 1, items.length)) }, worker));
  if (failures.length > 0) throw failures[0];
}

/**
 * Asks the server what there is to do and writes nothing: fetches `<baseUrl>/manifest.json` only
 * and compares it with the installed and the downloaded list. Empty `baseUrl` is 'disabled'; an
 * unreachable or malformed manifest 'offline'. With `localPackId` (the pack the game loads, config
 * meta.contentPackId), a manifest for another pack is 'wrongPack'. On 'update', `remote` is the
 * server's manifest with every `at` dropped, and `bytes` / `count` add up its files whose sha256 is
 * in neither list (a release that only changes the script is `pack.json` alone). Never throws.
 * @example const found = await checkContent({ baseUrl, appVersion, fetchBytes, store: files, localPackId: 'adult' });
 */
export async function checkContent(opts: {
  baseUrl: string;
  appVersion: string;
  fetchBytes: (url: string) => Promise<Uint8Array>;
  store: FileStore;
  localPackId?: string;
}): Promise<ContentCheck> {
  if (opts.baseUrl === '') return { kind: 'disabled' };
  const root = opts.baseUrl.replace(/\/+$/, '');
  try {
    const parsed: unknown = JSON.parse(decode(await opts.fetchBytes(`${root}/${MANIFEST_NAME}`)));
    if (!isManifest(parsed)) return { kind: 'offline' };
    const remote = serverManifest(parsed);
    if (opts.localPackId !== undefined && remote.packId !== opts.localPackId) return { kind: 'wrongPack' };
    const local = await readLocalManifest(opts.store, remote.packId);
    const plan = planUpdate(local, remote, opts.appVersion);
    if (plan.action === 'needAppUpdate') return { kind: 'needAppUpdate' };
    if (plan.action === 'none') return { kind: 'none' };
    const staged = await readStagedManifest(opts.store, remote.packId);
    if (staged !== null && compareVersions(remote.version, staged.version) <= 0) return { kind: 'staged', version: staged.version };
    const have = new Set<string>();
    for (const m of [local, staged]) for (const f of m?.files ?? []) have.add(f.sha256);
    let bytes = 0, count = 0;
    for (const f of remote.files) {
      if (have.has(f.sha256)) continue;
      bytes += f.size;
      count += 1;
    }
    return { kind: 'update', remote, bytes, count };
  } catch {
    return { kind: 'offline' };
  }
}

/**
 * Downloads release `remote` (from {@link checkContent}) beside the installed one, as the
 * downloaded list `next.json`. The installed list and the files it points at are never touched,
 * so the running game goes on reading its own version.
 * - `pack.json` comes first. With `check` (the game passes boot.ts packProblems) it is checked the
 *   moment it is there, before any picture is fetched and before it is written: one the game could
 *   not boot with ends in 'invalid' (P-02). With `check`, a release with no `pack.json` is 'invalid'.
 * - A file whose sha256 the installed or the downloaded list already points at is taken where it
 *   is: only its size is looked at (another size: fetched again). It is not read or written again.
 * - Otherwise `files/<sha256>` is looked at: one left by an interrupted run is read whole, hashed
 *   and kept when it matches. If not there or wrong, the file is fetched, checked against its size
 *   and sha256, and written there.
 * - `onProgress(done, total)` after each finished file: bytes of the files that were to be fetched
 *   (`total` is {@link checkContent}'s `bytes` unless a file the lists name turned out missing).
 *   Not called when there is nothing to fetch.
 * - `cancelled()` is asked before each file; true ends in 'cancelled'.
 * - `parallel` (default 1) files are fetched at a time, after `pack.json`.
 * - On 'failed', 'invalid' and 'cancelled' the verified files stay for the next run, and an earlier
 *   download of another version stays ready until this one is whole.
 * - `partial.json` names what the run may leave behind; files no list points at any more (of an
 *   earlier interrupted run, of the download this one replaces) are removed.
 * A manifest that is not valid, or not newer than the installed release, fails without writes.
 * Any `at` in `remote` is ignored. One run at a time. Never throws.
 * @example await stageUpdate({ baseUrl, remote: found.remote, fetchBytes, store: files, check: p => packProblems(base, p), parallel: tuning.contentParallel, onProgress, cancelled })
 */
export async function stageUpdate(opts: {
  baseUrl: string;
  remote: Manifest;
  fetchBytes: (url: string) => Promise<Uint8Array>;
  store: FileStore;
  check?: PackCheck;
  onProgress?: (done: number, total: number) => void;
  cancelled?: () => boolean;
  parallel?: number;
}): Promise<StageResult> {
  const { store } = opts;
  if (!isManifest(opts.remote)) return 'failed';
  const remote = serverManifest(opts.remote);
  const packId = remote.packId;
  const root = opts.baseUrl.replace(/\/+$/, '');
  const cancelled = (): boolean => opts.cancelled?.() === true;
  const checkPack = (data: Uint8Array): void => {
    if (!opts.check) return;
    let problems: string[];
    try {
      problems = opts.check(JSON.parse(decode(data)));
    } catch (e) {
      throw new InvalidPack(String(e));
    }
    if (problems.length > 0) throw new InvalidPack(problems.join('; '));
  };
  try {
    const installed = await readLocalManifest(store, packId);
    if (installed !== null && compareVersions(remote.version, installed.version) <= 0) return 'failed';
    const staged = await readStagedManifest(store, packId);
    const partial = await readPartial(store, packId);
    const packEntry = remote.files.find((f) => f.path === PACK_FILE);
    if (opts.check && !packEntry) return 'invalid';

    // 1. What the device already has: the places the two lists give for a content, looked at by size only.
    const listed = new Map<string, string[]>();
    for (const m of [installed, staged]) {
      for (const f of m?.files ?? []) listed.set(f.sha256, [...(listed.get(f.sha256) ?? []), fileAt(m!, f)]);
    }
    const at = new Map<string, string>();
    await each(remote.files, LOOK_AT_ONCE, async (e) => {
      for (const where of listed.get(e.sha256) ?? []) {
        if ((await store.size(where)) !== e.size) continue;
        at.set(e.path, where);
        return;
      }
    });
    // pack.json is checked whatever happens, so a copy on the device is read and hashed; one that does not match is fetched.
    let packData: Uint8Array | null = null;
    if (opts.check && packEntry && at.has(PACK_FILE)) {
      packData = await store.read(at.get(PACK_FILE)!);
      if (!(await verified(packData, packEntry))) {
        packData = null;
        at.delete(PACK_FILE);
      }
    }
    if (packData !== null) checkPack(packData);
    const todo = remote.files.filter((e) => !at.has(e.path));
    const total = todo.reduce((n, e) => n + e.size, 0);

    // 2. The note first: every place outside the installed release that this run will use or write,
    // that an interrupted run left, or that only the download it replaces points at. From here on a
    // kill, or a list lost in a failed write, leaves nothing the next run cannot find.
    const needed = new Set<string>([...at.values(), ...todo.map((e) => blobPath(packId, e.sha256))]);
    const running = new Set(places(installed)), waiting = new Set(places(staged));
    const leftovers: string[] = [];
    for (const p of new Set(partial?.files ?? [])) {
      if (!needed.has(p) && !running.has(p) && !waiting.has(p) && (await store.size(p)) !== null) leftovers.push(p);
    }
    const replaced = [...waiting].filter((p) => !needed.has(p) && !running.has(p));
    const noted = [...new Set([...[...needed].filter((p) => !running.has(p)), ...leftovers, ...replaced])];
    if (noted.length > 0) await store.write(partialPath(packId), encode({ version: remote.version, files: noted } satisfies LeftNote));
    let clean = await removeAll(store, packId, leftovers);

    // 3. The files, pack.json first.
    let done = 0;
    const secure = async (e: ManifestFile): Promise<void> => {
      const blob = blobPath(packId, e.sha256);
      let data = (await store.size(blob)) === e.size ? await store.read(blob) : null;
      const kept = await verified(data, e);
      if (!kept) {
        data = await opts.fetchBytes(`${root}/${e.path}`);
        if (!(await verified(data, e))) throw new Error(`verification failed: ${e.path}`);
      }
      if (e === packEntry) checkPack(data!);
      if (!kept) await store.write(blob, data!);
      at.set(e.path, blob);
      done += e.size;
      opts.onProgress?.(done, total);
    };
    const first = todo.filter((e) => e === packEntry), rest = todo.filter((e) => e !== packEntry);
    let stopped = false;
    const stop = (): boolean => (stopped ||= cancelled());
    await each(first, 1, secure, stop);
    if (!stopped) await each(rest, opts.parallel ?? 1, secure, stop);
    if (stopped) return 'cancelled';

    // 4. Whole: the downloaded list. The installed list is not touched; commitStaged switches.
    const next: Manifest = { ...remote, files: remote.files.map((e) => ({ ...e, at: at.get(e.path)! })) };
    await store.write(stagedPath(packId), encode(next));
    clean = (await removeAll(store, packId, replaced)) && clean;
    if (clean && (noted.length > 0 || partial !== null)) await store.remove(partialPath(packId)).catch(() => undefined);
    return 'staged';
  } catch (e) {
    return e instanceof InvalidPack ? 'invalid' : 'failed';
  }
}

/**
 * The switch, called once at a start before anything reads the content: the downloaded list
 * (`next.json`) becomes the installed one.
 * 1. Nothing downloaded: 'none'.
 * 2. A download that is not newer than the installed release is dropped ('old').
 * 3. Every file must be there (by size), and `pack.json` is read, hashed and, with `check`, checked
 *    again: the base pack may have changed with a new APK since the download. Anything wrong drops
 *    the download and the installed release stays (P-02): 'incomplete' or 'invalid'.
 * 4. The pointer is written: that one write is the switch. Then `next.json` goes, and the files
 *    of the old release the new list does not point at (best effort; they are noted in
 *    `partial.json` first, so a kill in between leaves them for the next download to remove).
 * A dropped download's files are noted the same way: the next download takes them over or removes
 * them. Never throws.
 * @example const switched = await commitStaged({ store: files, packId: 'adult', check: p => packProblems(base, p) });
 */
export async function commitStaged(opts: { store: FileStore; packId: string; check?: PackCheck }): Promise<CommitResult> {
  const { store, packId } = opts;
  const staged = await readStagedManifest(store, packId);
  if (staged === null) return { kind: 'none' };
  const { version } = staged;
  try {
    const installed = await readLocalManifest(store, packId);
    const partial = await readPartial(store, packId);
    const kept = new Set(places(installed));
    /** Adds `paths` to the note, so that what is not removed now is found by the next download. Best effort. */
    const note = async (paths: readonly string[]): Promise<void> => {
      if (paths.length === 0) return;
      const files = [...new Set([...(partial?.files ?? []), ...paths])];
      await store.write(partialPath(packId), encode({ version: partial?.version ?? version, files } satisfies LeftNote)).catch(() => undefined);
    };
    const drop = async (why: 'old' | 'incomplete' | 'invalid'): Promise<CommitResult> => {
      await note([...new Set(places(staged))].filter((p) => !kept.has(p)));
      await store.remove(stagedPath(packId)).catch(() => undefined);
      return { kind: 'dropped', version, why };
    };
    if (installed !== null && compareVersions(version, installed.version) <= 0) return await drop('old');
    let whole = true;
    await each(staged.files, LOOK_AT_ONCE, async (f) => {
      if ((await store.size(fileAt(staged, f))) !== f.size) whole = false;
    }, () => !whole);
    if (!whole) return await drop('incomplete');
    const packEntry = staged.files.find((f) => f.path === PACK_FILE);
    if (packEntry) {
      const data = await store.read(fileAt(staged, packEntry));
      if (data === null || !(await verified(data, packEntry))) return await drop('incomplete');
      if (opts.check) {
        let problems: string[];
        try {
          problems = opts.check(JSON.parse(decode(data)));
        } catch (e) {
          problems = [String(e)];
        }
        if (problems.length > 0) return await drop('invalid');
      }
    } else if (opts.check) {
      return await drop('invalid');
    }
    const now = new Set(places(staged));
    const old = [...kept].filter((p) => !now.has(p));
    await note(old);
    await store.write(pointerPath(packId), encode(staged));
    await store.remove(stagedPath(packId)).catch(() => undefined);
    const gone = await removeAll(store, packId, old);
    if (old.length > 0 && gone && partial === null) await store.remove(partialPath(packId)).catch(() => undefined);
    return { kind: 'committed', version };
  } catch {
    return { kind: 'failed', version };
  }
}

/**
 * Installed content pack: reads the pointer manifest, then its `pack.json` where the list keeps it
 * ({@link fileAt}), and checks it against the manifest's sha256 for `pack.json`. Missing,
 * mismatching or unparsable -> null. The result is NOT validated against `validatePack`; the
 * caller must validate it.
 * @example const installed = await loadInstalledPack(defaultFileStore(), 'adult');
 */
export async function loadInstalledPack(store: FileStore, packId: string): Promise<ContentPack | null> {
  const manifest = await readLocalManifest(store, packId);
  const entry = manifest?.files.find((f) => f.path === PACK_FILE);
  if (!manifest || !entry) return null;
  try {
    const bytes = await store.read(fileAt(manifest, entry));
    if (bytes === null) return null;
    if (!(await verified(bytes, entry))) return null;
    const v: unknown = JSON.parse(decode(bytes));
    return typeof v === 'object' && v !== null ? (v as ContentPack) : null;
  } catch {
    return null;
  }
}
