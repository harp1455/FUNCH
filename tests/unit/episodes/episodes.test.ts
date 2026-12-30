// Vitest: 토벌 뒤 이벤트 (통합 할 일 8, core/episodes.ts) — which episode a finished hunt offers
// (정하실 것 10), when an attack opens (정하실 것 9), and how 회상 lists the episodes; and that the
// code an old build has (과열 진정, 회상's 결속 cards, the next-bond bars, the chapter list) never
// picks an episode up.
import { describe, expect, it } from 'vitest';
import { bondScene } from '../../../src/core/care';
import { nextBond, replayable, bondEntries } from '../../../src/core/bond';
import { chapterNodes } from '../../../src/core/chapter';
import { loadBasePack, validatePack } from '../../../src/core/content';
import { EPISODE_TYPE_NAMES, castJoined, castOf, episodeEntries, episodeOpen, firstBond, followsRun, huntEpisode, sortied } from '../../../src/core/episodes';
import { galleryEntries, onRoster } from '../../../src/core/gallery';
import { runTitle, sceneTitle } from '../../../src/core/labels';
import { fixedMembers } from '../../../src/core/party';
import { newProgress, withJoined, type Progress } from '../../../src/core/progress';
import { effectiveStats } from '../../../src/core/stats';
import { markStandIns, standIns } from '../../../src/core/standIn';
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

