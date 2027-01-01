// FUNCH script server: a Cloudflare Worker between the script editor and the R2 bucket.
// The editor sends its editor key; this Worker alone holds the bucket (through its R2 binding) and
// the GitHub token that starts the content workflow, so neither key is ever in the app.
// Spec: docs/superpowers/specs/2026-12-21-script-server-design.md §4

import { boardRequest, publishBoard } from './board.ts';

/** The R2 object fields this Worker reads. */
export type BucketObject = { key: string; etag: string; size: number; uploaded: Date };

/** The part of an R2 bucket binding this Worker uses (R2Bucket in @cloudflare/workers-types). */
export interface Bucket {
  get(key: string): Promise<(BucketObject & { text(): Promise<string> }) | null>;
  put(key: string, value: string, opts?: { onlyIf?: { etagMatches?: string } | Headers; httpMetadata?: { contentType?: string } }): Promise<BucketObject | null>;
  delete(key: string): Promise<void>;
  list(opts: { prefix: string; cursor?: string }): Promise<{ objects: BucketObject[]; truncated: boolean; cursor?: string }>;
}

export type Env = {
  BUCKET: Bucket;
  /** The editor key (GitHub secret SCRIPT_SERVER_TOKEN). */
  EDITOR_TOKEN: string;
  /** Optional stable key for notice storage across editor key rotations. */
  NOTICE_KEY?: string;
  /** A fine-grained GitHub token with Actions read and write on the repository (SCRIPT_SERVER_GH_TOKEN). */
  GH_TOKEN: string;
  /** owner/name of the repository whose content workflow publishes the pack. */
  REPO: string;
  /** The content workflow's file name. */
  WORKFLOW: string;
  /** Where scripts live in the bucket, ending in `/`. */
  PREFIX: string;
  /** Where the user uploads pictures (`<key>.webp|png`), ending in `/`. Default: beside PREFIX, `art/`. */
  ART_PREFIX?: string;
  /** Where the user uploads sounds (`<name>.mp3|m4a|ogg`), ending in `/`. Default: beside PREFIX, `sound/`. */
  SOUND_PREFIX?: string;
};

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Pages allowed to call this server from a browser: the web editor, the APK's WebView, local dev. */
const ORIGINS = new Set(['https://harp1455.github.io', 'https://localhost', 'capacitor://localhost', 'http://localhost:4317', 'http://localhost:5173']);
/** A script's file name in the bucket folder. */
export const NAME = /^[a-z0-9][a-z0-9_-]{0,63}\.md$/;
/** Largest script text, in UTF-8 bytes. */
export const MAX_BYTES = 1_000_000;
const MIN_KEY = 20;
/** A picture's or a sound's name: its file name without the type (the game's ART_NAME / SOUND_NAME). */
export const ASSET_NAME = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
const TYPE = 'text/markdown; charset=utf-8';

function cors(origin: string | null): Record<string, string> {
  return origin && ORIGINS.has(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : { Vary: 'Origin' };
}

function json(status: number, body: unknown, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(origin) },
  });
}

async function digest(s: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}

