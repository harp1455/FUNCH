import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeSaver } from '../../src/store/saver';
import type { StoredDoc } from '../../src/store/store';

const doc = (md: string): StoredDoc => ({ id: 'a', name: '대본', md, createdAt: 1, updatedAt: 1 });

describe('makeSaver (review E-01)', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('writes again after a failed write, with no new change', async () => {
    const writes: string[] = [];
    let fail = 1;
    const put = async (d: StoredDoc) => { writes.push(d.md); if (fail-- > 0) throw new Error('disk'); };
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
    const s = makeSaver(async d => { writes.push(d.md); if (fail-- > 0) throw new Error('disk'); }, doc('원본'), () => {}, 1000);
    await s.save('수정본', '대본');
    await vi.advanceTimersByTimeAsync(1000);
    expect(writes).toEqual(['수정본', '수정본']);
    expect(s.written.md).toBe('수정본');
  });

  it('skips a write when the store already holds the text, and stops after stop()', async () => {
    const writes: string[] = [];
    const s = makeSaver(async d => { writes.push(d.md); }, doc('원본'), () => {});
    await s.save('원본', '대본');
    expect(writes).toEqual([]);
    s.stop();
    await s.save('새 글', '대본');
    expect(writes).toEqual([]);
  });

  it('the newest text is written last when writes overlap', async () => {
    const writes: string[] = [];
    const s = makeSaver(async d => { await Promise.resolve(); writes.push(d.md); }, doc('0'), () => {});
    await Promise.all([s.save('1', '대본'), s.save('2', '대본')]);
    expect(writes[writes.length - 1]).toBe('2');
    expect(s.written.md).toBe('2');
  });
});
