// Vitest: 토벌 뒤 이벤트 (통합 할 일 8, core/episodes.ts) — which episode a finished hunt offers
// (정하실 것 10), when an attack opens (정하실 것 9), and how 회상 lists the episodes; and that the
// code an old build has (과열 진정, 회상's 결속 cards, the next-bond bars, the chapter list) never
// picks an episode up.
import { describe, expect, it } from 'vitest';
import { bondScene } from '../../../src/core/care';
import { nextBond, replayable, bondEntries } from '../../../src/core/bond';
import { chapterNodes } from '../../../src/core/chapter';
import { validatePack } from '../../../src/core/content';
import { EPISODE_TYPE_NAMES, castOf, episodeEntries, episodeOpen, firstBond, followsRun, huntEpisode, sortied } from '../../../src/core/episodes';
import { galleryEntries } from '../../../src/core/gallery';
import { runTitle, sceneTitle } from '../../../src/core/labels';
import { newProgress, type Progress } from '../../../src/core/progress';
import { effectiveStats } from '../../../src/core/stats';
import { markStandIns } from '../../../src/core/standIn';
import { chainTarget } from '../../../src/core/story';
import type { ContentPack, SceneDef } from '../../../src/core/types';
import { loadTestPack } from '../fixtures/pack';

/** A moment for checks that read the event clock: the fixture pack has no season events. */
const NOW = Date.UTC(2027, 0, 1);

/** An episode scene of the test pack, with its own one-line script. */
const episode = (id: string, over: Partial<SceneDef>): SceneDef => ({
  id, kind: 'episode', requires: [], script: id, onComplete: {}, ...over,
});

/**
 * The fixture pack with the hunt at the gym (`stage`), a second hunt elsewhere, and five episodes:
 * a story event after the gym hunt, two place events of the gym (one of kai, one of no one), an
 * attack on kai at the gym, and an attack on ren (who has no 결속 장면) at the gym.
 */
function episodePack(): ContentPack {
  const pack = loadTestPack();
  pack.runs.ch1_hunt1 = { ...pack.runs.ch1_hunt1, stage: 'gym' };
  pack.runs.other = { ...pack.runs.ch1_hunt1, id: 'other', stage: 'street', completesQuest: undefined };
  const eps = [
    episode('ep_story', { char: 'kai', episode: { type: 'story', runs: ['ch1_hunt1'] } }),
    episode('ep_place_kai', { char: 'kai', episode: { type: 'place', place: 'gym' }, onComplete: { affection: { char: 'kai', delta: 2 } } }),
    episode('ep_place_all', { episode: { type: 'place', place: 'gym' } }),
    episode('ep_attack_kai', { char: 'kai', episode: { type: 'attack', place: 'gym' } }),
    episode('ep_attack_ren', { char: 'ren', episode: { type: 'attack', place: 'gym' } }),
  ];
  for (const e of eps) {
    pack.scenes[e.id] = e;
    pack.scripts[e.id] = [{ text: `${e.id} 한 줄`, end: true }];
  }
  return pack;
}

const statsFor = (pack: ContentPack, p: Progress) => (char: string) => effectiveStats(char, p, pack);
const seen = (p: Progress, ...ids: string[]): Progress => ({ ...p, seenScenes: [...p.seenScenes, ...ids] });
/** Every companion of the pack: the party of a hunt everyone went on. */
const everyone = (pack: ContentPack) => Object.keys(pack.characters);
const pick = (pack: ContentPack, p: Progress, outcome: 'won' | 'lost', runId = 'ch1_hunt1', party = everyone(pack)) =>
  huntEpisode(pack, p, statsFor(pack, p), runId, party, outcome);

describe('the episode pack used below', () => {
  it('is a valid pack', () => {
    expect(validatePack(episodePack())).toEqual([]);
  });
});