// 통합 8's data (사용자 결정 2026-12-26: 1장 고정 출격 "태호와 이준", 이벤트 "장소 넷에 8개").
describe("chapter 1's events and fixed companions in the base pack", () => {
  const base = loadBasePack();
  const PLACES = { gym: 'gym', redev: 'redevelopment', sauna: 'sauna', ballpark: 'ballpark' } as const;
  const ATTACKED = { gym: 'ijun', redev: 'taeho', sauna: 'taeho', ballpark: 'mujin' } as const;
  /** Chapter 1's hunts on its path, less the 전담 의뢰 at the end of its list (통합 14). */
  const ch1Runs = base.chapters.ch1.nodes.filter((n) => n.type === 'run').map((n) => base.runs[n.ref]).filter((r) => r.commission === undefined);
  const COMMISSIONS = { taeho_commission: 'taeho', ijun_commission: 'ijun', mujin_commission: 'mujin' } as const;
  /** The base pack as an installed boot sees it: the content server gives every script, or every one but the episodes'. */
  const installed = (episodes: boolean): ContentPack => markStandIns(base, standIns({
    pack: base, source: 'installed', serverScripts: new Map(),
    installedScripts: new Set(Object.keys(base.scripts).filter((id) => episodes || !id.startsWith('ch1_ep_'))),
  }));
  /** Chapter 1 played up to 무진's join, with everyone joined. */
  const joined = (): Progress => withJoined({
    ...newProgress(base), flags: ['join_mujin'],
    seenScenes: ['prologue_world', 'ch1_intro', 'ch1_amp', 'ch1_firstheat', 'ch1_mujin', 'ch1_mujin_join'],
    questsDone: ['q_ch1_hunt1', 'q_ch1_mujin'],
  }, base);

  it('has a place event and an attack at each of the four places chapter 1 hunts at', () => {
    for (const [key, place] of Object.entries(PLACES)) {
      const ids = [`ch1_ep_${key}_place`, `ch1_ep_${key}_attack`];
      expect(ids.map((id) => base.scenes[id]?.episode?.type), key).toEqual(['place', 'attack']);
      // the rooftop is written for after 무진's rematch: it follows that hunt, not every hunt at 재개발 구역 (무진's own rampage)
      const followed = key === 'redev' ? [ids[1]] : ids;
      for (const id of followed) {
        expect(base.scenes[id].episode?.place, id).toBe(place);
        expect(ch1Runs.some((r) => followsRun(base.scenes[id], r)), `${id} follows a chapter 1 hunt`).toBe(true);
      }
      expect(base.scenes[`ch1_ep_${key}_attack`].char, key).toBe(ATTACKED[key as keyof typeof ATTACKED]);
    }
    expect(base.scenes.ch1_ep_redev_place.episode).toMatchObject({ type: 'place', runs: ['ch1_mujin_rematch'] });
    expect(base.scenes.ch1_ep_redev_place.episode?.place).toBeUndefined();
    expect(followsRun(base.scenes.ch1_ep_redev_place, base.runs.ch1_mujin)).toBe(false);
    expect(followsRun(base.scenes.ch1_ep_redev_place, base.runs.ch1_mujin_rematch)).toBe(true);
  });

  it('needs on the hunt everyone its script puts on stage', () => {
    expect(Object.fromEntries(Object.entries(PLACES).flatMap(([key]) => [`${key}_place`, `${key}_attack`]
      .map((k) => [k, castOf(base.scenes[`ch1_ep_${k}`])])))).toEqual({
      gym_place: ['taeho', 'ijun'], gym_attack: ['ijun', 'taeho'],
      redev_place: ['taeho', 'ijun', 'mujin'], redev_attack: ['taeho', 'ijun'],
      sauna_place: ['mujin'], sauna_attack: ['taeho', 'ijun', 'mujin'],
      ballpark_place: ['ijun'], ballpark_attack: ['mujin', 'taeho', 'ijun'],
    });
    expect(base.scenes.ch1_ep_redev_place.requires).toEqual([{ kind: 'flag', id: 'join_mujin' }]);
  });

  it('lists in 회상 on a new save only the events whose whole cast is on its roster', () => {
    const p = newProgress(base);
    const shown = castJoined(onRoster(episodeEntries(base, p, statsFor(base, p)), p), p);
    expect(p.roster).toEqual(['taeho', 'ijun']);
    expect(shown.map((e) => e.id)).toEqual(['ch1_ep_gym_place', 'ch1_ep_redev_attack', 'ch1_ep_gym_attack', 'ch1_ep_ballpark_place']);
    // no event of no one (the rooftop needs 무진), so no 이벤트 tab
    expect(shown.some((e) => e.char === null)).toBe(false);
  });

  it('fixes 태호 and 이준 on every chapter 1 hunt and on 무진\'s rematch', () => {
    const p = joined();
    for (const r of ch1Runs) expect(fixedMembers(base, p, r.id, 3), r.id).toEqual(['taeho', 'ijun']);
    expect(fixedMembers(base, p, 'ch1_mujin_rematch', 3)).toEqual(['taeho', 'ijun']);
    expect(fixedMembers(base, p, null, 3)).toEqual(['taeho', 'ijun']);
  });

  it('fixes only its own companion on each 전담 의뢰, and follows none with an event (통합 14)', () => {
    // Arrange: everyone joined and every bond scene up to stage 2 seen, so every event of chapter 1 is open
    const p = seen(joined(), ...['taeho', 'ijun', 'mujin'].flatMap((c) => [`${c}_adult_1`, `${c}_adult_2`]));
    const pack = installed(true), party = ['taeho', 'ijun', 'mujin'];

    // Act / Assert
    expect(base.chapters.ch1.nodes.filter((n) => n.type === 'run' && Object.hasOwn(COMMISSIONS, n.ref)).map((n) => n.id)).toEqual(['n18', 'n19', 'n20']);
    for (const [run, char] of Object.entries(COMMISSIONS)) {
      expect(fixedMembers(base, p, run, 3), run).toEqual([char]);
      for (const outcome of ['won', 'lost'] as const) expect(huntEpisode(pack, p, statsFor(pack, p), run, party, outcome), `${run} ${outcome}`).toBeNull();
    }
    // the control: the same progress offers 찜질방's events
    expect(huntEpisode(pack, p, statsFor(pack, p), 'ch1_sauna', party, 'lost')).toBe('ch1_ep_sauna_attack');
  });

  it('offers no event after a hunt while the content server has not given its script', () => {
    const pack = installed(false), p = seen(joined(), 'taeho_adult_1', 'ijun_adult_1', 'mujin_adult_1');
    for (const outcome of ['won', 'lost'] as const) {
      expect(huntEpisode(pack, p, statsFor(pack, p), 'ch1_sauna', ['taeho', 'ijun', 'mujin'], outcome)).toBeNull();
    }
  });

  it('offers the place event after a won hunt once the script is served, and the attack after a loss', () => {
    // Arrange: every 결속 1단계 seen, so the attacks are open (정하실 것 9).
    const pack = installed(true);
    const p = seen(joined(), 'taeho_adult_1', 'ijun_adult_1', 'mujin_adult_1');
    const all = ['taeho', 'ijun', 'mujin'];

    // Act / Assert
    expect(huntEpisode(pack, p, statsFor(pack, p), 'ch1_hunt1', all, 'won')).toBe('ch1_ep_gym_place');
    expect(huntEpisode(pack, p, statsFor(pack, p), 'ch1_hunt1', all, 'lost')).toBe('ch1_ep_gym_attack');
    expect(huntEpisode(pack, p, statsFor(pack, p), 'ch1_sauna', all, 'lost')).toBe('ch1_ep_sauna_attack');
    expect(huntEpisode(pack, p, statsFor(pack, p), 'ch1_ballpark', all, 'lost')).toBe('ch1_ep_ballpark_attack');
    // 야구장's attack needs 태호 there to release 무진's heat; 찜질방's needs 무진, whose nose finds 태호
    expect(huntEpisode(pack, p, statsFor(pack, p), 'ch1_ballpark', ['mujin', 'ijun'], 'lost')).toBeNull();
    expect(huntEpisode(pack, p, statsFor(pack, p), 'ch1_sauna', ['taeho', 'ijun'], 'lost')).toBeNull();
    // the rooftop follows only the rematch, once 무진 has joined
    expect(huntEpisode(pack, p, statsFor(pack, p), 'ch1_mujin', all, 'won')).toBe('ch1_ep_redev_attack');
    expect(huntEpisode(pack, p, statsFor(pack, p), 'ch1_mujin_rematch', all, 'won')).toBe('ch1_ep_redev_place');
  });
});
