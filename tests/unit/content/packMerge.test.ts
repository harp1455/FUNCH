// Vitest: merging packs (src/core/packMerge.ts, moved out of content.ts, spec 2026-12-23 §2.1):
// packs without season events merge exactly as before, and events merge id by id.
import { describe, expect, it } from 'vitest';
import * as content from '../../../src/core/content';
import { COLLECTIONS, mergePacks } from '../../../src/core/packMerge';
import type { ContentPack, EventDef } from '../../../src/core/types';
import { loadTestPack } from '../fixtures/pack';

/** A plain event with one story node over the fixture pack's ch1_intro. */
function event(id: string, title: string): EventDef {
  return {
    id, title, opens: '2027-01-01T05:00:00+09:00', closes: '2027-01-15T05:00:00+09:00',
    nodes: [{ id: 'n1', type: 'scene', ref: 'ch1_intro', requires: [] }],
  };
}

/** A pack holding only `events`. */
function eventsPack(events: Record<string, EventDef>): ContentPack {
  return {
    id: 'adult', version: '1.0.0', characters: {}, skills: {}, enemies: {}, augments: {}, runs: {},
    scenes: {}, chapters: {}, upgrades: [], scripts: {}, events,
  };
}

describe('mergePacks (packMerge.ts)', () => {
  it('is the very function content.ts exports, with the same collections', () => {
    expect(content.mergePacks).toBe(mergePacks);
    expect(content.COLLECTIONS).toBe(COLLECTIONS);
    expect(COLLECTIONS).toContain('events');
  });

  it('gives no events key when no input has events, as before', () => {
    // Arrange
    const base = loadTestPack();

    // Act
    const merged = mergePacks([base, loadTestPack()]);

    // Assert
    expect('events' in merged).toBe(false);
    expect(merged).toStrictEqual(base);
  });

  it('gives no scriptTitles key when no input has them, and merges them by script id when any does', () => {
    // Arrange
    const plain = eventsPack({});
    delete plain.events;
    const titled = { ...eventsPack({}), scriptTitles: { a: '발령' } };

    // Act
    const none = mergePacks([plain, plain]);
    const some = mergePacks([{ ...plain, scriptTitles: { a: '옛 제목', b: '늑대의 체온' } }, titled]);

    // Assert
    expect('scriptTitles' in none).toBe(false);
    expect(some.scriptTitles).toEqual({ a: '발령', b: '늑대의 체온' });
  });

  it('gives no scriptTeasers key when no input has them, and merges them by script id when any does (통합 할 일 5)', () => {
    // Arrange
    const plain = eventsPack({});
    delete plain.events;
    const teased = { ...eventsPack({}), scriptTeasers: { a: '…오늘은 나한테 맡겨' } };

    // Act
    const none = mergePacks([plain, plain]);
    const some = mergePacks([{ ...plain, scriptTeasers: { a: '옛 예고', b: '그대로' } }, teased]);

    // Assert
    expect('scriptTeasers' in none).toBe(false);
    expect(some.scriptTeasers).toEqual({ a: '…오늘은 나한테 맡겨', b: '그대로' });
  });

  it('merges events id by id, the later pack winning, when any input has them', () => {
    // Arrange
    const first = eventsPack({ winter: event('winter', '겨울 송년회'), spring: event('spring', '봄 소풍') });
    const second = eventsPack({ winter: event('winter', '겨울 송년회 다시') });

    // Act
    const merged = mergePacks([loadTestPack(), first, second]);

    // Assert
    expect(Object.keys(merged.events!)).toEqual(['winter', 'spring']);
    expect(merged.events!.winter.title).toBe('겨울 송년회 다시');
    expect(merged.characters).toEqual(loadTestPack().characters);
  });

  it('keeps an earlier pack\'s events when the later pack has none', () => {
    // Act
    const merged = mergePacks([eventsPack({ winter: event('winter', '겨울 송년회') }), loadTestPack()]);

    // Assert
    expect(Object.keys(merged.events!)).toEqual(['winter']);
  });

  it('does not mutate its inputs or share their events', () => {
    // Arrange
    const first = eventsPack({ winter: event('winter', '겨울 송년회') });
    const snapshot = structuredClone(first);

    // Act
    const merged = mergePacks([first]);
    merged.events!.winter.title = '바뀜';

    // Assert
    expect(first).toStrictEqual(snapshot);
  });
});
