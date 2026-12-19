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

/** Outcome of {@link updateContent}. */
export type UpdateResult = 'disabled' | 'none' | 'updated' | 'needAppUpdate' | 'failed' | 'offline';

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

/**
 * Download the planned files into `staging/<packId>/`, verify sha256 and size, then move them to
 * `packs/<packId>/` and write the manifest last (the commit marker). Any failure removes the staged
 * files and returns 'failed'; installed files are untouched until verification has passed. Never throws.
 */
export async function applyUpdate(
  plan: UpdatePlan,
  remote: Manifest,
  fetchFile: (path: string) => Promise<Uint8Array>,
  store: FileStore,
): Promise<'ok' | 'failed'> {
  if (plan.action !== 'download') return 'ok';
  const staged: string[] = [];
  try {
    for (const path of plan.files) {
      const entry = remote.files.find((f) => f.path === path);
      if (!entry) throw new Error(`not in manifest: ${path}`);
      const data = await fetchFile(path);
      if (data.length !== entry.size || (await sha256Hex(data)) !== entry.sha256) {
        throw new Error(`verification failed: ${path}`);
      }
      const dest = `staging/${remote.packId}/${path}`;
      staged.push(dest);
      await store.write(dest, data);
    }
    for (const path of plan.files) {
      await store.rename(`staging/${remote.packId}/${path}`, `packs/${remote.packId}/${path}`);
    }
    await store.write(
      `packs/${remote.packId}/${MANIFEST_NAME}`,
      new TextEncoder().encode(JSON.stringify(remote)),
    );
    return 'ok';
  } catch {
    for (const p of staged) {
      try {
        await store.remove(p);
      } catch {
        /* best effort */
      }
    }
    return 'failed';
  }
}

function isManifest(v: unknown): v is Manifest {
  if (typeof v !== 'object' || v === null) return false;
  const m = v as Record<string, unknown>;
  return (
    typeof m.packId === 'string' &&
    m.packId.length > 0 &&
    typeof m.version === 'string' &&
    typeof m.minAppVersion === 'string' &&
    Array.isArray(m.files) &&
    m.files.every((f) => {
      const e = f as Record<string, unknown> | null;
      return (
        typeof e === 'object' &&
        e !== null &&
        typeof e.path === 'string' &&
        typeof e.sha256 === 'string' &&
        typeof e.size === 'number'
      );
    })
  );
}

async function readJson(store: FileStore, path: string): Promise<unknown> {
  try {
    const bytes = await store.read(path);
    return bytes ? JSON.parse(new TextDecoder().decode(bytes)) : null;
  } catch {
    return null;
  }
}

/** Installed manifest of `packId`, or null when missing or unparsable. */
export async function readLocalManifest(store: FileStore, packId: string): Promise<Manifest | null> {
  const v = await readJson(store, `packs/${packId}/${MANIFEST_NAME}`);
  return isManifest(v) ? v : null;
}

/** Installed content pack (`packs/<packId>/pack.json`), or null when missing or unparsable. */
export async function loadInstalledPack(store: FileStore, packId: string): Promise<ContentPack | null> {
  const v = await readJson(store, `packs/${packId}/${PACK_FILE}`);
  return typeof v === 'object' && v !== null ? (v as ContentPack) : null;
}

/**
 * Check the distribution server and install a newer pack if there is one.
 * Empty `baseUrl` disables updates; an unreachable or malformed remote manifest yields 'offline'. Never throws.
 */
export async function updateContent(opts: {
  baseUrl: string;
  appVersion: string;
  fetchBytes: (url: string) => Promise<Uint8Array>;
  store: FileStore;
  localPackId?: string;
}): Promise<UpdateResult> {
  if (opts.baseUrl === '') return 'disabled';
  const root = opts.baseUrl.replace(/\/+$/, '');
  try {
    let remote: Manifest;
    try {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(await opts.fetchBytes(`${root}/${MANIFEST_NAME}`)));
      if (!isManifest(parsed)) return 'offline';
      remote = parsed;
      parseVersion(remote.version);
      parseVersion(remote.minAppVersion);
    } catch {
      return 'offline';
    }
    const local = await readLocalManifest(opts.store, opts.localPackId ?? remote.packId);
    const plan = planUpdate(local, remote, opts.appVersion);
    if (plan.action === 'needAppUpdate') return 'needAppUpdate';
    if (plan.action === 'none') return 'none';
    const res = await applyUpdate(plan, remote, (p) => opts.fetchBytes(`${root}/${p}`), opts.store);
    return res === 'ok' ? 'updated' : 'failed';
  } catch {
    return 'failed';
  }
}
