import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { makeBackup, readBackup, restore } from '../../src/store/backup';
import { openStore, type StoredDoc } from '../../src/store/store';
import { DEFAULT_SETTINGS } from '../../src/core/settings';

let n = 0;
const fresh = () => openStore(`test-${++n}`);
const doc = (id: string, updatedAt: number, md = `# ${id}\n`): StoredDoc => ({ id, name: id, md, createdAt: 1, updatedAt });

describe('store', () => {
  it('puts, gets and lists newest first', async () => {
    const s = await fresh();
    await s.put(doc('a', 10));
    await s.put(doc('b', 30));
    await s.put(doc('c', 20));
    expect((await s.list()).map(d => d.id)).toEqual(['b', 'c', 'a']);
    expect((await s.get('c'))?.md).toBe('# c\n');
    expect(await s.get('zz')).toBeUndefined();
    expect('md' in (await s.list())[0]).toBe(false);
    await s.remove('b');
    expect((await s.list()).map(d => d.id)).toEqual(['c', 'a']);
  });

  it('keeps the last 10 versions of a doc', async () => {
    const s = await fresh();
    for (let i = 1; i <= 13; i++) await s.addVersion({ docId: 'a', at: i, md: `v${i}` });
    await s.addVersion({ docId: 'b', at: 1, md: 'other' });
    const v = await s.versions('a');
    expect(v.map(x => x.md)).toEqual(['v13', 'v12', 'v11', 'v10', 'v9', 'v8', 'v7', 'v6', 'v5', 'v4']);
    expect((await s.versions('b')).length).toBe(1);
  });

  it('gives default settings until saved', async () => {
    const s = await fresh();
    expect(await s.settings()).toEqual(DEFAULT_SETTINGS);
    const next = { ...DEFAULT_SETTINGS, heroName: '유일', artKeys: { 낮: 'bg_day' } };
    await s.putSettings(next);
    expect(await s.settings()).toEqual(next);
  });
});

describe('backup', () => {
  it('round-trips docs and settings', async () => {
    const a = await fresh();
    await a.put(doc('x', 5, '본문'));
    await a.putSettings({ ...DEFAULT_SETTINGS, heroName: '테스트' });
    const json = JSON.stringify(await makeBackup(a));
    const b = await fresh();
    await b.put(doc('x', 1, '옛 본문'));
    await b.put(doc('y', 1));
    expect(await restore(b, readBackup(json))).toEqual({ added: 0, replaced: 1 });
    expect((await b.get('x'))?.md).toBe('본문');
    expect((await b.get('y'))?.md).toBe('# y\n');
    expect((await b.settings()).heroName).toBe('테스트');
  });

  it('rejects files that are not a backup', () => {
    expect(() => readBackup('{"hello":1}')).toThrow('백업 파일이 아닙니다');
    expect(() => readBackup('not json')).toThrow('백업 파일이 아닙니다');
  });

  it('counts added docs', async () => {
    const a = await fresh();
    await a.put(doc('new', 2));
    const b = await fresh();
    expect(await restore(b, await makeBackup(a))).toEqual({ added: 1, replaced: 0 });
  });
});
