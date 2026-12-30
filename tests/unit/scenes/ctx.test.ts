// The single save point (src/scenes/ctx.ts commitProgress; spec 2026-12-26-chapter-advance-design
// §4): a commit that finishes the chapter moves the save on (core advanceChapter) and leaves the
// move in the registry under CHAPTER_OPENED_KEY for the lobby's chapter-open card; a second move
// before the lobby takes it keeps the first `from`; a commit that moves nothing leaves the key as it
// was, and a new game has none. ctx.ts imports Phaser for its types only, so a registry stand-in
// runs it here.
import type * as Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import { newProgress, type Progress } from '../../../src/core/progress';
import { DEFAULT_SETTINGS } from '../../../src/core/settings';
import { defaultTuning } from '../../../src/core/tuning';
import { CHAPTER_OPENED_KEY, CTX_KEY, commitProgress, commitSettings, getCtx, type ChapterOpened, type GameCtx } from '../../../src/scenes/ctx';
import { loadTestPack } from '../fixtures/pack';

type Pack = ReturnType<typeof loadTestPack>;

/**
 * The test pack with chapter 2 after chapter 1 (whose hunt ends it, the fixture's nextRequires):
 * chapter 2 has that hunt as its node and ends with flag `ch2_done`; an empty chapter 3 follows.
 */
function threeChapters(): Pack {
  const pk = structuredClone(loadTestPack());
  pk.chapters.ch2 = { id: 'ch2', title: '제2장', nodes: [{ id: 'm1', type: 'run', ref: 'ch1_hunt1', requires: [] }], nextRequires: [{ kind: 'flag', id: 'ch2_done' }] };
  pk.chapters.ch3 = { id: 'ch3', title: '제3장', nodes: [], nextRequires: [] };
  return pk;
}

/** A scene stand-in whose registry holds the context with `pack` and a new game; `saved` gets every progress the context saves. */
function sceneWith(pack: Pack, saved: Progress[] = []): Phaser.Scene {
  const m = new Map<string, unknown>();
  const ctx = { pack, progress: newProgress(pack), save: (p: Progress) => { saved.push(p); return Promise.resolve(true); } } as unknown as GameCtx;
  m.set(CTX_KEY, ctx);
  const registry = { get: (k: string) => m.get(k), set: (k: string, v: unknown) => { m.set(k, v); } };
  return { registry } as unknown as Phaser.Scene;
}

const opened = (scene: Phaser.Scene): ChapterOpened | undefined => scene.registry.get(CHAPTER_OPENED_KEY) as ChapterOpened | undefined;
/** The fixture's chapter 1 seen through to its end: the opening story and the hunt done. */
const pastHunt = (pack: Pack): Progress => ({ ...newProgress(pack), seenScenes: ['ch1_intro'], questsDone: ['q_ch1_hunt1'] });

describe('commitProgress and the chapter move', () => {
  it('moves the save on when the commit finishes the chapter, and leaves the move for the lobby', () => {
    // Arrange
    const pack = threeChapters(), saved: Progress[] = [];
    const scene = sceneWith(pack, saved);

    // Act
    void commitProgress(scene, pastHunt(pack));

    // Assert: the context and the save both hold chapter 2; the registry says from where to where.
    expect(getCtx(scene).progress.chapter).toBe('ch2');
    expect(saved.map((p) => p.chapter)).toEqual(['ch2']);
    expect(opened(scene)).toEqual({ from: 'ch1', to: 'ch2' });
  });

  it('keeps the first move\'s from when a second move comes before the lobby took the first', () => {
    // Arrange: chapter 2 opened by one commit, the card not shown yet.
    const pack = threeChapters();
    const scene = sceneWith(pack);
    void commitProgress(scene, pastHunt(pack));

    // Act: a commit that finishes chapter 2 as well.
    void commitProgress(scene, { ...getCtx(scene).progress, flags: ['ch2_done'] });

    // Assert
    expect(getCtx(scene).progress.chapter).toBe('ch3');
    expect(opened(scene)).toEqual({ from: 'ch1', to: 'ch3' });
  });

  it('leaves the key as it was on a commit that moves no chapter', () => {
    // Arrange: a move waiting for the lobby.
    const pack = threeChapters();
    const scene = sceneWith(pack);
    void commitProgress(scene, pastHunt(pack));
    const before = opened(scene);

    // Act: a commit in chapter 2 that does not finish it.
    void commitProgress(scene, { ...getCtx(scene).progress, currency: 5 });

    // Assert: the same record, untouched.
    expect(getCtx(scene).progress).toMatchObject({ chapter: 'ch2', currency: 5 });
    expect(opened(scene)).toBe(before);
  });

  it('puts nothing in the registry for a commit in a new game', () => {
    // Arrange
    const pack = threeChapters();
    const scene = sceneWith(pack);

    // Act
    void commitProgress(scene, { ...newProgress(pack), seenScenes: ['ch1_intro'] });

    // Assert
    expect(getCtx(scene).progress.chapter).toBe('ch1');
    expect(opened(scene)).toBeUndefined();
  });
});

describe('commitSettings and the sound player (통합 할 일 13)', () => {
  it('hands the new 소리 step to the sound player and keeps the settings in the context', () => {
    // Arrange: a context whose player records each level it is given.
    const levels: string[] = [];
    const m = new Map<string, unknown>();
    const ctx = {
      baseTuning: defaultTuning, settings: DEFAULT_SETTINGS,
      store: { set: () => Promise.resolve(), get: () => Promise.resolve(null) },
      sound: { setLevel: (level: string) => { levels.push(level); } },
    } as unknown as GameCtx;
    m.set(CTX_KEY, ctx);
    const scene = { registry: { get: (k: string) => m.get(k), set: (k: string, v: unknown) => { m.set(k, v); } } } as unknown as Phaser.Scene;

    // Act
    commitSettings(scene, { ...DEFAULT_SETTINGS, sound: 'off' });
    commitSettings(scene, { ...DEFAULT_SETTINGS, sound: 'low' });

    // Assert
    expect(levels).toEqual(['off', 'low']);
    expect(getCtx(scene).settings.sound).toBe('low');
  });
});