describe('huntEpisode', () => {
  it('offers the story event first after a won hunt', () => {
    const pack = episodePack();
    expect(pick(pack, newProgress(pack), 'won')).toBe('ep_story');
  });

  it('offers the place events, in data order, once the story event is seen', () => {
    const pack = episodePack();
    const p = seen(newProgress(pack), 'ep_story');
    expect(pick(pack, p, 'won')).toBe('ep_place_kai');
    expect(pick(pack, seen(p, 'ep_place_kai'), 'won')).toBe('ep_place_all');
  });

  it('offers an attack after a won hunt only once its companion has seen his first 결속 장면', () => {
    const pack = episodePack();
    const p = seen(newProgress(pack), 'ep_story', 'ep_place_kai', 'ep_place_all');
    expect(pick(pack, p, 'won')).toBeNull();
    expect(pick(pack, seen(p, 'kai_adult_1'), 'won')).toBe('ep_attack_kai');
  });

  it('offers only an attack after a lost hunt, never a story or place event', () => {
    const pack = episodePack();
    expect(pick(pack, newProgress(pack), 'lost')).toBeNull();
    expect(pick(pack, seen(newProgress(pack), 'kai_adult_1'), 'lost')).toBe('ep_attack_kai');
  });

  it('never offers a seen episode again', () => {
    const pack = episodePack();
    const all = seen(newProgress(pack), 'kai_adult_1', 'ep_story', 'ep_place_kai', 'ep_place_all', 'ep_attack_kai');
    expect(pick(pack, all, 'won')).toBeNull();
    expect(pick(pack, all, 'lost')).toBeNull();
  });

  it('offers nothing after a hunt no episode follows, or a run the pack does not have', () => {
    const pack = episodePack();
    expect(pick(pack, newProgress(pack), 'won', 'other')).toBeNull();
    expect(pick(pack, newProgress(pack), 'won', 'no_such_run')).toBeNull();
  });

  it('waits on an episode whose conditions are not met', () => {
    const pack = episodePack();
    pack.scenes.ep_story.requires = [{ kind: 'affection', char: 'kai', gte: 5 }];
    expect(pick(pack, newProgress(pack), 'won')).toBe('ep_place_kai');
  });

  it('skips an episode that stands in for content this boot does not have', () => {
    const pack = markStandIns(episodePack(), new Map([['ep_story', 'missing' as const]]));
    expect(pick(pack, newProgress(pack), 'won')).toBe('ep_place_kai');
  });

  it('skips an episode whose companion did not go on the hunt', () => {
    const pack = episodePack();
    const noKai = everyone(pack).filter((id) => id !== 'kai');
    // ep_story and ep_place_kai are kai's: a hunt without him goes on to the one of no companion.
    expect(pick(pack, newProgress(pack), 'won', 'ch1_hunt1', noKai)).toBe('ep_place_all');
    expect(pick(pack, seen(newProgress(pack), 'kai_adult_1'), 'lost', 'ch1_hunt1', noKai)).toBeNull();
    expect(pick(pack, seen(newProgress(pack), 'kai_adult_1'), 'lost', 'ch1_hunt1', ['kai'])).toBe('ep_attack_kai');
  });

  it('skips an episode of several companions unless its whole cast went on the hunt', () => {
    const pack = episodePack();
    pack.scenes.ep_place_all.episode = { type: 'place', place: 'gym', cast: ['kai', 'ren'] };
    const p = seen(newProgress(pack), 'ep_story', 'ep_place_kai');
    expect(pick(pack, p, 'won', 'ch1_hunt1', ['kai'])).toBeNull();
    expect(pick(pack, p, 'won', 'ch1_hunt1', ['ren', 'kai'])).toBe('ep_place_all');
  });
});

describe('castOf / sortied', () => {
  it('needs the scene\'s companion, then its cast, once each', () => {
    expect(castOf({ char: 'kai', episode: { type: 'place', cast: ['ren', 'kai'] } })).toEqual(['kai', 'ren']);
    expect(castOf({ episode: { type: 'place' } })).toEqual([]);
    expect(sortied({ char: 'kai', episode: { type: 'place' } }, ['ren'])).toBe(false);
    expect(sortied({ episode: { type: 'place' } }, [])).toBe(true);
  });
});

