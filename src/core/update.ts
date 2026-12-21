import type { ContentPack } from './types';

/** One downloadable file of a pack, as listed by the distribution server. */
export type ManifestFile = { path: string; sha256: string; size: number };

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
}

/**
 * Outcome of {@link updateContent}. 'wrongPack': the server's manifest names another pack than the
 * one the game loads (`localPackId`), so nothing was installed. 'invalid': the new version's files
 * downloaded and verified, but its `pack.json` failed the content check (P-02), so the installed
 * version was kept. 'skipped': the caller's `skip` turned the server's new version down (one that
 * already failed this launch), so nothing was downloaded.
 */
export type UpdateResult = 'disabled' | 'none' | 'updated' | 'needAppUpdate' | 'failed' | 'offline' | 'wrongPack' | 'invalid' | 'skipped';

/**
 * Checks a downloaded `pack.json` (parsed, any shape) before it replaces the installed version:
 * the problems found, none when the game can boot with it (boot.ts packProblems: merged with the
 * base pack, validatePack).
 */
export type PackCheck = (pack: unknown) => string[];

/** Thrown inside applyUpdate when the content check rejects the staged pack. */
class InvalidPack extends Error {}

const MANIFEST_NAME = 'manifest.json';
const PACK_FILE = 'pack.json';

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

