import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { restore } from '../../src/store/backup';
import { dropSaver, makeSaver, saverFor, type Saver } from '../../src/store/saver';
import { openStore, type Store, type StoredDoc } from '../../src/store/store';
import { DEFAULT_SETTINGS } from '../../src/core/settings';

const doc = (md: string): StoredDoc => ({ id: 'a', name: '대본', md, createdAt: 1, updatedAt: 1 });

describe('makeSaver (review E-01)', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('writes again after a failed write, with no new change', async () => {
    const writes: string[] = [];
    let fail = 1;
    const put = async (d: StoredDoc) => { writes.push(d.md); if (fail-- > 0) throw new Error('disk'); return 'ok' as const; };
    const states: string[] = [];
    const s = makeSaver(put, doc('원본'), st => states.push(st), 1000, () => 5);
    await s.save('수정본', '대본');
    expect(s.written.md).toBe('원본');
    await s.save('수정본', '대본');
    expect(writes).toEqual(['수정본', '수정본']);
    expect(s.written).toMatchObject({ md: '수정본', updatedAt: 5 });
    expect(states).toEqual(['failed', 'saved']);
  });

  it('retries by itself after a failure', async () => {
    const writes: string[] = [];
    let fail = 1;
    const s = makeSaver(async d => { writes.push(d.md); if (fail-- > 0) throw new Error('disk'); return 'ok'; }, doc('원본'), () => {}, 1000);
    await s.save('수정본', '대본');
    await vi.advanceTimersByTimeAsync(1000);
    expect(writes).toEqual(['수정본', '수정본']);
    expect(s.written.md).toBe('수정본');
  });

  it('skips a write when the store already holds the text, and stops after stop()', async () => {
    const writes: string[] = [];
    const s = makeSaver(async d => { writes.push(d.md); return 'ok'; }, doc('원본'), () => {});
    await s.save('원본', '대본');
    expect(writes).toEqual([]);
    s.stop();
    await s.save('새 글', '대본');
    expect(writes).toEqual([]);
  });

  it('the newest text is written last when writes overlap', async () => {
    const writes: string[] = [];
    const s = makeSaver(async d => { await Promise.resolve(); writes.push(d.md); return 'ok'; }, doc('0'), () => {});
    await Promise.all([s.save('1', '대본'), s.save('2', '대본')]);
    expect(writes[writes.length - 1]).toBe('2');
    expect(s.written.md).toBe('2');
  });
});

describe('a late write never lands on a newer one (review E-07)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
  afterEach(() => { vi.useRealTimers(); });

  let n = 0;
  /** A store whose doc writes fail while `down` is true, and the doc 원본 in it. */
  async function setup() {
    const s = await openStore(`saver-${++n}`);
    const first: StoredDoc = { id: `d${n}`, name: '대본', md: 'A', createdAt: 1, updatedAt: 1 };
    await s.put(first);
    const io = { down: false };
    const flaky: Store = { ...s, putIf: (d, base) => (io.down ? Promise.reject(new Error('disk')) : s.putIf(d, base)) };
    let clock = 1;
    /** What the editor does when it opens the doc. */
    const open = async (): Promise<Saver> => saverFor((await s.get(first.id))!, f => makeSaver((d, b) => flaky.putIf(d, b), f, () => {}, 1000, () => ++clock));
    return { s, io, open, id: first.id };
  }

  it('an editor opened while a write still fails takes that write over, so the newer text stays', async () => {
    const { s, io, open, id } = await setup();
    io.down = true;
    const one = await open();
    await one.save('B', '대본'); // fails; the editor closes with B waiting
    io.down = false;
    const two = await open();
    expect(two).toBe(one);
    expect(two.pending?.md).toBe('B'); // the reopened editor shows B, not the stored A
    await two.save('C', '대본');
    await vi.advanceTimersByTimeAsync(5000);
    expect((await s.get(id))?.md).toBe('C');
  });

  it('a waiting write after a restore keeps its text as a version and leaves the restored doc', async () => {
    const { s, io, open, id } = await setup();
    io.down = true;
    const one = await open();
    await one.save('B', '대본');
    io.down = false;
    await restore(s, { app: 'funch-script-editor', v: 1, at: 99, docs: [{ id, name: '대본', md: 'C', createdAt: 1, updatedAt: 99 }], settings: DEFAULT_SETTINGS });
    const states: string[] = [];
    one.onState = st => states.push(st);
    await vi.advanceTimersByTimeAsync(5000);
    expect((await s.get(id))?.md).toBe('C');
    expect((await s.versions(id)).map(v => v.md)).toContain('B');
    expect(states).toEqual(['conflict']);
    expect(one.stopped).toBe(true);
  });

  it('a waiting write does not bring back a deleted doc', async () => {
    const { s, io, open, id } = await setup();
    io.down = true;
    const one = await open();
    await one.save('B', '대본');
    io.down = false;
    await s.remove(id); // deleted from somewhere that did not stop the saver
    await vi.advanceTimersByTimeAsync(5000);
    expect(await s.get(id)).toBeUndefined();
    expect(one.stopped).toBe(true);
  });

  it('opening a doc whose saver has nothing waiting starts from the store', async () => {
    const { s, open, id } = await setup();
    const one = await open();
    await one.save('B', '대본');
    await s.put({ ...(await s.get(id))!, md: 'X', updatedAt: 50 });
    const two = await open();
    expect(two).not.toBe(one);
    expect(two.written.md).toBe('X');
    dropSaver(id);
    expect(two.stopped).toBe(true);
  });
});
