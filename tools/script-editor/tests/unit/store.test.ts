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

  it('putIf writes only over the doc it was given as base (review E-07)', async () => {
    const s = await fresh();
    const base = doc('a', 1, 'A');
    await s.put(base);
    expect(await s.putIf(doc('a', 2, 'B'), base)).toBe('ok');
    expect((await s.get('a'))?.md).toBe('B');
    // a second writer that still thinks the doc is A: kept as a version, the doc stays B
    expect(await s.putIf(doc('a', 3, 'C'), base, 7)).toBe('conflict');
    expect((await s.get('a'))?.md).toBe('B');
    expect(await s.versions('a')).toEqual([{ docId: 'a', at: 7, md: 'C' }]);
    await s.remove('a');
    expect(await s.putIf(doc('a', 4, 'D'), doc('a', 2, 'B'))).toBe('gone');
    expect(await s.get('a')).toBeUndefined();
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

  it('keeps the replaced text as a version (review E-03)', async () => {
    const b = await fresh();
    await b.put(doc('x', 1, '새 A'));
    await restore(b, { app: 'funch-script-editor', v: 1, at: 1, docs: [doc('x', 0, '옛 A')], settings: DEFAULT_SETTINGS });
    expect((await b.get('x'))?.md).toBe('옛 A');
    expect((await b.versions('x'))[0].md).toBe('새 A');
  });

  it('writes nothing when one doc in the restore fails (review E-03)', async () => {
    const b = await fresh();
    await b.put(doc('a', 1, '새 A'));
    await b.put(doc('b', 1, '새 B'));
    const broken = { ...doc('b', 0, '옛 B'), id: undefined } as unknown as StoredDoc; // no key: the put throws
    await expect(b.restoreAll([doc('a', 0, '옛 A'), broken], { ...DEFAULT_SETTINGS, heroName: '바뀜' })).rejects.toBeTruthy();
    expect((await b.get('a'))?.md).toBe('새 A');
    expect((await b.get('b'))?.md).toBe('새 B');
    expect(await b.versions('a')).toEqual([]);
    expect((await b.settings()).heroName).toBe(DEFAULT_SETTINGS.heroName);
  });

  it('refuses another version, twice the same id, missing fields and bad settings before writing (review E-04)', () => {
    const base = { app: 'funch-script-editor', v: 1, at: 1, settings: DEFAULT_SETTINGS };
    const json = (x: object) => JSON.stringify({ ...base, ...x });
    expect(() => readBackup(json({ v: 2, docs: [] }))).toThrow('읽지 못하는 백업 형식');
    expect(() => readBackup('{"app":"funch-script-editor","v":2,"docs":[{"id":"a","md":""},{"id":"a","md":"last"}]}')).toThrow('읽지 못하는 백업 형식');
    expect(() => readBackup(json({ docs: [doc('a', 1, '첫'), doc('a', 2, 'last')] }))).toThrow('같은 대본이 두 번');
    expect(() => readBackup(json({ docs: [{ id: 'a', md: 'x' }] }))).toThrow('1번째 대본에 빠진 값');
    expect(() => readBackup(json({ docs: [], settings: { cast: [{ names: '태호' }] } }))).toThrow('등장인물 표');
    expect(() => readBackup(json({ docs: [], settings: { artKeys: { a: 1 } } }))).toThrow('그림 키 표');
    expect(readBackup(json({ docs: [doc('a', 1)] })).docs).toHaveLength(1);
  });
});
