// Vitest: the lobby's chapter view — every node of the current chapter with its kind, title and
// state (done / open / locked with the missing conditions), minigame nodes left out, the main
// path apart from the 결속 장면 by scene kind (NodeView main and bond, chapterCounts; any other kind
// is neither), a run's intro story (introOf), and the next step (nextStep, nextNode; spec
// 2026-12-26-chapter-advance-design §1); the move to the next chapter, the story list's tabs and the
// earlier chapters' runs a replay is found among (advanceChapter, chapterTabs, earlierRuns; §4).
import { describe, expect, it } from 'vitest';
import {
  advanceChapter, chapterCounts, chapterIdOf, chapterNodes, chapterNumber, chapterTabs, earlierRuns, nextNode, nextStep, sortieRun, type NodeView,
} from '../../../src/core/chapter';
import { loadBasePack } from '../../../src/core/content';
import { loadTestPack } from '../fixtures/pack';
import { formatCondition, runRowText, runTitle } from '../../../src/core/labels';
import { newProgress, type Progress } from '../../../src/core/progress';
import { effectiveStats } from '../../../src/core/stats';

const pack = loadTestPack();
const nodesFor = (p: Progress) => chapterNodes(pack, p, (c) => effectiveStats(c, p, pack));
type Pack = typeof pack;
const nodesOf = (pk: Pack, p: Progress, chapterId?: string) => chapterNodes(pk, p, (c) => effectiveStats(c, p, pk), chapterId);
/** The fixture's chapter 1 seen through to its end: the opening story and the hunt done. */
const pastHunt = (): Progress => ({ ...newProgress(pack), seenScenes: ['ch1_intro'], questsDone: ['q_ch1_hunt1'] });

/**
 * The fixture with an intro story for its hunt, as chapter 1 of the base pack has (「첫 출동」 before
 * 머슬팩토리): scene `ch1_amp` (node n10, after 발령) that RunDef `intro` plays before ch1_hunt1.
 */
function withIntro(): Pack {
  const pk = structuredClone(pack);
  pk.scenes.ch1_amp = { id: 'ch1_amp', kind: 'story', requires: [], script: 'ch1_intro', onComplete: {} };
  pk.runs.ch1_hunt1.intro = { scene: 'ch1_amp' };
  pk.chapters.ch1.nodes.splice(1, 0, { id: 'n10', type: 'scene', ref: 'ch1_amp', requires: [{ kind: 'sceneSeen', id: 'ch1_intro' }] });
  return pk;
}

/**
 * The fixture with an open scene of a kind this build does not know (통합 8 adds `episode`), as the
 * chapter's first node `n0`, asking nothing. Cast through unknown: SceneDef's kind does not list it.
 */
function withOtherKind(): Pack {
  const pk = structuredClone(pack);
  pk.scenes.ch1_other = { id: 'ch1_other', kind: 'episode' as unknown as 'story', requires: [], script: 'ch1_intro', onComplete: {} };
  pk.chapters.ch1.nodes.unshift({ id: 'n0', type: 'scene', ref: 'ch1_other', requires: [] });
  return pk;
}

