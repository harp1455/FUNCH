// Shared by the game, editor and Worker. Times are UTC milliseconds, displayed in Seoul.
export const POST_LIMITS = { count: 50, title: 64, body: 4000, bytes: 1_000_000 } as const;

/** An operator's post. The server assigns the id and revision. End is exclusive. */
export type Post = {
  id: string; revision: string; kind: 'notice' | 'event'; title: string; body: string;
  start: number; end: number | null; pinned: boolean; popup: boolean;
};
/** Snapshot for an authenticated editor. */
export type Board = { posts: Post[]; etag: string | null; now: number; pending?: boolean };
/** One edit against a specific board. A missing start means publish now. */
export type Edit = { remove: string } | { post: Omit<Post, 'revision' | 'id' | 'start'> & { id?: string; start: number | null } };

const time = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0 && x < 253402214400000;
const key = (x: unknown): x is string => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(x);
const text = (x: unknown, max: number) => typeof x === 'string' && x.trim() !== '' && x.length <= max;

/** Reject bad records and duplicate ids, including malformed cached or remote feeds. */
export function validPosts(list: unknown): list is Post[] {
  if (!Array.isArray(list) || list.length > POST_LIMITS.count) return false;
  const ids = new Set<string>(), revisions = new Set<string>();
  for (const p of list) {
    if (!p || !key(p.id) || !key(p.revision) || ids.has(p.id) || revisions.has(p.revision)
      || (p.kind !== 'notice' && p.kind !== 'event') || !text(p.title, POST_LIMITS.title) || /[\r\n]/.test(p.title)
      || !text(p.body, POST_LIMITS.body) || !time(p.start) || !(p.end === null || (time(p.end) && p.end > p.start))
      || typeof p.pinned !== 'boolean' || typeof p.popup !== 'boolean') return false;
    ids.add(p.id);
    revisions.add(p.revision);
  }
  return true;
}

/** Visible posts in reading order, pinned first, newest first within each group. */
export function livePosts(posts: Post[], now: number): Post[] {
  return posts.filter(p => p.start <= now && (p.end === null || now < p.end))
    .sort((a,b) => Number(b.pinned) - Number(a.pinned) || b.start - a.start);
}

/** Format a date for a datetime-local control regardless of the device timezone. */
export function koreaInput(ms: number): string {
  return new Date(ms + 9 * 3600000).toISOString().slice(0, 16);
}

/** Exact KST input, rejecting calendar rollovers. */
export function koreaTime(value: string): number | null {
  const ms = Date.parse(value + ':00+09:00');
  return time(ms) && koreaInput(ms) === value ? ms : null;
}

/** Human-readable KST publication time. */
export function koreaDate(ms: number): string {
  return koreaInput(ms).replace('T', ' ').replaceAll('-', '.');
}