describe('episodeOpen / firstBond / followsRun', () => {
  it('finds a companion\'s first 결속 장면 by stage, and none for one who has none', () => {
    const pack = episodePack();
    expect(firstBond(pack, 'kai')?.id).toBe('kai_adult_1');
    expect(firstBond(pack, 'ren')).toBeNull();
  });

  it('never opens an attack on a companion with no 결속 장면', () => {
    const pack = episodePack();
    const p = newProgress(pack);
    expect(episodeOpen(pack, p, statsFor(pack, p), pack.scenes.ep_attack_ren)).toBe(false);
  });

  it('is never open for a scene that is not an episode', () => {
    const pack = episodePack();
    const p = newProgress(pack);
    expect(episodeOpen(pack, p, statsFor(pack, p), pack.scenes.kai_adult_1)).toBe(false);
  });

  it('follows a run it names, or a run at its place', () => {
    const pack = episodePack();
    expect(followsRun(pack.scenes.ep_story, pack.runs.ch1_hunt1)).toBe(true);
    expect(followsRun(pack.scenes.ep_place_all, pack.runs.ch1_hunt1)).toBe(true);
    expect(followsRun(pack.scenes.ep_place_all, pack.runs.other)).toBe(false);
    expect(followsRun({ episode: undefined }, pack.runs.ch1_hunt1)).toBe(false);
  });
});

describe('episodeEntries (회상)', () => {
  it('lists every episode by companion in roster order, the ones of no companion last', () => {
    const pack = episodePack();
    const p = newProgress(pack);
    expect(episodeEntries(pack, p, statsFor(pack, p)).map((e) => [e.id, e.char])).toEqual([
      ['ep_story', 'kai'], ['ep_place_kai', 'kai'], ['ep_attack_kai', 'kai'], ['ep_attack_ren', 'ren'], ['ep_place_all', null],
    ]);
  });

  it('shows a seen episode as replayable with no conditions', () => {
    const pack = episodePack();
    const p = seen(newProgress(pack), 'ep_place_all');
    const e = episodeEntries(pack, p, statsFor(pack, p)).find((x) => x.id === 'ep_place_all')!;
    expect(e).toMatchObject({ state: 'seen', conditions: [], type: 'place' });
  });

  it('says where an unseen episode is met: the hunt it follows, after a win or (an attack) after either', () => {
    const pack = episodePack();
    const p = newProgress(pack);
    const byId = Object.fromEntries(episodeEntries(pack, p, statsFor(pack, p)).map((e) => [e.id, e]));
    expect(byId.ep_story.state).toBe('locked');
    const hunt = runTitle(pack, 'ch1_hunt1');
    expect(byId.ep_story.conditions[0]).toEqual({ text: `${hunt} 승리 뒤`, met: false });
    expect(byId.ep_attack_kai.conditions.map((c) => c.text)).toEqual([`${hunt} 뒤`, '결속 장면: 카이 · 1단계 열람', '출격: 카이']);
    // An episode of no companion and no cast needs no one on the hunt.
    expect(byId.ep_place_all.conditions.map((c) => c.text)).toEqual([`${hunt} 승리 뒤`]);
  });

  it('names everyone an episode of several companions needs on the hunt', () => {
    const pack = episodePack();
    pack.scenes.ep_place_all.episode = { type: 'place', place: 'gym', cast: ['kai', 'ren'] };
    const p = newProgress(pack);
    const e = episodeEntries(pack, p, statsFor(pack, p)).find((x) => x.id === 'ep_place_all')!;
    expect(e.conditions.at(-1)).toEqual({ text: '출격: 카이, 렌', met: false });
  });

  it('names the hunts an episode follows past the first by how many more', () => {
    const pack = episodePack();
    pack.runs.other.stage = 'gym';
    const p = newProgress(pack);
    const e = episodeEntries(pack, p, statsFor(pack, p)).find((x) => x.id === 'ep_place_all')!;
    expect(e.conditions[0].text).toBe(`${runTitle(pack, 'ch1_hunt1')} 외 1곳 승리 뒤`);
  });

  it('keeps a seen episode that stands in for content this boot does not have locked, with the reason', () => {
    const pack = markStandIns(episodePack(), new Map([['ep_place_all', 'missing' as const]]));
    const p = seen(newProgress(pack), 'ep_place_all');
    const e = episodeEntries(pack, p, statsFor(pack, p)).find((x) => x.id === 'ep_place_all')!;
    expect(e.state).toBe('locked');
    expect(e.conditions.at(-1)).toEqual({ text: '콘텐츠를 받으면 열립니다', met: false });
  });
});

