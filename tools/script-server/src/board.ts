import { livePosts, POST_LIMITS, validPosts, type Post } from '../../../src/core/bulletins.ts';
import type { BucketObject, Env } from './index.ts';

// The public bucket also holds the operator's source. Protect unpublished and expired text
// even if someone reads that object directly. No key or private object path goes into the APK.
const SOURCE = 'funch/operator/board.v1';
const PUBLIC = 'funch/live/notices.json';
const utf8 = new TextEncoder();
const jsonType = { contentType: 'application/json; charset=utf-8', cacheControl: 'no-store' };
const condition = (etag: string | null) => etag === null ? new Headers({ 'If-None-Match': '*' }) : { etagMatches: etag };

async function storageKey(secret: string) {
  if (!secret || secret.length < 20) throw new Error('board key unavailable');
  const material = await crypto.subtle.importKey('raw', utf8.encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: utf8.encode(SOURCE), info: utf8.encode('FUNCH notices') },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function seal(posts: Post[], secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await storageKey(secret), utf8.encode(JSON.stringify(posts))));
  let data = '';
  for (let i = 0; i < bytes.length; i += 8192) data += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return JSON.stringify({ iv: btoa(String.fromCharCode(...iv)), data: btoa(data) });
}

async function read(env: Env): Promise<{ posts: Post[]; etag: string | null }> {
  const obj = await env.BUCKET.get(SOURCE);
  if (!obj) return { posts: [], etag: null };
  const sealed = JSON.parse(await obj.text());
  const decode = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(sealed.iv) },
    await storageKey(env.NOTICE_KEY ?? env.EDITOR_TOKEN), decode(sealed.data));
  const posts = JSON.parse(new TextDecoder().decode(plain));
  if (!validPosts(posts)) throw new Error('unreadable board');
  return { posts, etag: obj.etag };
}

/** Run after a save and each minute. Only the current projection is public. A late cron
 * cannot overwrite a newer projection: read its ETag before reading the source. */
export async function publishBoard(env: Env, now = Date.now): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const old = await env.BUCKET.get(PUBLIC);
    const before = old ? await old.text() : null;
    const { posts, etag } = await read(env);
    // Bootstrap an empty feed once. Never replace an existing feed if the source disappears.
    if (etag === null && old) return;
    const body = JSON.stringify({ version: etag, posts: livePosts(posts, now()) });
    if (body === before) return;
    if (await env.BUCKET.put(PUBLIC, body, { onlyIf: condition(old?.etag ?? null), httpMetadata: jsonType })) return;
  }
  throw new Error('board busy');
}

/** One authenticated operation. Validation and updates happen against a versioned snapshot. */
export async function boardRequest(req: Request, env: Env, reply: (status: number, body: unknown) => Response): Promise<Response> {
  if (!['GET', 'PUT'].includes(req.method)) return reply(405, { error: 'method' });
  const { posts, etag } = await read(env);
  const now = Date.now();
  if (req.method === 'GET') return reply(200, { posts, etag, now });
  const raw = await req.text();
  if (utf8.encode(raw).length > POST_LIMITS.bytes) return reply(413, { error: 'too-big' });
  const bad = () => reply(400, { error: 'post' });
  const conflict = () => reply(409, { error: 'conflict' });
  let edit;
  try { edit = JSON.parse(raw); } catch { return bad(); }
  if (!edit || typeof edit !== 'object' || !('base' in edit) || ('post' in edit) === ('remove' in edit)) return bad();
  if (edit.base !== etag) return conflict();
  if ('remove' in edit) {
    const i = posts.findIndex(p => p.id === edit.remove);
    if (i < 0) return bad();
    posts.splice(i, 1);
  } else {
    const p = edit.post;
    if (!p || typeof p !== 'object') return bad();
    const i = posts.findIndex(old => old.id === p.id);
    if (p.id !== undefined && i < 0) return bad();
    if (i < 0 && posts.length >= POST_LIMITS.count) return reply(413, { error: 'full' });
    if (p.start !== null && p.start <= now && p.start !== posts[i]?.start) return bad();
    if (p.end !== null && p.end <= now) return bad();
    const post: Post = {
      id: p.id ?? crypto.randomUUID(), revision: crypto.randomUUID(), kind: p.kind, title: p.title, body: p.body,
      start: p.start === null ? now : p.start, end: p.end, pinned: p.pinned, popup: p.popup,
    };
    if (i < 0) posts.unshift(post);
    else posts[i] = post;
  }
  if (!validPosts(posts) || utf8.encode(JSON.stringify({ posts })).length > POST_LIMITS.bytes) return bad();
  const put: BucketObject | null = await env.BUCKET.put(SOURCE, await seal(posts, env.NOTICE_KEY ?? env.EDITOR_TOKEN),
    { onlyIf: condition(etag), httpMetadata: jsonType });
  if (!put) return conflict();
  // The source was committed. Do not invite duplicate submissions if only the projection failed.
  const pending = await publishBoard(env).then(() => false, () => true);
  return reply(200, { posts, etag: put.etag, now: Date.now(), pending });
}
