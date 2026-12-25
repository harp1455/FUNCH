// Vitest: the lobby's chapter view — every node of the current chapter with its kind, title and
// state (done / open / locked with the missing conditions), and the next node on the main path.
import { describe, expect, it } from 'vitest';
import { chapterIdOf, chapterNodes, chapterNumber, nextNode, sortieRun } from '../../../src/core/chapter';
import { loadTestPack } from '../fixtures/pack';
import { formatCondition } from '../../../src/core/labels';
import { newProgress, type Progress } from '../../../src/core/progress';
import { effectiveStats } from '../../../src/core/stats';

const pack = loadTestPack();
const nodesFor = (p: Progress) => chapterNodes(pack, p, (c) => effectiveStats(c, p, pack));

describe('chapterNodes', () => {
  it('lists every node of the current chapter in order, with kind and title', () => {
    const nodes = nodesFor(newProgress(pack));
    expect(nodes.map((n) => [n.id, n.type, n.kind, n.title])).toEqual([
      ['n1', 'scene', '이야기', '제1장 1화'],
      ['n2', 'run', '토벌', '제1장 토벌'],
      ['n3', 'interact', '케어', '카이 케어'],
      ['n4', 'minigame', '미니게임', '미니게임'],
      ['n5', 'scene', '결속 장면', '카이 · 1단계'],
      ['n6', 'scene', '결속 장면', '카이 · 2단계'],
    ]);
  });

  it('opens the first scene and locks the rest behind their conditions on a fresh save', () => {
    const nodes = nodesFor(newProgress(pack));
    expect(nodes.map((n) => n.state)).toEqual(['open', 'locked', 'locked', 'open', 'locked', 'locked']);
    const run = nodes.find((n) => n.id === 'n2')!;
    expect(run.conditions.filter((c) => !c.met).map(formatCondition)).toEqual(['이야기: 제1장 1화 열람']);
  });

  it("locks a scene node by the scene's own conditions as well as the node's", () => {
    const adult = nodesFor(newProgress(pack)).find((n) => n.id === 'n5')!;
    expect(adult.conditions.map(formatCondition)).toEqual(['퀘스트: 제1장 토벌 완료', '카이 호감도 10 이상 (현재 0)']);
  });

  it('lists a condition the node and its scene both ask only once (critique 39)', () => {
    // Arrange
    const pk = structuredClone(pack);
    const n5 = pk.chapters.ch1.nodes.find((n) => n.id === 'n5')!;
    n5.requires = [{ kind: 'quest', id: 'q_ch1_hunt1' }];
    const p = newProgress(pk);

    // Act
    const node = chapterNodes(pk, p, (c) => effectiveStats(c, p, pk)).find((n) => n.id === 'n5')!;

    // Assert
    expect(node.conditions.map(formatCondition)).toEqual(['퀘스트: 제1장 토벌 완료', '카이 호감도 10 이상 (현재 0)']);
  });

  it('marks a seen scene and a run whose quest is done as done', () => {
    const p = { ...newProgress(pack), seenScenes: ['ch1_intro'], questsDone: ['q_ch1_hunt1'] };
    const nodes = nodesFor(p);
    expect(nodes.find((n) => n.id === 'n1')!.state).toBe('done');
    expect(nodes.find((n) => n.id === 'n2')!.state).toBe('done');
    expect(nodes.find((n) => n.id === 'n3')!.state).toBe('open');
  });

  // G-03: a save's chapter can belong to a pack missing at this boot; the lobby must stay playable.
  it("lists the pack's first chapter for a chapter the pack does not have", () => {
    const p = { ...newProgress(pack), chapter: 'ch9' };
    expect(nodesFor(p).map((n) => n.id)).toEqual(nodesFor(newProgress(pack)).map((n) => n.id));
  });

  it('is empty when the pack has no chapters at all', () => {
    const bare = { ...pack, chapters: {} };
    const p = { ...newProgress(pack), chapter: 'ch9' };
    expect(chapterNodes(bare, p, (c) => effectiveStats(c, p, pack))).toEqual([]);
  });
});

describe('nextNode', () => {
  it('is the first scene or run that is not done yet', () => {
    expect(nextNode(nodesFor(newProgress(pack)))?.id).toBe('n1');
    expect(nextNode(nodesFor({ ...newProgress(pack), seenScenes: ['ch1_intro'] }))?.id).toBe('n2');
  });

  it('is null when every scene and run is done', () => {
    const p = { ...newProgress(pack), seenScenes: ['ch1_intro', 'kai_adult_1', 'kai_adult_2'], questsDone: ['q_ch1_hunt1'] };
    expect(nextNode(nodesFor(p))).toBeNull();
  });
});

describe('chapterNumber', () => {
  it('is the chapter position in the pack, from 1', () => {
    expect(chapterNumber(pack, 'ch1')).toBe(1);
    expect(chapterNumber(pack, 'ch_missing')).toBe(0);
  });
});

describe('sortieRun', () => {
  it('is the first run node not done, with its place among the runs', () => {
    const r = sortieRun(nodesFor({ ...newProgress(pack), seenScenes: ['ch1_intro'] }));
    expect(r).toMatchObject({ n: 1, of: 1 });
    expect(r?.node.ref).toBe('ch1_hunt1');
    expect(r?.node.state).toBe('open');
  });

  it('is the last run (a replay) once every run is done', () => {
    const r = sortieRun(nodesFor({ ...newProgress(pack), seenScenes: ['ch1_intro'], questsDone: ['q_ch1_hunt1'] }));
    expect(r?.node.ref).toBe('ch1_hunt1');
    expect(r?.node.state).toBe('done');
  });

  it('is null for a chapter with no run', () => {
    const noRun = { ...pack, chapters: { ch1: { ...pack.chapters.ch1, nodes: pack.chapters.ch1.nodes.filter((n) => n.type !== 'run') } } };
    const p = newProgress(pack);
    expect(sortieRun(chapterNodes(noRun, p, (c) => effectiveStats(c, p, pack)))).toBeNull();
  });
});

describe('chapterIdOf (G-03)', () => {
  it("is the save's chapter when the pack has it", () => {
    expect(chapterIdOf(pack, newProgress(pack))).toBe('ch1');
  });

  it("is the pack's first chapter when the pack does not have the save's, and the save keeps its own", () => {
    const p = { ...newProgress(pack), chapter: 'ch9' };
    expect(chapterIdOf(pack, p)).toBe(Object.keys(pack.chapters)[0]);
    expect(p.chapter).toBe('ch9');
  });

  it("is the save's chapter when the pack has no chapters", () => {
    expect(chapterIdOf({ ...pack, chapters: {} }, { ...newProgress(pack), chapter: 'ch9' })).toBe('ch9');
  });

  it("falls back for a save chapter that is a name every object has, such as 'toString'", () => {
    const p = { ...newProgress(pack), chapter: 'toString' };
    expect(chapterIdOf(pack, p)).toBe(Object.keys(pack.chapters)[0]);
    expect(() => nodesFor(p)).not.toThrow();
  });
});
