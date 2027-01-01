import { describe, expect, it, vi } from 'vitest';
import { koreaInput, koreaTime, livePosts, validPosts, type Post } from '../../../src/core/bulletins';
import { BOARD_SEEN, BulletinFeed } from '../../../src/platform/bulletinFeed';

const start = Date.UTC(2026, 11, 31, 15);
const p: Post = {
  id: 'notice', revision: 'a', kind: 'notice', title: '점검 일정', body: '서버 점검',
  start, end: start + 60000, pinned: false, popup: true,
};
const encode = (posts: unknown[]) => new TextEncoder().encode(JSON.stringify({ posts }));

describe('operator notices', () => {
  it('uses KST even at the end of the year and rejects normalized invalid dates', () => {
    expect(koreaInput(start)).toBe('2027-01-01T00:00');
    expect(koreaTime('2027-01-01T00:00')).toBe(start);
    expect(koreaTime('2027-02-29T00:00')).toBeNull();
    expect(koreaTime('2027-02-28T24:00')).toBeNull();
    expect(koreaTime('')).toBeNull();
  });

  it('includes the start, excludes the end and puts pinned posts above newer ones', () => {
    const pin = { ...p, id: 'pin', revision: 'b', start: start - 1, pinned: true };
    const later = { ...p, id: 'later', revision: 'c', start: start + 1 };
    const posts = [p, pin, later];
    expect(livePosts(posts, start)).toEqual([pin, p]);
    expect(livePosts(posts, start + 1)).toEqual([pin, later, p]);
    expect(livePosts(posts, p.end!)).toEqual([]);
    expect(posts[0]).toBe(p);
  });

  it('validates lengths in UTF-16 and rejects ambiguous posts', () => {
    expect(validPosts([{ ...p, title: '🌐'.repeat(32) }])).toBe(true);
    expect(validPosts([{ ...p, title: '🌐'.repeat(33) }])).toBe(false);
    expect(validPosts([p, { ...p, revision: 'other' }])).toBe(false);
    expect(validPosts([p, { ...p, id: 'other' }])).toBe(false);
    expect(validPosts([{ ...p, end: start }])).toBe(false);
  });

  it('shares overlapping requests, retains the last valid list offline and hides expired posts', async () => {
    let now = start;
    const fetchList = vi.fn().mockResolvedValueOnce(encode([p])).mockResolvedValueOnce(encode([{}])).mockRejectedValue(new Error());
    const feed = new BulletinFeed({ get: async () => null, set: async () => {} }, fetchList, () => now, 5000);
    await Promise.all([feed.refresh(), feed.refresh()]);
    expect(fetchList).toHaveBeenCalledOnce();
    expect(feed.status).toBe('ready');
    await feed.refresh();
    expect(feed.status).toBe('offline');
    expect(feed.visible()).toEqual([p]);
    now = p.end!;
    await feed.refresh();
    expect(feed.visible()).toEqual([]);
  });

  it('keeps read receipts separate, tolerates broken storage and shows revisions again', async () => {
    const set = vi.fn().mockRejectedValue(new Error());
    const feed = new BulletinFeed({ get: async () => '{', set }, async () => encode([p]), () => start, 5000);
    await feed.refresh();
    expect(feed.unread(p)).toBe(true);
    feed.mark(p);
    feed.mark(p);
    await Promise.resolve();
    expect(set).toHaveBeenCalledExactlyOnceWith(BOARD_SEEN, '["a"]');
    expect(feed.unread(p)).toBe(false);
    expect(feed.unread({ ...p, revision: 'new' })).toBe(true);
  });
});