describe('chapterNodes', () => {
  it('lists every node of the current chapter in order, with kind and title, less the minigame', () => {
    const nodes = nodesFor(newProgress(pack));
    expect(nodes.map((n) => [n.id, n.type, n.kind, n.title])).toEqual([
      ['n1', 'scene', '이야기', '제1장 1화'],
      ['n2', 'run', '토벌', '제1장 토벌'],
      ['n3', 'interact', '케어', '카이 케어'],
      ['n5', 'scene', '결속 장면', '카이 · 1단계'],
      ['n6', 'scene', '결속 장면', '카이 · 2단계'],
    ]);
  });

  it('leaves out minigame nodes, which the pack may still carry (critique 39)', () => {
    // The frozen fixture keeps its minigame node n4, as old packs do.
    expect(pack.chapters.ch1.nodes.find((n) => n.id === 'n4')).toMatchObject({ type: 'minigame' });
    expect(nodesFor(newProgress(pack)).some((n) => n.type === 'minigame' || n.id === 'n4')).toBe(false);
  });

  it('marks the stories and runs as the main path, the 결속 장면 apart, and care as neither', () => {
    expect(nodesFor(newProgress(pack)).map((n) => [n.id, n.main, n.bond])).toEqual([
      ['n1', true, false], ['n2', true, false], ['n3', false, false], ['n5', false, true], ['n6', false, true],
    ]);
  });

  it('marks a scene of any other kind as neither main path nor 결속 장면 (통합 8 adds one)', () => {
    // Arrange: an open scene of a kind this build does not know, as the first node.
    const pk = withOtherKind();

    // Act
    const node = nodesOf(pk, newProgress(pack)).find((n) => n.id === 'n0')!;

    // Assert
    expect(node).toMatchObject({ type: 'scene', state: 'open', main: false, bond: false });
    expect('introOf' in node).toBe(false);
  });

  it('names the run a story scene is the intro of, and only that scene', () => {
    const nodes = nodesOf(withIntro(), newProgress(pack));
    expect(nodes.find((n) => n.id === 'n10')).toMatchObject({ type: 'scene', main: true, introOf: 'ch1_hunt1' });
    expect(nodes.filter((n) => n.introOf !== undefined).map((n) => n.id)).toEqual(['n10']);
    expect('introOf' in nodes.find((n) => n.id === 'n1')!).toBe(false);
  });

  it('lists the chapter it is asked for, and nothing for one the pack does not have', () => {
    const pk = structuredClone(pack);
    pk.chapters.ch2 = { id: 'ch2', title: '제2장', nodes: [], nextRequires: [] };
    const p = { ...newProgress(pack), chapter: 'ch2' };
    expect(nodesOf(pk, p)).toEqual([]);
    expect(nodesOf(pk, p, 'ch1').map((n) => n.id)).toEqual(['n1', 'n2', 'n3', 'n5', 'n6']);
    expect(nodesOf(pk, p, 'ch9')).toEqual([]);
    expect(nodesOf(pk, p, 'toString')).toEqual([]);
  });

  it('opens the first scene and locks the rest behind their conditions on a fresh save', () => {
    const nodes = nodesFor(newProgress(pack));
    expect(nodes.map((n) => n.state)).toEqual(['open', 'locked', 'locked', 'locked', 'locked']);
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

describe('nextStep', () => {
  it('is the first open story, then the first open run, in list order', () => {
    expect(nextStep(nodesFor(newProgress(pack)))).toMatchObject({ kind: 'scene', node: { id: 'n1', ref: 'ch1_intro' } });
    expect(nextStep(nodesFor({ ...newProgress(pack), seenScenes: ['ch1_intro'] }))).toMatchObject({
      kind: 'run', replay: false, node: { id: 'n2', ref: 'ch1_hunt1', state: 'open' },
    });
  });

  it('points at an open story while the run before it in the list still waits', () => {
    // Arrange: the hunt also waits on a quest nobody has; a second story after it asks nothing.
    const pk = structuredClone(pack);
    pk.chapters.ch1.nodes[1].requires.push({ kind: 'quest', id: 'q_later' });
    pk.scenes.ch1_more = { id: 'ch1_more', kind: 'story', requires: [], script: 'ch1_intro', onComplete: {} };
    pk.chapters.ch1.nodes.push({ id: 'n7', type: 'scene', ref: 'ch1_more', requires: [] });
    const p = { ...newProgress(pack), seenScenes: ['ch1_intro'] };

    // Act / Assert
    expect(nextStep(nodesOf(pk, p))).toMatchObject({ kind: 'scene', node: { id: 'n7' } });
  });

  it('points at the run, not its intro story, while the intro is unseen: the party screen plays it first', () => {
    const pk = withIntro();
    const p = { ...newProgress(pack), seenScenes: ['ch1_intro'] };
    expect(nodesOf(pk, p).find((n) => n.id === 'n10')!.state).toBe('open');
    expect(nextStep(nodesOf(pk, p))).toMatchObject({ kind: 'run', replay: false, node: { id: 'n2', ref: 'ch1_hunt1' } });
    // seen too: the same run
    expect(nextStep(nodesOf(pk, { ...p, seenScenes: ['ch1_intro', 'ch1_amp'] }))).toMatchObject({ kind: 'run', replay: false, node: { id: 'n2' } });
  });

  it('points at an intro story still unseen whose run is won already (an older save)', () => {
    // Arrange: the hunt was won before its intro existed; the intro is open and unseen.
    const pk = withIntro();
    const nodes = nodesOf(pk, pastHunt());
    expect(nodes.find((n) => n.id === 'n10')!.state).toBe('open');

    // Act / Assert: the story, not a replay of the hunt; once seen, the hunt again.
    expect(nextStep(nodes)).toMatchObject({ kind: 'scene', node: { id: 'n10', ref: 'ch1_amp' } });
    expect(nextStep(nodesOf(pk, { ...pastHunt(), seenScenes: ['ch1_intro', 'ch1_amp'] }))).toMatchObject({ kind: 'run', replay: true, node: { id: 'n2' } });
  });

  it('passes over an intro story whose run is still locked', () => {
    const pk = withIntro();
    // the hunt also waits on a quest nobody has, and nothing else is open
    pk.chapters.ch1.nodes.find((n) => n.id === 'n2')!.requires.push({ kind: 'quest', id: 'q_later' });
    const step = nextStep(nodesOf(pk, { ...newProgress(pack), seenScenes: ['ch1_intro'] }));
    expect(step).toMatchObject({ kind: 'wait', node: { id: 'n2', state: 'locked' } });
  });

  it('never points at a 결속 장면 or care: with the main path done it is the last run won, again', () => {
    // Arrange: 카이 1단계 open (the hunt won, 호감도 10), 케어 open.
    const p = { ...pastHunt(), affection: { ...newProgress(pack).affection, kai: 10 } };
    const nodes = nodesFor(p);
    expect(nodes.filter((n) => n.state === 'open').map((n) => n.id)).toEqual(['n3', 'n5']);

    // Act / Assert
    expect(nextStep(nodes)).toMatchObject({ kind: 'run', replay: true, node: { id: 'n2', state: 'done' } });
  });

  it('replays the last run won of the chapter when it has several', () => {
    // Arrange: a second hunt after the first, both won.
    const pk = structuredClone(pack);
    pk.runs.ch1_hunt2 = { ...structuredClone(pk.runs.ch1_hunt1), id: 'ch1_hunt2', completesQuest: 'q_ch1_hunt2' };
    pk.chapters.ch1.nodes.push({ id: 'n8', type: 'run', ref: 'ch1_hunt2', requires: [] });
    const p = { ...pastHunt(), questsDone: ['q_ch1_hunt1', 'q_ch1_hunt2'] };

    // Act / Assert
    expect(nextStep(nodesOf(pk, p))).toMatchObject({ kind: 'run', replay: true, node: { id: 'n8', ref: 'ch1_hunt2' } });
  });

  it("replays the last run won of the earlier chapters when this chapter has none", () => {
    // Arrange: chapter 2 with no node yet (준비 중); chapter 1 won.
    const pk = structuredClone(pack);
    pk.chapters.ch2 = { id: 'ch2', title: '제2장', nodes: [], nextRequires: [] };
    const p = { ...pastHunt(), chapter: 'ch2' };
    const earlier = nodesOf(pk, p, 'ch1').filter((n) => n.type === 'run');

    // Act / Assert
    expect(nextStep(nodesOf(pk, p), { earlier })).toMatchObject({ kind: 'run', replay: true, node: { id: 'n2', ref: 'ch1_hunt1' } });
    expect(nextStep(nodesOf(pk, p))).toEqual({ kind: 'wait', node: null });
    // an earlier run not won yet is no replay
    expect(nextStep([], { earlier: nodesOf(pk, { ...p, questsDone: [] }, 'ch1') })).toEqual({ kind: 'wait', node: null });
  });

  it('prefers this chapter\'s run won over an earlier chapter\'s', () => {
    const nodes = nodesFor(pastHunt());
    const earlier: NodeView[] = [{ ...nodes.find((n) => n.id === 'n2')!, id: 'old', ref: 'old_hunt' }];
    expect(nextStep(nodes, { earlier })).toMatchObject({ kind: 'run', replay: true, node: { id: 'n2' } });
  });

  it('waits on the first main-path node still locked when nothing can be played or replayed', () => {
    // Arrange: 발령 itself waits on a quest nobody has.
    const pk = structuredClone(pack);
    pk.chapters.ch1.nodes[0].requires = [{ kind: 'quest', id: 'q_later' }];

    // Act
    const step = nextStep(nodesOf(pk, newProgress(pack)));

    // Assert
    expect(step).toMatchObject({ kind: 'wait', node: { id: 'n1', state: 'locked' } });
    expect(step.kind === 'wait' && step.node!.conditions.filter((c) => !c.met).map(formatCondition)).toEqual(['퀘스트: q_later 완료']);
  });

  it('never points at a scene of another kind, even open and first in the list', () => {
    expect(nextStep(nodesOf(withOtherKind(), newProgress(pack)))).toMatchObject({ kind: 'scene', node: { id: 'n1', ref: 'ch1_intro' } });
    // with the main path done, the hunt again rather than that scene
    expect(nextStep(nodesOf(withOtherKind(), pastHunt()))).toMatchObject({ kind: 'run', replay: true, node: { id: 'n2' } });
  });

  it('waits with no node for a chapter with no node', () => {
    expect(nextStep([])).toEqual({ kind: 'wait', node: null });
  });

  it('calls to the care room first when a companion leads there', () => {
    expect(nextStep(nodesFor(newProgress(pack)), { lead: 'kai' })).toEqual({ kind: 'care', char: 'kai', why: 'lead' });
    expect(nextStep(nodesFor(newProgress(pack)), { lead: null })).toMatchObject({ kind: 'scene', node: { id: 'n1' } });
  });

  // 통합 8 (정하실 것 8): a run whose fixed companion is overheated does not start, so its step calls him to 과열 진정.
  describe('calm: a fixed companion overheated for the run the step would start', () => {
    const asked: string[] = [];
    const hotOn = (runId: string, char: string) => (id: string): string | null => {
      asked.push(id);
      return id === runId ? char : null;
    };

    it('stands in for the next run with a care call on him', () => {
      // Arrange: 발령 seen, so the next step is the hunt (node n2, run ch1_hunt1).
      const nodes = nodesFor({ ...newProgress(pack), seenScenes: ['ch1_intro'] });

      // Act / Assert
      expect(nextStep(nodes, { calm: hotOn('ch1_hunt1', 'kai') })).toEqual({ kind: 'care', char: 'kai', why: 'calm' });
      expect(nextStep(nodes, { calm: () => null })).toMatchObject({ kind: 'run', replay: false, node: { id: 'n2' } });
    });

    it('stands in for a replay too, this chapter\'s or an earlier one\'s', () => {
      const nodes = nodesFor(pastHunt());
      expect(nextStep(nodes, { calm: hotOn('ch1_hunt1', 'kai') })).toEqual({ kind: 'care', char: 'kai', why: 'calm' });
      const earlier: NodeView[] = [{ ...nodes.find((n) => n.id === 'n2')!, id: 'old', ref: 'old_hunt' }];
      const none = nodes.map((n) => (n.type === 'run' ? { ...n, state: 'locked' as const } : n));
      expect(nextStep(none, { earlier, calm: hotOn('old_hunt', 'kai') })).toEqual({ kind: 'care', char: 'kai', why: 'calm' });
    });

    it('asks only about the run the step would start: a hot fixed companion of another run changes nothing', () => {
      // a new run is next while an earlier chapter's won run is hot
      const nodes = nodesFor({ ...newProgress(pack), seenScenes: ['ch1_intro'] });
      const earlier: NodeView[] = [{ ...nodes.find((n) => n.id === 'n2')!, id: 'old', ref: 'old_hunt', state: 'done' }];
      asked.length = 0;
      expect(nextStep(nodes, { earlier, calm: hotOn('old_hunt', 'kai') })).toMatchObject({ kind: 'run', replay: false, node: { id: 'n2' } });
      expect(asked).toEqual(['ch1_hunt1']);
      // a replay of this chapter's run, with an earlier one won and hot
      asked.length = 0;
      expect(nextStep(nodesFor(pastHunt()), { earlier, calm: hotOn('old_hunt', 'kai') })).toMatchObject({ kind: 'run', replay: true, node: { id: 'n2' } });
      expect(asked).toEqual(['ch1_hunt1']);
    });

    it('never asks for a story or a wait', () => {
      // Arrange
      asked.length = 0;
      const pk = structuredClone(pack);
      pk.chapters.ch1.nodes[0].requires = [{ kind: 'quest', id: 'q_later' }];

      // Act: a story step (발령 open), then a wait (발령 locked, nothing won).
      const story = nextStep(nodesFor(newProgress(pack)), { calm: hotOn('ch1_hunt1', 'kai') });
      const wait = nextStep(nodesOf(pk, newProgress(pack)), { calm: hotOn('ch1_hunt1', 'kai') });

      // Assert
      expect(story).toMatchObject({ kind: 'scene', node: { id: 'n1' } });
      expect(wait).toMatchObject({ kind: 'wait' });
      expect(asked).toEqual([]);
    });

    it('waits behind a companion who leads to the care room', () => {
      const nodes = nodesFor({ ...newProgress(pack), seenScenes: ['ch1_intro'] });
      expect(nextStep(nodes, { lead: 'mira', calm: hotOn('ch1_hunt1', 'kai') })).toEqual({ kind: 'care', char: 'mira', why: 'lead' });
    });

    it('leaves the goal card on the main path (nextNode reads no options)', () => {
      expect(nextNode(nodesFor({ ...newProgress(pack), seenScenes: ['ch1_intro'] }))).toMatchObject({ id: 'n2' });
    });
  });
});

describe("nextStep on the base pack's chapter 1", () => {
  const base = loadBasePack();
  const step = (seenScenes: string[], questsDone: string[] = []) => {
    const p = { ...newProgress(base), seenScenes, questsDone };
    const s = nextStep(chapterNodes(base, p, (c) => effectiveStats(c, p, base)));
    return s.kind === 'scene' ? ['scene', s.node.ref] : s.kind === 'run' ? ['run', s.node.ref, s.replay] : [s.kind];
  };

  it('goes 발령, the first hunt (whose intro 「첫 출동」 the party screen plays), 「첫 과열」, then 무진\'s story, hunt and join', () => {
    expect(step([])).toEqual(['scene', 'ch1_intro']);
    expect(step(['ch1_intro'])).toEqual(['run', 'ch1_hunt1', false]);
    expect(step(['ch1_intro', 'ch1_amp'])).toEqual(['run', 'ch1_hunt1', false]);
    expect(step(['ch1_intro', 'ch1_amp'], ['q_ch1_hunt1'])).toEqual(['scene', 'ch1_firstheat']);
    expect(step(['ch1_intro', 'ch1_amp', 'ch1_firstheat'], ['q_ch1_hunt1'])).toEqual(['scene', 'ch1_mujin']);
    expect(step(['ch1_intro', 'ch1_amp', 'ch1_firstheat', 'ch1_mujin'], ['q_ch1_hunt1'])).toEqual(['run', 'ch1_mujin', false]);
    expect(step(['ch1_intro', 'ch1_amp', 'ch1_firstheat', 'ch1_mujin'], ['q_ch1_hunt1', 'q_ch1_mujin'])).toEqual(['scene', 'ch1_mujin_join']);
  });

  it('goes on after 무진 joins: 「불가마」, 찜질방, 「김 서린 휴게실」, 「구장의 주인」, 야구장, 「결산」, then 야구장 again', () => {
    // Arrange: chapter 1 up to 무진's join, seen and won.
    const joined = ['ch1_intro', 'ch1_amp', 'ch1_firstheat', 'ch1_mujin', 'ch1_mujin_join'], won = ['q_ch1_hunt1', 'q_ch1_mujin'];

    // Act / Assert: each story opens the hunt after it, each hunt the story after it (spec §2, n12 to n17).
    expect(step(joined, won)).toEqual(['scene', 'ch1_sauna']);
    expect(step([...joined, 'ch1_sauna'], won)).toEqual(['run', 'ch1_sauna', false]);
    expect(step([...joined, 'ch1_sauna'], [...won, 'q_ch1_sauna'])).toEqual(['scene', 'ch1_sauna_after']);
    expect(step([...joined, 'ch1_sauna', 'ch1_sauna_after'], [...won, 'q_ch1_sauna'])).toEqual(['scene', 'ch1_ballpark']);
    expect(step([...joined, 'ch1_sauna', 'ch1_sauna_after', 'ch1_ballpark'], [...won, 'q_ch1_sauna'])).toEqual(['run', 'ch1_ballpark', false]);
    const all = [...won, 'q_ch1_sauna', 'q_ch1_ballpark'];
    expect(step([...joined, 'ch1_sauna', 'ch1_sauna_after', 'ch1_ballpark'], all)).toEqual(['scene', 'ch1_finale']);
    expect(step([...joined, 'ch1_sauna', 'ch1_sauna_after', 'ch1_ballpark', 'ch1_finale'], all)).toEqual(['run', 'ch1_ballpark', true]);
  });

  it('counts the main path apart from 태호\'s two 결속 장면', () => {
    const p = { ...newProgress(base), seenScenes: ['ch1_intro'] };
    const nodes = chapterNodes(base, p, (c) => effectiveStats(c, p, base));
    const story = nodes.filter((n) => n.main).length;
    expect(chapterCounts(nodes)).toEqual({ main: { done: 1, total: story }, bond: { done: 0, total: 2 } });
    expect(nodes.find((n) => n.ref === 'ch1_amp')).toMatchObject({ main: true, introOf: 'ch1_hunt1' });
  });
});

describe('nextNode', () => {
  it('is the first scene or run that is not done yet', () => {
    expect(nextNode(nodesFor(newProgress(pack)))?.id).toBe('n1');
    expect(nextNode(nodesFor({ ...newProgress(pack), seenScenes: ['ch1_intro'] }))?.id).toBe('n2');
  });

  it('is the run, not its intro story', () => {
    expect(nextNode(nodesOf(withIntro(), { ...newProgress(pack), seenScenes: ['ch1_intro'] }))?.id).toBe('n2');
  });

  it('is null when every scene and run is done', () => {
    const p = { ...newProgress(pack), seenScenes: ['ch1_intro', 'kai_adult_1', 'kai_adult_2'], questsDone: ['q_ch1_hunt1'] };
    expect(nextNode(nodesFor(p))).toBeNull();
  });

  it('is null once the main path is done, with 결속 장면 still to see (no 다음 line for them, critique 48)', () => {
    expect(nextNode(nodesFor(pastHunt()))).toBeNull();
  });

  it('is the first main-path node still locked while it waits (the one the button names)', () => {
    const pk = structuredClone(pack);
    pk.chapters.ch1.nodes[0].requires = [{ kind: 'quest', id: 'q_later' }];
    expect(nextNode(nodesOf(pk, newProgress(pack)))).toMatchObject({ id: 'n1', state: 'locked' });
  });

  it('is the first main-path node still locked while the button replays a hunt: a story still to come is named', () => {
    // Arrange: a story after the hunt that waits on a quest nobody has; the hunt won.
    const pk = structuredClone(pack);
    pk.scenes.ch1_more = { id: 'ch1_more', kind: 'story', requires: [], script: 'ch1_intro', onComplete: {} };
    pk.chapters.ch1.nodes.push({ id: 'n7', type: 'scene', ref: 'ch1_more', requires: [{ kind: 'quest', id: 'q_later' }] });
    const nodes = nodesOf(pk, pastHunt());

    // Act / Assert
    expect(nextStep(nodes)).toMatchObject({ kind: 'run', replay: true, node: { id: 'n2' } });
    expect(nextNode(nodes)).toMatchObject({ id: 'n7', state: 'locked' });
  });

  it('is the story that stands in for content this boot does not have, while the hunt before it is replayed', () => {
    // Arrange: the base pack booted without its downloaded content: 「첫 과열」 stands in (locked).
    const base = loadBasePack();
    base.scenes.ch1_firstheat = { ...base.scenes.ch1_firstheat, standIn: 'unloaded' };
    const p = { ...newProgress(base), seenScenes: ['ch1_intro', 'ch1_amp'], questsDone: ['q_ch1_hunt1'] };
    const nodes = chapterNodes(base, p, (c) => effectiveStats(c, p, base));

    // Act / Assert: the button replays 머슬팩토리; the 다음 line names 「첫 과열」.
    expect(nextStep(nodes)).toMatchObject({ kind: 'run', replay: true, node: { ref: 'ch1_hunt1' } });
    expect(nextNode(nodes)).toMatchObject({ ref: 'ch1_firstheat', state: 'locked' });
  });

  it('is never a scene of another kind', () => {
    expect(nextNode(nodesOf(withOtherKind(), pastHunt()))).toBeNull();
  });
});

describe('chapterCounts', () => {
  it('counts the main path and the 결속 장면 apart, each done of all, and leaves care out', () => {
    expect(chapterCounts(nodesFor(newProgress(pack)))).toEqual({ main: { done: 0, total: 2 }, bond: { done: 0, total: 2 } });
    const p = { ...pastHunt(), seenScenes: ['ch1_intro', 'kai_adult_1'] };
    expect(chapterCounts(nodesFor(p))).toEqual({ main: { done: 2, total: 2 }, bond: { done: 1, total: 2 } });
  });

  it('counts a scene of another kind in neither', () => {
    expect(chapterCounts(nodesOf(withOtherKind(), newProgress(pack)))).toEqual({ main: { done: 0, total: 2 }, bond: { done: 0, total: 2 } });
  });

  it('counts an intro story on the main path, and nothing for an empty chapter', () => {
    expect(chapterCounts(nodesOf(withIntro(), newProgress(pack))).main).toEqual({ done: 0, total: 3 });
    expect(chapterCounts([])).toEqual({ main: { done: 0, total: 0 }, bond: { done: 0, total: 0 } });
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

/**
 * The fixture with a second chapter after chapter 1: `nodes` and `nextRequires` as given (chapter 2
 * 준비 중 has neither), and a third chapter when `third` is given.
 */
function withChapters(ch2: { nodes?: Pack['chapters'][string]['nodes']; nextRequires?: Pack['chapters'][string]['nextRequires'] } = {}, third = false): Pack {
  const pk = structuredClone(pack);
  pk.chapters.ch2 = { id: 'ch2', title: '제2장', nodes: ch2.nodes ?? [], nextRequires: ch2.nextRequires ?? [] };
  if (third) pk.chapters.ch3 = { id: 'ch3', title: '제3장', nodes: [], nextRequires: [] };
  return pk;
}
const advance = (pk: Pack, p: Progress): Progress => advanceChapter(pk, p, (c) => effectiveStats(c, p, pk));

describe('advanceChapter', () => {
  it('moves on to the next chapter in pack order once the chapter\'s nextRequires are all met', () => {
    // Arrange: chapter 1 ends with its hunt (fixture nextRequires), chapter 2 follows.
    const pk = withChapters();
    const p = pastHunt();

    // Act
    const moved = advance(pk, p);

    // Assert: only the chapter changes.
    expect(moved.chapter).toBe('ch2');
    expect({ ...moved, chapter: p.chapter }).toEqual(p);
  });

  it('gives the same progress back while the chapter is not finished', () => {
    const pk = withChapters(), p = { ...newProgress(pack), seenScenes: ['ch1_intro'] };
    expect(advance(pk, p)).toBe(p);
  });

  it('never ends a chapter with no node (준비 중), even with its nextRequires met', () => {
    // Arrange: the player in an empty chapter 2 whose (met) condition would lead to chapter 3.
    const pk = withChapters({ nextRequires: [{ kind: 'quest', id: 'q_ch1_hunt1' }] }, true);
    const p = { ...pastHunt(), chapter: 'ch2' };

    // Act / Assert
    expect(advance(pk, p)).toBe(p);
  });

  it('never ends a chapter whose nextRequires is empty', () => {
    // Arrange: chapter 1 with no end written, its hunt won; chapter 2 after it.
    const pk = withChapters();
    pk.chapters.ch1.nextRequires = [];

    // Act / Assert
    const p = pastHunt();
    expect(advance(pk, p)).toBe(p);
  });

  it('moves on again while the chapter it lands in is finished too', () => {
    // Arrange: chapter 2 has a node and ends with the same hunt; chapter 3 waits after it.
    const pk = withChapters({ nodes: [{ id: 'm1', type: 'run', ref: 'ch1_hunt1', requires: [] }], nextRequires: [{ kind: 'quest', id: 'q_ch1_hunt1' }] }, true);

    // Act / Assert: past chapter 2 into chapter 3, which is 준비 중 and holds.
    expect(advance(pk, pastHunt()).chapter).toBe('ch3');
  });

  it('keeps the last chapter: no chapter follows it', () => {
    const p = pastHunt();
    expect(Object.keys(pack.chapters)).toEqual(['ch1']);
    expect(advance(pack, p)).toBe(p);
  });

  it('leaves a chapter the pack does not have as it is (G-03), even a name every object has', () => {
    const pk = withChapters();
    for (const chapter of ['ch9', 'toString']) {
      const p = { ...pastHunt(), chapter };
      expect(advance(pk, p), chapter).toBe(p);
    }
  });

  it("takes the base pack's chapter 1 to chapter 2 only once 「결산」 is seen", () => {
    // Arrange: every story but the last seen and every hunt won.
    const base = loadBasePack();
    const stories = base.chapters.ch1.nodes.filter((n) => n.type === 'scene' && base.scenes[n.ref].kind === 'story').map((n) => n.ref);
    const quests = base.chapters.ch1.nodes.filter((n) => n.type === 'run').map((n) => base.runs[n.ref].completesQuest!);
    const before = { ...newProgress(base), seenScenes: stories.filter((id) => id !== 'ch1_finale'), questsDone: quests };
    const step = (p: Progress) => advanceChapter(base, p, (c) => effectiveStats(c, p, base));

    // Act / Assert
    expect(step(before)).toBe(before);
    expect(step({ ...before, seenScenes: [...before.seenScenes, 'ch1_finale'] }).chapter).toBe('ch2');
    expect(base.chapters.ch2).toEqual({ id: 'ch2', title: '제2장', nodes: [], nextRequires: [] });
  });
});

describe('chapterTabs', () => {
  it('lists the chapters from the first to the lobby\'s, in pack order', () => {
    const pk = withChapters({}, true);
    expect(chapterTabs(pk, newProgress(pack))).toEqual(['ch1']);
    expect(chapterTabs(pk, { ...newProgress(pack), chapter: 'ch2' })).toEqual(['ch1', 'ch2']);
    expect(chapterTabs(pk, { ...newProgress(pack), chapter: 'ch3' })).toEqual(['ch1', 'ch2', 'ch3']);
  });

  it('is the first chapter for a chapter the pack does not have, and nothing for a pack with no chapters', () => {
    expect(chapterTabs(withChapters(), { ...newProgress(pack), chapter: 'ch9' })).toEqual(['ch1']);
    expect(chapterTabs({ ...pack, chapters: {} }, newProgress(pack))).toEqual([]);
  });
});

describe('earlierRuns', () => {
  it("lists the run nodes of the chapters before the one asked for, in pack order, and feeds nextStep's replay", () => {
    // Arrange: chapter 2 준비 중 after a won chapter 1.
    const pk = withChapters({}, true);
    const p = { ...pastHunt(), chapter: 'ch2' };
    const statsOf = (c: string) => effectiveStats(c, p, pk);

    // Act
    const runs = earlierRuns(pk, p, statsOf, 'ch2');

    // Assert
    expect(runs.map((n) => [n.id, n.ref, n.state])).toEqual([['n2', 'ch1_hunt1', 'done']]);
    expect(earlierRuns(pk, p, statsOf, 'ch3').map((n) => n.ref)).toEqual(['ch1_hunt1']);
    expect(nextStep(nodesOf(pk, p), { earlier: runs })).toMatchObject({ kind: 'run', replay: true, node: { ref: 'ch1_hunt1' } });
  });

  it('is empty for the first chapter and for a chapter the pack does not have', () => {
    const pk = withChapters(), p = pastHunt(), statsOf = (c: string) => effectiveStats(c, p, pk);
    expect(earlierRuns(pk, p, statsOf, 'ch1')).toEqual([]);
    expect(earlierRuns(pk, p, statsOf, 'ch9')).toEqual([]);
  });
});

/**
 * The fixture with 카이's 전담 의뢰 (통합 할 일 14, spec 2026-12-30-commissions-design): run
 * `kai_commission` (RunDef `commission`, fixed on him) as the chapter's last node n7, open from the
 * start unless `requires` says otherwise; commissionWon puts its quest in a progress.
 */
function withCommission(requires: Pack['chapters'][string]['nodes'][number]['requires'] = []): Pack {
  const pk = structuredClone(pack);
  pk.runs.kai_commission = {
    id: 'kai_commission', name: '옛 도장', battles: [['slime']], augmentChoices: 0, rewards: { exp: 10, currency: 10 },
    completesQuest: 'q_kai_commission', commission: 'kai', fixed: ['kai'],
  };
  pk.chapters.ch1.nodes.push({ id: 'n7', type: 'run', ref: 'kai_commission', requires });
  return pk;
}
const commissionWon = (p: Progress): Progress => ({ ...p, questsDone: [...p.questsDone, 'q_kai_commission'] });

describe('전담 의뢰: off the main path (통합 14)', () => {
  it('lists the commission row as 의뢰, "<name> 의뢰", neither main nor bond', () => {
    const row = nodesOf(withCommission(), newProgress(pack)).find((n) => n.id === 'n7');
    expect(row).toMatchObject({ type: 'run', ref: 'kai_commission', kind: '의뢰', title: '옛 도장 의뢰', state: 'open', main: false, bond: false });
  });

  it('leaves a commission row out until its companion is on the roster', () => {
    // Arrange: 카이 not yet joined, then joined
    const pk = withCommission(), p = newProgress(pack);
    const away = { ...p, roster: p.roster.filter((c) => c !== 'kai') };

    // Act / Assert: the row would name him before the story does
    expect(nodesOf(pk, away).map((n) => n.id)).not.toContain('n7');
    expect(nodesOf(pk, p).map((n) => n.id)).toContain('n7');
    expect(chapterCounts(nodesOf(pk, away))).toEqual(chapterCounts(nodesOf(pk, p)));
  });

  it('numbers an unnamed hunt among the main-path hunts only', () => {
    // Arrange: the chapter's one hunt has no name, the commission after it does
    const pk = withCommission();

    // Act / Assert
    expect(pk.runs.ch1_hunt1.name).toBeUndefined();
    expect(runTitle(pk, 'ch1_hunt1')).toBe('제1장 토벌');
  });

  it('names a commission without a name by its companion, and says whose it is on the open row', () => {
    const pk = withCommission();
    expect(runRowText(pk, 'kai_commission')).toBe('카이 전담 · 토벌 1판');
    expect(runRowText(pk, 'ch1_hunt1')).toBe('토벌 3판 · 판 사이 증강');
    delete pk.runs.kai_commission.name;
    expect(runTitle(pk, 'kai_commission')).toBe('카이 의뢰');
  });

  it('never makes an open commission the next step, the step held up or the 출격 run', () => {
    const pk = withCommission();
    // A new game: the opening story first, then the hunt; the open commission waits in its row.
    expect(nextStep(nodesOf(pk, newProgress(pack)))).toMatchObject({ kind: 'scene', node: { ref: 'ch1_intro' } });
    const seen = { ...newProgress(pack), seenScenes: ['ch1_intro'] };
    expect(nextStep(nodesOf(pk, seen))).toMatchObject({ kind: 'run', replay: false, node: { ref: 'ch1_hunt1' } });
    // The main path done: the replay is the last main hunt, not the commission open after it.
    expect(nextStep(nodesOf(pk, pastHunt()))).toMatchObject({ kind: 'run', replay: true, node: { ref: 'ch1_hunt1' } });
    expect(nextNode(nodesOf(pk, pastHunt()))).toBeNull();
    expect(sortieRun(nodesOf(pk, pastHunt()))).toMatchObject({ n: 1, of: 1, node: { ref: 'ch1_hunt1' } });
    expect(sortieRun(nodesOf(pk, seen))).toMatchObject({ n: 1, of: 1, node: { ref: 'ch1_hunt1' } });
  });

  it('never replays a won commission, in its chapter or from a later one', () => {
    const pk = withChapters({}, false);
    Object.assign(pk, { runs: withCommission().runs, chapters: { ...pk.chapters, ch1: withCommission().chapters.ch1 } });
    const p = commissionWon(pastHunt());
    expect(nodesOf(pk, p).find((n) => n.id === 'n7')?.state).toBe('done');
    expect(nextStep(nodesOf(pk, p))).toMatchObject({ kind: 'run', replay: true, node: { ref: 'ch1_hunt1' } });
    const later = { ...p, chapter: 'ch2' };
    const earlier = earlierRuns(pk, later, (c) => effectiveStats(c, later, pk), 'ch2');
    expect(earlier.map((n) => n.ref)).toEqual(['ch1_hunt1']);
  });

  it('leaves the commission out of the 본편 count and the locked node the button names', () => {
    const pk = withCommission([{ kind: 'sceneSeen', id: 'kai_adult_2' }]);
    expect(chapterCounts(nodesOf(pk, newProgress(pack)))).toEqual({ main: { done: 0, total: 2 }, bond: { done: 0, total: 2 } });
    expect(chapterCounts(nodesOf(pk, commissionWon(pastHunt()))).main).toEqual({ done: 2, total: 2 });
    // The main path done and the commission still locked: nothing holds the chapter up.
    expect(nodesOf(pk, pastHunt()).find((n) => n.id === 'n7')).toMatchObject({ state: 'locked', main: false });
    expect(nextNode(nodesOf(pk, pastHunt()))).toBeNull();
  });
});
