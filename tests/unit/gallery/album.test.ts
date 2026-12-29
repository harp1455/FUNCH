// Vitest: 기억 앨범's list (src/core/album.ts; spec docs/superpowers/specs/2026-12-28-cg-viewing-design.md §3):
// the CGs of the scenes the save has seen, in the order seen, each once, and the album's pages.
import { describe, expect, it } from 'vitest';
import { albumEntries, albumPage, albumStage } from '../../../src/core/album';
import { sceneTitle } from '../../../src/core/labels';
import type { ContentPack, ScriptLine } from '../../../src/core/types';
import { loadTestPack } from '../fixtures/pack';

/** The fixture pack with test scenes `a`, `b`, `c` (story scenes) whose scripts are `lines`. */
function packWith(lines: Record<string, ScriptLine[]>, extra: Partial<ContentPack['scenes']> = {}): ContentPack {
  const pack = loadTestPack();
  for (const [id, script] of Object.entries(lines)) {
    pack.scenes[id] = { id, kind: 'story', requires: [], script: id, onComplete: {} };
    pack.scripts[id] = script;
  }
  Object.assign(pack.scenes, extra);
  return pack;
}

const all = (): boolean => true;

describe('albumEntries', () => {
  it('lists the CGs of the seen scenes in the order they were seen, each scene in script order', () => {
    // Arrange
    const pack = packWith({
      a: [{ text: '0' }, { text: '1', cg: 'cg_a1' }, { text: '2', cg: 'cg_a2' }],
      b: [{ text: '0', cg: 'cg_b1' }],
    });

    // Act
    const out = albumEntries(pack, ['b', 'a'], all);

    // Assert
    expect(out).toEqual([
      { key: 'cg_b1', sceneId: 'b', title: sceneTitle(pack, 'b'), nth: 1, of: 1 },
      { key: 'cg_a1', sceneId: 'a', title: sceneTitle(pack, 'a'), nth: 1, of: 2 },
      { key: 'cg_a2', sceneId: 'a', title: sceneTitle(pack, 'a'), nth: 2, of: 2 },
    ]);
  });

  it('keeps a picture once: the first scene that shows it, and a CG that stays over several lines', () => {
    // Arrange
    const pack = packWith({
      a: [{ text: '0', cg: 'cg_x' }, { text: '1', cg: 'cg_x' }, { text: '2', cg: '' }, { text: '3', cg: 'cg_x' }],
      b: [{ text: '0', cg: 'cg_x' }, { text: '1', cg: 'cg_y' }],
    });

    // Act
    const out = albumEntries(pack, ['a', 'b'], all);

    // Assert
    expect(out.map(e => [e.key, e.sceneId, e.nth, e.of])).toEqual([['cg_x', 'a', 1, 1], ['cg_y', 'b', 1, 1]]);
  });

  it('leaves out unseen scenes, closed CGs, pictures not installed, unknown scenes, scenes with no script and stand-ins', () => {
    // Arrange
    const pack = packWith({
      a: [{ text: '0', cg: 'cg_here' }, { text: '1', cg: 'cg_missing' }, { text: '2', cg: '  ' }],
      unseen: [{ text: '0', cg: 'cg_unseen' }],
      stand: [{ text: '0', cg: 'cg_stand' }],
    });
    pack.scenes.stand.standIn = 'missing';
    pack.scenes.noscript = { id: 'noscript', kind: 'story', requires: [], script: 'nope', onComplete: {} };

    // Act
    const out = albumEntries(pack, ['a', 'gone', 'noscript', 'stand'], key => key !== 'cg_missing');

    // Assert
    expect(out.map(e => e.key)).toEqual(['cg_here']);
  });

  it('is empty for a save that has seen nothing', () => {
    expect(albumEntries(loadTestPack(), [], all)).toEqual([]);
  });
});

describe('albumPage', () => {
  it('cuts the album into pages and holds the page asked for inside it', () => {
    // Arrange
    const list = Array.from({ length: 19 }, (_, i) => i);

    // Act + Assert
    expect(albumPage(list, 0, 8)).toEqual({ page: 0, pages: 3, items: [0, 1, 2, 3, 4, 5, 6, 7] });
    expect(albumPage(list, 2, 8)).toEqual({ page: 2, pages: 3, items: [16, 17, 18] });
    expect(albumPage(list, 9, 8).page).toBe(2);
    expect(albumPage(list, -1, 8).page).toBe(0);
  });

  it('gives an empty album its one empty page', () => {
    expect(albumPage([], 0, 8)).toEqual({ page: 0, pages: 1, items: [] });
  });
});

describe('albumStage', () => {
  const entries = [{ key: 'cg_a' }, { key: 'cg_b' }];

  it('stands the rooms on the picked CG while it is in the album', () => {
    expect(albumStage('cg_b', false, entries)).toBe('cg_b');
  });

  it('keeps the rooms own backdrop with no pick, a pick not in the album, or 가리기 on', () => {
    expect(albumStage(undefined, false, entries)).toBeNull();
    expect(albumStage('', false, entries)).toBeNull();
    expect(albumStage('cg_gone', false, entries)).toBeNull(); // its scene wiped from the save, or its picture not on the device
    expect(albumStage('cg_a', true, entries)).toBeNull();
    expect(albumStage('cg_a', false, [])).toBeNull();
  });
});