function isSafePath(path: unknown): path is string {
  if (typeof path !== 'string' || path === '' || path === MANIFEST_NAME) return false;
  if (path.startsWith('/') || path.includes('\\')) return false;
  return path.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

/**
 * Structural and safety validation of a manifest from the server or the pointer file: packId
 * `[A-Za-z0-9_-]+`, numeric 3-part versions, relative unique file paths (no `..`, no leading `/`,
 * no backslash, not `manifest.json`), lowercase 64-hex sha256, non-negative integer size.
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
  }
  return true;
}

/** Store path of `path` inside the installed (or to-be-installed) version of `manifest`: `packs/<packId>/<version>/<path>`. */
export function installedPath(manifest: Manifest, path: string): string {
  return `packs/${manifest.packId}/${manifest.version}/${path}`;
}

/** Whether `data` is the file `entry` lists: its size and sha256 match. */
export async function verified(data: Uint8Array | null, entry: ManifestFile): Promise<boolean> {
  return data !== null && data.length === entry.size && (await sha256Hex(data)) === entry.sha256;
}

/**
 * Install remote version V under `packs/<packId>/<V>/` (the version dir is the staging area; nothing
 * references it until commit). Files in `plan.files` are fetched; the others are copied from the
 * currently installed version when they still verify, else fetched. Every file is checked against its
 * manifest size and sha256. With `check`, the staged `pack.json` must then parse and pass it (P-02);
 * a missing, unparsable or rejected one is 'invalid'. Commit = writing the remote manifest to the
 * pointer `packs/<packId>/manifest.json` LAST; after that the old version's files are removed (best
 * effort). Any failure before the pointer write removes what was written under the new version dir
 * and returns 'failed' (or 'invalid'), leaving the old pointer and old files untouched. An invalid
 * manifest, or one whose version equals the installed one, fails without writes. Never throws.
 */
export async function applyUpdate(
  plan: UpdatePlan,
  remote: Manifest,
  fetchFile: (path: string) => Promise<Uint8Array>,
  store: FileStore,
  check?: PackCheck,
): Promise<'ok' | 'failed' | 'invalid'> {
  if (plan.action !== 'download') return 'ok';
  if (!isManifest(remote)) return 'failed';
  const written: string[] = [];
  let current: Manifest | null = null;
  let packBytes: Uint8Array | null = null;
  try {
    current = await readLocalManifest(store, remote.packId);
    if (current !== null && current.version === remote.version) return 'failed';
    const toFetch = new Set(plan.files);
    for (const path of toFetch) if (!remote.files.some((f) => f.path === path)) return 'failed';
    for (const entry of remote.files) {
      let data: Uint8Array | null = null;
      if (!toFetch.has(entry.path) && current !== null) {
        const old = current.files.find((f) => f.path === entry.path);
        if (old) {
          const local = await store.read(installedPath(current, entry.path));
          if (local !== null && (await verified(local, entry))) data = local;
        }
      }
      if (data === null) {
        const fetched = await fetchFile(entry.path);
        if (!(await verified(fetched, entry))) throw new Error(`verification failed: ${entry.path}`);
        data = fetched;
      }
      const dest = installedPath(remote, entry.path);
      written.push(dest);
      await store.write(dest, data);
      if (entry.path === PACK_FILE) packBytes = data;
    }
    if (check) {
      let problems: string[];
      try {
        if (packBytes === null) throw new Error(`no ${PACK_FILE}`);
        problems = check(JSON.parse(new TextDecoder().decode(packBytes)));
      } catch (e) {
        throw new InvalidPack(String(e));
      }
      if (problems.length > 0) throw new InvalidPack(problems.join('; '));
    }
    await store.write(pointerPath(remote.packId), new TextEncoder().encode(JSON.stringify(remote)));
  } catch (e) {
    for (const p of written) {
      try {
        await store.remove(p);
      } catch {
        /* best effort */
      }
    }
    return e instanceof InvalidPack ? 'invalid' : 'failed';
  }
  if (current !== null) {
    for (const f of current.files) {
      try {
        await store.remove(installedPath(current, f.path));
      } catch {
        /* best effort: the pointer already names the new version */
      }
    }
  }
  return 'ok';
}

function pointerPath(packId: string): string {
  return `packs/${packId}/${MANIFEST_NAME}`;
}

async function readJson(store: FileStore, path: string): Promise<unknown> {
  try {
    const bytes = await store.read(path);
    return bytes ? JSON.parse(new TextDecoder().decode(bytes)) : null;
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
 * Installed content pack: reads the pointer manifest, then `packs/<packId>/<version>/pack.json`, and
 * checks it against the manifest's sha256 for `pack.json`. Missing, mismatching or unparsable -> null.
 * The result is NOT validated against `validatePack`; the caller must validate it.
 */
export async function loadInstalledPack(store: FileStore, packId: string): Promise<ContentPack | null> {
  const manifest = await readLocalManifest(store, packId);
  const entry = manifest?.files.find((f) => f.path === PACK_FILE);
  if (!manifest || !entry) return null;
  try {
    const bytes = await store.read(installedPath(manifest, PACK_FILE));
    if (bytes === null) return null;
    if (!(await verified(bytes, entry))) return null;
    const v: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof v === 'object' && v !== null ? (v as ContentPack) : null;
  } catch {
    return null;
  }
}

/**
 * Check the distribution server and install a newer pack if there is one.
 * Empty `baseUrl` disables updates; an unreachable or malformed remote manifest yields 'offline'.
 * With `localPackId` (the pack the game loads, config meta.contentPackId), a remote manifest for
 * another packId is refused as 'wrongPack' before anything is fetched or written: installed under
 * the other id it would never be loaded. With `check` (the game passes boot.ts packProblems), a new
 * version whose pack.json fails it is not installed: 'invalid', the installed version stays (P-02).
 * With `skip`, a version that would be downloaded is first passed to it, and true leaves it alone:
 * 'skipped' (the game skips a release that already failed during this launch, src/core/updateWatch.ts).
 * Never throws.
 */
export async function updateContent(opts: {
  baseUrl: string;
  appVersion: string;
  fetchBytes: (url: string) => Promise<Uint8Array>;
  store: FileStore;
  localPackId?: string;
  check?: PackCheck;
  skip?: (version: string) => boolean;
}): Promise<UpdateResult> {
  if (opts.baseUrl === '') return 'disabled';
  const root = opts.baseUrl.replace(/\/+$/, '');
  try {
    let remote: Manifest;
    try {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(await opts.fetchBytes(`${root}/${MANIFEST_NAME}`)));
      if (!isManifest(parsed)) return 'offline';
      remote = parsed;
    } catch {
      return 'offline';
    }
    if (opts.localPackId !== undefined && remote.packId !== opts.localPackId) return 'wrongPack';
    const local = await readLocalManifest(opts.store, opts.localPackId ?? remote.packId);
    const plan = planUpdate(local, remote, opts.appVersion);
    if (plan.action === 'needAppUpdate') return 'needAppUpdate';
    if (plan.action === 'none') return 'none';
    if (opts.skip?.(remote.version)) return 'skipped';
    const res = await applyUpdate(plan, remote, (p) => opts.fetchBytes(`${root}/${p}`), opts.store, opts.check);
    return res === 'ok' ? 'updated' : res;
  } catch {
    return 'failed';
  }
}
