import { withTimeout } from '../core/boot';
import { livePosts, POST_LIMITS, validPosts, type Post } from '../core/bulletins';
import type { KeyValueStore } from '../core/save';

/** Per-device read receipts. No notice data enters the player's save. */
export const BOARD_SEEN = 'funch.notices.seen';

/** A single inbox across lobby visits. Failed requests keep the last good in-memory list. */
export class BulletinFeed {
  private posts: Post[] = [];
  private seen = new Set<string>();
  private writing = Promise.resolve();
  private loading?: Promise<void>;
  private initialized?: Promise<void>;
  status: 'idle' | 'ready' | 'offline' = 'idle';

  constructor(private store: KeyValueStore, private fetchList: (() => Promise<Uint8Array>) | null,
    private now: () => number, private timeout: number) {}

  visible(): Post[] { return livePosts(this.posts, this.now()); }
  unread(post: Post): boolean { return !this.seen.has(post.revision); }

  /** Only a detail view counts as reading a revision. */
  mark(post: Post): void {
    if (!this.unread(post)) return;
    this.seen.add(post.revision);
    const data = JSON.stringify([...this.seen].slice(-POST_LIMITS.count * 2));
    this.writing = this.writing.then(() => this.store.set(BOARD_SEEN, data)).catch(() => {});
  }

  /** Concurrent lobby, resume and manual refresh requests share this read. */
  refresh(): Promise<void> {
    return this.loading ??= this.load().finally(() => { this.loading = undefined; });
  }

  private async load(): Promise<void> {
    if (!this.fetchList) { this.status = 'ready'; return; }
    try {
      this.initialized ??= withTimeout(this.store.get(BOARD_SEEN), this.timeout, null).then(text => {
        const ids: unknown = JSON.parse(text ?? '[]');
        if (Array.isArray(ids)) this.seen = new Set(ids.filter(v => typeof v === 'string'));
      }).catch(() => {});
      const [bytes] = await Promise.all([withTimeout(this.fetchList(), this.timeout, null), this.initialized]);
      if (!bytes || bytes.length > POST_LIMITS.bytes) throw new Error('size');
      const { posts } = JSON.parse(new TextDecoder().decode(bytes));
      if (!validPosts(posts)) throw new Error('posts');
      this.posts = posts;
      this.status = 'ready';
    } catch {
      this.status = 'offline';
    }
  }
}
