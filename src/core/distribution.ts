// The distribution server's layout (docs/handoff/06-distribution.md): where the game reads it,
// what a release holds, and the pictures a pack brings. A release is what the content workflow
// publishes from the server's upload folder: pack.json, the pictures under art/<sha>/<key>.<ext>
// (a path that changes only when the picture does, so a cached old copy is never served under
// it), and manifest.json listing every file with its sha256 (src/core/update.ts). Pure: no
// Phaser, no fetch; Node runs it for the workflow (tools/content/publish.mjs).
import type { ContentPack } from './types';
import { installedPath, readLocalManifest, verified, type FileStore, type Manifest, type ManifestFile } from './update';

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
 * from `store` and checked against its manifest: key to bytes. A missing or changed file is left out
 * and named in `failed`. Never throws.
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
      const data = await store.read(installedPath(manifest, entry.path));
      if (await verified(data, entry)) files.set(key, data!);
      else failed.push(key);
    } catch {
      failed.push(key);
    }
  }
  return { files, failed };
}

/** A pack with nothing in it, for a release that only brings pictures. */
export function emptyPack(id: string, version: string): ContentPack {
  return { id, version, characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, scenes: {}, chapters: {}, upgrades: [], scripts: {}, events: {} };
}

/** The release file the ranking server reads (spec 2026-12-23-seasons-ranking-board §5.2); no manifest lists it. */
export const RULES_FILE = 'rules.json';

/**
 * What `rules.json` holds: a release pack's battle data and season events, without its scripts,
 * scenes or chapters (no story text), under the release's pack id and version (the manifest's,
 * which an installed game reports as its content version).
 */
export type RulesFile = Pick<ContentPack, 'id' | 'version' | 'characters' | 'skills' | 'enemies' | 'augments' | 'runs' | 'upgrades'> & {
  events: NonNullable<ContentPack['events']>;
};

/**
 * The `rules.json` of a release whose pack.json is `pack`: its own entries only, not merged with
 * the base pack, so the server lays them over the base pack of the build it replays (by id, as
 * mergePacks does). A collection the pack lacks is empty. Not mutated; a deep copy.
 * @example writeFileSync('rules.json', JSON.stringify(releaseRules(pack, { packId: 'adult', version: '1.0.9' })));
 */
export function releaseRules(pack: ContentPack, release: { packId: string; version: string }): RulesFile {
  return structuredClone({
    id: release.packId,
    version: release.version,
    characters: pack.characters ?? {},
    skills: pack.skills ?? {},
    enemies: pack.enemies ?? {},
    augments: pack.augments ?? {},
    runs: pack.runs ?? {},
    upgrades: pack.upgrades ?? [],
    events: pack.events ?? {},
  });
}

/** A file of the upload folder: its name there (e.g. `art/taeho_default_neutral.webp`) and its bytes. */
export type UploadFile = { name: string; data: Uint8Array };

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