describe('episode titles and names', () => {
  it('names an episode by its script\'s title, else its own, else whose event it is', () => {
    const pack = episodePack();
    expect(sceneTitle(pack, 'ep_place_kai')).toBe('카이 이벤트');
    expect(sceneTitle(pack, 'ep_place_all')).toBe('이벤트');
    expect(sceneTitle({ ...pack, scenes: { ...pack.scenes, ep_place_all: { ...pack.scenes.ep_place_all, title: '샤워실' } } }, 'ep_place_all')).toBe('샤워실');
    expect(sceneTitle({ ...pack, scriptTitles: { ep_place_kai: '운동 끝' } }, 'ep_place_kai')).toBe('운동 끝');
  });

  it('calls each kind of event by its own name', () => {
    expect(EPISODE_TYPE_NAMES).toEqual({ story: '이야기 이벤트', place: '장소 이벤트', attack: '습격 이벤트' });
  });
});

describe('what an old build reads never picks an episode up', () => {
  it('leaves episodes out of 과열 진정, the next-bond bars and the replays', () => {
    const pack = episodePack();
    // kai's 1단계 is open, his episodes ask nothing: 과열 진정 still plays the 1단계.
    const open: Progress = { ...newProgress(pack), questsDone: ['q_ch1_hunt1'], affection: { kai: 10 } };
    expect(bondScene(pack, open, statsFor(pack, open), 'kai', NOW)?.id).toBe('kai_adult_1');
    // Past it, with no 결속 장면 open, 과열 진정 plays nothing (not an episode).
    const past = seen(open, 'kai_adult_1');
    expect(bondScene(pack, past, statsFor(pack, past), 'kai', NOW)).toBeNull();
    // A seen episode is not his next 결속 nor one 과열 진정 replays.
    const p = seen(newProgress(pack), 'ep_place_kai');
    expect(nextBond(pack, p, statsFor(pack, p), 'kai', NOW)?.sceneId).toBe('kai_adult_1');
    expect(replayable(pack, p, 'kai')).toEqual([]);
  });

  it('leaves episodes out of 회상\'s 결속 cards and its count', () => {
    const pack = episodePack();
    const p = newProgress(pack);
    expect(galleryEntries(pack, p, statsFor(pack, p)).map((e) => e.id)).toEqual(['kai_adult_1', 'kai_adult_2']);
    expect(bondEntries(pack, p, NOW).every((e) => !e.id.startsWith('ep_'))).toBe(true);
  });

  it('leaves the chapter list as it was', () => {
    const pack = episodePack(), base = loadTestPack(), p = newProgress(pack);
    expect(chapterNodes(pack, p, statsFor(pack, p))).toEqual(chapterNodes(base, p, statsFor(base, p)));
  });

  it('keeps a run\'s `next` in the shape an old build reads ({ scene })', () => {
    const pack = episodePack();
    for (const r of Object.values(pack.runs)) if (r.next) expect(Object.keys(r.next)).toEqual(['scene']);
  });
});

describe('chainTarget into an episode', () => {
  it('does not chain into an episode already seen', () => {
    const pack = episodePack();
    const from: SceneDef = { ...pack.scenes.ch1_intro, next: { scene: 'ep_place_all' } };
    const p = newProgress(pack);
    expect(chainTarget(pack, p, from, false)).toEqual({ scene: 'ep_place_all' });
    expect(chainTarget(pack, seen(p, 'ep_place_all'), from, false)).toBeNull();
  });
});