/** Compares the sent key with the server's in time that does not depend on where they differ. */
async function keyMatches(sent: string, want: string): Promise<boolean> {
  const [a, b] = await Promise.all([digest(sent), digest(want)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** The folder beside the scripts' one: `funch/upload/scripts/` gives `funch/upload/<name>/`. */
function beside(env: Env, name: string): string {
  return `${env.PREFIX.replace(/[^/]+\/$/, '')}${name}/`;
}

/**
 * The file types a release takes from each folder, as src/core/distribution.ts buildRelease does
 * (ART_EXT, SOUND_TYPES): a name only there in another type never reaches a phone.
 */
const ART_TYPES = /^(webp|png)$/;
const SOUND_TYPES = /^(mp3|m4a|ogg)$/;

/** What a picture or sound still to be fitted starts with; no release brings it (distribution.ts RAW). */
const RAW = 'raw_';

/**
 * The names (file names without the type) of every file directly in `prefix` that a release would
 * bring, sorted, once each.
 */
async function names(bucket: Bucket, prefix: string, types: RegExp): Promise<string[]> {
  const out = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix, cursor });
    for (const o of page.objects) {
      const m = /^([^/]+)\.([a-z0-9]+)$/.exec(o.key.slice(prefix.length));
      if (m && types.test(m[2]) && ASSET_NAME.test(m[1]) && !m[1].startsWith(RAW)) out.add(m[1]);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return [...out].sort();
}

function github(env: Env, path: string): string {
  return `https://api.github.com/repos/${env.REPO}/actions/workflows/${env.WORKFLOW}${path}`;
}

function ghHeaders(env: Env): Record<string, string> {
  return {
    Authorization: `Bearer ${env.GH_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'funch-script-server',
  };
}

/**
 * Builds the request handler. `gh` is how it calls the GitHub API (the global fetch in the Worker).
 * @example export default { fetch: makeHandler(fetch) }
 */
export function makeHandler(gh: Fetch) {
  return async function handle(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get('Origin');
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...cors(origin),
          ...(origin && ORIGINS.has(origin) ? {
            'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': 'Authorization, Content-Type',
            'Access-Control-Max-Age': '86400',
          } : {}),
        },
      });
    }
    if (!env.EDITOR_TOKEN || env.EDITOR_TOKEN.length < MIN_KEY) return json(503, { error: 'not-set-up' }, origin);
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ') || !(await keyMatches(auth.slice(7), env.EDITOR_TOKEN))) return json(401, { error: 'key' }, origin);

    const url = new URL(req.url);
    const path = url.pathname;
    if (path === '/notices') {
      try { return await boardRequest(req, env, (status, body) => json(status, body, origin)); }
      catch { return json(500, { error: 'board' }, origin); }
    }

    if (path === '/scripts') {
      if (req.method !== 'GET') return json(405, { error: 'method' }, origin);
      const scripts: { name: string; etag: string; size: number; uploaded: number }[] = [];
      let cursor: string | undefined;
      do {
        const page = await env.BUCKET.list({ prefix: env.PREFIX, cursor });
        for (const o of page.objects) {
          const name = o.key.slice(env.PREFIX.length);
          if (NAME.test(name)) scripts.push({ name, etag: o.etag, size: o.size, uploaded: o.uploaded.getTime() });
        }
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      return json(200, { scripts }, origin);
    }

    // the names of the pictures and sounds uploaded, for the editor's pickers (spec 2026-12-31-script-editor-polish §2.5)
    if (path === '/assets') {
      if (req.method !== 'GET') return json(405, { error: 'method' }, origin);
      const [art, sound] = await Promise.all([
        names(env.BUCKET, env.ART_PREFIX ?? beside(env, 'art'), ART_TYPES),
        names(env.BUCKET, env.SOUND_PREFIX ?? beside(env, 'sound'), SOUND_TYPES),
      ]);
      return json(200, { art, sound }, origin);
    }

    if (path.startsWith('/scripts/')) {
      const name = path.slice('/scripts/'.length);
      if (!NAME.test(name)) return json(400, { error: 'name' }, origin);
      const key = env.PREFIX + name;
      /** 409 with what the bucket holds now, so the app can show it. */
      const conflict = async () => {
        const cur = await env.BUCKET.get(key);
        return json(409, { error: 'conflict', current: cur ? { etag: cur.etag, md: await cur.text() } : null }, origin);
      };
      if (req.method === 'GET') {
        const o = await env.BUCKET.get(key);
        return o ? json(200, { name, etag: o.etag, md: await o.text() }, origin) : json(404, { error: 'missing' }, origin);
      }
      if (req.method === 'DELETE') {
        const base = url.searchParams.get('base');
        if (!base) return json(400, { error: 'base' }, origin);
        const o = await env.BUCKET.get(key);
        if (!o) return json(404, { error: 'missing' }, origin);
        if (o.etag !== base) return conflict();
        // R2 deletes without conditions, so this version is claimed first with a conditional write: from
        // then on a write based on it is refused (409) instead of being deleted unseen. The claim is the
        // same text and a line break, so if the delete fails the publish can still read the file.
        const claim = await env.BUCKET.put(key, `${await o.text()}\n`, { onlyIf: { etagMatches: base }, httpMetadata: { contentType: TYPE } });
        if (!claim) return conflict();
        try {
          await env.BUCKET.delete(key);
        } catch {
          return json(500, { error: 'delete' }, origin);
        }
        return json(200, { name, deleted: true }, origin);
      }
      if (req.method !== 'PUT') return json(405, { error: 'method' }, origin);
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return json(400, { error: 'body' }, origin);
      }
      const { md, base } = (body ?? {}) as { md?: unknown; base?: unknown };
      if (typeof md !== 'string' || !(base === null || typeof base === 'string')) return json(400, { error: 'body' }, origin);
      if (new TextEncoder().encode(md).length > MAX_BYTES) return json(413, { error: 'too-big' }, origin);
      const onlyIf = base === null ? new Headers({ 'If-None-Match': '*' }) : { etagMatches: base };
      const put = await env.BUCKET.put(key, md, { onlyIf, httpMetadata: { contentType: TYPE } });
      return put ? json(200, { name, etag: put.etag }, origin) : conflict();
    }

    if (path === '/publish') {
      if (req.method === 'POST') {
        const r = await gh(github(env, '/dispatches'), {
          method: 'POST',
          headers: { ...ghHeaders(env), 'Content-Type': 'application/json' },
          body: JSON.stringify({ ref: 'main' }),
        });
        return r.ok ? json(202, { ok: true }, origin) : json(502, { error: 'publish', status: r.status }, origin);
      }
      if (req.method === 'GET') {
        const r = await gh(github(env, '/runs?branch=main&per_page=1'), { headers: ghHeaders(env) });
        if (!r.ok) return json(502, { error: 'status', status: r.status }, origin);
        const run = ((await r.json()) as { workflow_runs?: { status: string; conclusion: string | null; run_number: number; created_at: string }[] }).workflow_runs?.[0];
        return json(200, { run: run ? { status: run.status, conclusion: run.conclusion, number: run.run_number, created: run.created_at } : null }, origin);
      }
      return json(405, { error: 'method' }, origin);
    }
    return json(404, { error: 'path' }, origin);
  };
}

export default {
  fetch: makeHandler((url, init) => fetch(url, init)),
  async scheduled(_event: unknown, env: Env) { await publishBoard(env); },
};
