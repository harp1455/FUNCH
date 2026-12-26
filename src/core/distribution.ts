// The distribution server's layout (docs/handoff/06-distribution.md): where the game reads it,
// what a release holds, and the pictures a pack brings. A release is what the content workflow
// publishes from the server's upload folder: pack.json, the pictures under art/<sha>/<key>.<ext>
// (a path that changes only when the picture does, so a cached old copy is never served under
// it), and manifest.json listing every file with its sha256 (src/core/update.ts). Pure: no
// Phaser, no fetch; Node runs it for the workflow (tools/content/publish.mjs).
import type { ContentPack } from './types';
import { fileAt, readLocalManifest, verified, type FileStore, type Manifest, type ManifestFile } from './update';

/** A picture's name, which is its texture key and what scripts ask for: lower-case words joined by `_` (guide 02 §4). */
export const ART_NAME = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;

/** What the name of a picture waiting to be fitted starts with: it may lie in the upload folder, and no release brings it. */
const RAW = 'raw_';

/** The picture types a pack can bring. */
const ART_EXT = /^(webp|png)$/;

/** A picture's path in a release: `art/<first 12 of its sha256>/<key>.<ext>`. */
const ART_PATH = /^art\/[0-9a-f]{12}\/([^/]+)\.([a-z]+)$/;

/**
 * Where the game checks for content: `configured` (config meta.contentBaseUrl, for a test server)
 * when set, else the build's server root (the APK workflow's R2_PUBLIC_URL secret, never in the
 * repository) joined with `path` (config meta.contentPath), else '' (no updates).
 * @example contentBaseUrl('https://cdn.example.com/', '', 'funch/live') // 'https://cdn.example.com/funch/live'
 */
export function contentBaseUrl(root: string, configured: string, path: string): string {
  if (configured.trim() !== '') return configured.trim();
  const trimmed = root.trim().replace(/\/+$/, '');
  if (trimmed === '') return '';
  // A dashboard often shows a public domain without its scheme; the server is reached over https.
  const r = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const p = path.trim().replace(/^\/+|\/+$/g, '');
  return p === '' ? r : `${r}/${p}`;
}

/** Bytes from base64 (what the Android plugin hands over for a fetched file). */
export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Lower-case hex sha256 of `data`. */
export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', data as BufferSource));
  return Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
}

/** The pictures a manifest lists, by texture key (paths that are not pictures are not in it). */
export function packArt(manifest: Manifest): Map<string, ManifestFile> {
  const out = new Map<string, ManifestFile>();
  for (const f of manifest.files) {
    const m = ART_PATH.exec(f.path);
    if (m && ART_NAME.test(m[1]) && ART_EXT.test(m[2])) out.set(m[1], f);
  }
  return out;
}

/**
 * The pictures of the installed pack `packId` whose key `want` accepts (every one by default), read
 * from `store` where its list keeps each one (update.ts fileAt: an install from an older build is
 * read in its old place) and checked against the manifest: key to bytes. A missing or changed file
 * is left out and named in `failed`. Never throws.
 * @example await installedArt(files, 'adult', key => key === 'cg_taeho_gym_01')
 */
export async function installedArt(
  store: FileStore, packId: string, want: (key: string) => boolean = () => true,
): Promise<{ files: Map<string, Uint8Array>; failed: string[] }> {
  const files = new Map<string, Uint8Array>(), failed: string[] = [];
  const manifest = await readLocalManifest(store, packId).catch(() => null);
  if (!manifest) return { files, failed };
  for (const [key, entry] of packArt(manifest)) {
    if (!want(key)) continue;
    try {
      const data = await store.read(fileAt(manifest, entry));
      if (await verified(data, entry)) files.set(key, data!);
      else failed.push(key);
    } catch {
      failed.push(key);
    }
  }
  return { files, failed };
}

/** A pack with nothing in it (no season events either), for a release that only brings pictures. */
export function emptyPack(id: string, version: string): ContentPack {
  return { id, version, characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, scenes: {}, chapters: {}, upgrades: [], scripts: {}, events: {} };
}

/** A file of the upload folder: its name there (e.g. `art/taeho_default_neutral.webp`) and its bytes. */
export type UploadFile = { name: string; data: Uint8Array };

/**
 * An error about the upload folder whose message the public release log may print
 * (tools/content/publish.mjs): it names a file by its place in the sorted list and an entry by its
 * part and id, never a file's name or its text. The upload readers (uploadPack, uploadSeasons.ts,
 * uploadScripts.ts) throw it; publishCheck.ts prints any other error by its kind alone, because an
 * engine's own message (JSON.parse's, a TypeError's) can quote the bytes it stopped on.
 * @example throw new UploadError('pack.json is not JSON');
 */
export class UploadError extends Error {
  override name = 'UploadError';
}

/**
 * The upload folder's `pack.json` as an object (each collection as the file has it, unchecked), or
 * an empty pack `packId` / `version` when there is none. Throws UploadError 'pack.json is not
 * JSON' or 'pack.json is not a pack' (JSON that is not an object): never the parser's message,
 * which quotes the file.
 * @example const pack = uploadPack(upload, { packId: 'adult', version: '1.0.9' });
 */
export function uploadPack(upload: readonly UploadFile[], opts: { packId: string; version: string }): Record<string, unknown> {
  const file = upload.find((f) => f.name === 'pack.json');
  if (!file) return emptyPack(opts.packId, opts.version) as unknown as Record<string, unknown>;
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(file.data));
  } catch {
    throw new UploadError('pack.json is not JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new UploadError('pack.json is not a pack');
  return parsed as Record<string, unknown>;
}

/** A release to publish: the manifest (written last) and every other file by its path. */
export type Release = { manifest: Manifest; files: { path: string; data: Uint8Array }[]; skipped: string[] };

/**
 * Builds release `version` of pack `packId` from the upload folder's files: `pack.json` (else an
 * empty pack) and every `art/<key>.webp|png` whose key is a picture name. Anything else, and a
 * `raw_…` original still waiting to be fitted, is left out and named in `skipped`. Paths in the manifest are sorted.
 * @example await buildRelease({ packId: 'adult', version: '1.0.7', minAppVersion: '0.1.0', upload })
 */
export async function buildRelease(opts: { packId: string; version: string; minAppVersion: string; upload: readonly UploadFile[] }): Promise<Release> {
  const files: { path: string; data: Uint8Array }[] = [], skipped: string[] = [];
  let pack: Uint8Array | null = null;
  const keys = new Set<string>();
  for (const f of opts.upload) {
    if (f.name === 'pack.json') { pack = f.data; continue; }
    const m = /^art\/([^/]+)\.([a-z]+)$/.exec(f.name);
    if (!m || !ART_NAME.test(m[1]) || m[1].startsWith(RAW) || !ART_EXT.test(m[2]) || keys.has(m[1])) { skipped.push(f.name); continue; }
    keys.add(m[1]);
    files.push({ path: `art/${(await sha256Hex(f.data)).slice(0, 12)}/${m[1]}.${m[2]}`, data: f.data });
  }
  files.push({ path: 'pack.json', data: pack ?? new TextEncoder().encode(JSON.stringify(emptyPack(opts.packId, opts.version))) });
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const listed: ManifestFile[] = [];
  for (const f of files) listed.push({ path: f.path, sha256: await sha256Hex(f.data), size: f.data.length });
  return { manifest: { packId: opts.packId, version: opts.version, minAppVersion: opts.minAppVersion, files: listed }, files, skipped };
}
