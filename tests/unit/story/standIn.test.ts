// Vitest: scenes that stand in for content this boot does not have (critique 새1). A dummy adult
// scene or a story scene played from the repository's copy while the real one sits in the
// installed pack must never be recorded, so the real one still shows NEW and plays later.
import { describe, expect, it } from 'vitest';
import { bondScene } from '../../../src/core/care';
import { chapterNodes } from '../../../src/core/chapter';
import { galleryEntries, nextAffectionGoal } from '../../../src/core/gallery';
import { completeScene, newProgress, type Progress } from '../../../src/core/progress';
import { eventNodes } from '../../../src/core/events';
import { STAND_IN_REPAIR, STAND_IN_TEXT, doneStandInText, markStandIns, playable, repairOnBoot, repairStandIns, scriptHash, standIns } from '../../../src/core/standIn';
import { nextEventNode } from '../../../src/core/eventHub';
import { effectiveStats } from '../../../src/core/stats';
import type { ContentPack, ScriptLine } from '../../../src/core/types';
import { loadTestPack } from '../fixtures/pack';

const pack = loadTestPack();
const NOW = Date.UTC(2027, 0, 1);
const statsFor = (pk: ContentPack, p: Progress) => (char: string) => effectiveStats(char, p, pk);
const adultIds = Object.values(pack.scenes).filter((s) => s.kind === 'adult').map((s) => s.id);
const storyIds = Object.values(pack.scenes).filter((s) => s.kind === 'story').map((s) => s.id);
const none = new Set<string>();
const nothing = new Map<string, string>();
/** FNV-1a of `text` as 8 hex digits: what scriptHash gave before the cues (an old build's fingerprint). */
const fnv = (text: string): string => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
};

/** Every condition of every scene met: the fixture's adult scenes are all unlocked. */
function everythingMet(pk: ContentPack): Progress {
  const p = newProgress(pk);
  p.questsDone = Object.values(pk.runs).map((r) => r.completesQuest).filter((q): q is string => q !== undefined);
  for (const c of Object.keys(pk.characters)) p.affection[c] = 999;
  p.seenScenes = storyIds.slice();
  return p;
}

describe('standIns', () => {
  it('marks nothing on a build with no content server, so a web build plays every scene', () => {
    expect(standIns({ pack, source: 'local', installedScripts: none, serverScripts: nothing }).size).toBe(0);
  });

  it('marks every adult scene whose script the installed pack does not give as missing', () => {
    // Arrange
    const given = new Set([pack.scenes[adultIds[0]].script]);

    // Act
    const marks = standIns({ pack, source: 'installed', installedScripts: given, serverScripts: nothing });

    // Assert
    expect([...marks.keys()].sort()).toEqual(adultIds.slice(1).sort());
    for (const id of adultIds.slice(1)) expect(marks.get(id)).toBe('missing');
    for (const id of storyIds) expect(marks.has(id)).toBe(false);
  });

  it('marks an episode whose script the installed pack does not give as missing, like an adult scene (통합 8)', () => {
    // Arrange: two episodes, the installed pack giving the script of one.
    const pk = loadTestPack();
    for (const id of ['ep_given', 'ep_not_given']) {
      pk.scenes[id] = { id, kind: 'episode', requires: [], script: id, onComplete: {} };
      pk.scripts[id] = [{ text: id, end: true }];
    }

    // Act
    const marks = standIns({ pack: pk, source: 'installed', installedScripts: new Set(['ep_given']), serverScripts: nothing });

    // Assert
    expect(marks.get('ep_not_given')).toBe('missing');
    expect(marks.has('ep_given')).toBe(false);
  });

  it('on a boot that fell back to the base pack, marks the scenes whose script the last installed pack gave otherwise as unloaded', () => {
    // Arrange
    const story = pack.scenes[storyIds[0]];
    const served = new Map([[story.script, 'another text'], [pack.scenes[adultIds[0]].script, 'the real scene']]);

    // Act
    const marks = standIns({ pack, source: 'fallback', installedScripts: none, serverScripts: served });

    // Assert
    expect(marks.get(story.id)).toBe('unloaded');
    expect(marks.get(adultIds[0])).toBe('unloaded');
    for (const id of adultIds.slice(1)) expect(marks.get(id)).toBe('missing');
    for (const id of storyIds.slice(1)) expect(marks.has(id)).toBe(false);
  });

  it('on a fallback boot, plays a scene whose script the server gave just as the repository has it', () => {
    // Arrange: the server's copy of the story script and of one adult script is the pack's own
    const story = pack.scenes[storyIds[0]], adult = pack.scenes[adultIds[0]];
    const served = new Map([story.script, adult.script].map((id) => [id, scriptHash(pack.scripts[id])]));

    // Act
    const marks = standIns({ pack, source: 'fallback', installedScripts: none, serverScripts: served });

    // Assert
    expect(marks.has(story.id)).toBe(false);
    expect(marks.has(adult.id)).toBe(false);
    for (const id of adultIds.slice(1)) expect(marks.get(id)).toBe('missing');
  });
});

describe('scriptHash', () => {
  it('is the same for the same lines and differs when one word does', () => {
    const lines = [{ text: '첫째.' }, { text: '둘째.', end: true }];
    expect(scriptHash(structuredClone(lines))).toBe(scriptHash(lines));
    expect(scriptHash([{ text: '첫째!' }, { text: '둘째.', end: true }])).not.toBe(scriptHash(lines));
    expect(scriptHash(lines)).toMatch(/^[0-9a-f]{8}$/);
  });

  it('leaves the sound and screen cues out, so cues filled in on the server keep a script\'s fingerprint (통합 할 일 13)', () => {
    const lines: ScriptLine[] = [{ text: '첫째.' }, { text: '둘째.', end: true }];
    const cued: ScriptLine[] = [{ text: '첫째.', music: 'bgm_rain', sfx: ['sfx_door'] }, { text: '둘째.', end: true, screen: ['shake'], music: '' }];
    expect(scriptHash(cued)).toBe(scriptHash(lines));
    // the value it had before cues: FNV-1a of the lines' JSON, unchanged for lines without them
    expect(scriptHash(lines)).toBe(fnv(JSON.stringify(lines)));
    expect(scriptHash([{ text: '첫째.', direction: '화면: 흔들림' }])).not.toBe(scriptHash([{ text: '첫째.' }]));
  });
});

describe('markStandIns', () => {
  it('sets each scene\'s mark and clears a mark the pack itself carried, without touching the input', () => {
    // Arrange
    const pk = structuredClone(pack);
    pk.scenes[storyIds[0]].standIn = 'missing';

    // Act
    const out = markStandIns(pk, new Map([[adultIds[0], 'missing' as const]]));

    // Assert
    expect(out.scenes[adultIds[0]].standIn).toBe('missing');
    expect('standIn' in out.scenes[storyIds[0]]).toBe(false);
    expect(pk.scenes[adultIds[0]].standIn).toBeUndefined();
  });
});

describe('a stand-in scene in the screens', () => {
  const marked = markStandIns(pack, new Map(adultIds.map((id) => [id, 'missing' as const])));

  it('is locked in the gallery with the reason, even when its own conditions are met', () => {
    // Arrange
    const p = everythingMet(marked);

    // Act
    const entries = galleryEntries(marked, p, statsFor(marked, p));

    // Assert
    for (const e of entries) {
      expect(e.state).toBe('locked');
      expect(e.conditions.at(-1)).toEqual({ text: STAND_IN_TEXT.missing, met: false });
    }
  });

  it('is locked in the gallery when it was seen before too, since a replay would show the stand-in', () => {
    const p = { ...everythingMet(marked), seenScenes: [...storyIds, adultIds[0]] };
    const e = galleryEntries(marked, p, statsFor(marked, p)).find((x) => x.id === adultIds[0])!;
    expect(e.state).toBe('locked');
    expect(e.conditions.at(-1)).toEqual({ text: STAND_IN_TEXT.missing, met: false });
    expect(playable(marked, adultIds[0])).toBe(false);
    expect(playable(pack, adultIds[0])).toBe(true);
    expect(playable(pack, 'no_such_scene')).toBe(false);
  });

  it('stays done in the chapter list once seen, with the reason last', () => {
    // Arrange
    const story = storyIds.find((id) => Object.values(pack.chapters).some((c) => c.nodes.some((n) => n.ref === id)))!;
    const unloaded = markStandIns(pack, new Map([[story, 'unloaded' as const]]));
    const p = everythingMet(unloaded);

    // Act
    const node = chapterNodes(unloaded, p, statsFor(unloaded, p)).find((n) => n.ref === story)!;

    // Assert
    expect(node.state).toBe('done');
    expect(node.conditions.at(-1)).toEqual({ text: STAND_IN_TEXT.unloaded, met: false });
    expect(doneStandInText(node.conditions)).toBe('완료, 다시 보기는 받은 콘텐츠를 읽으면 열립니다');
    expect(doneStandInText([{ text: '이야기: 제1장 1화 열람', met: false }])).toBeNull();
  });

  it('is locked in the chapter list with the reason, and a fill toward it does not count', () => {
    // Arrange
    const p = everythingMet(marked);

    // Act
    const nodes = chapterNodes(marked, p, statsFor(marked, p)).filter((n) => n.type === 'scene' && adultIds.includes(n.ref));

    // Assert
    expect(nodes.length).toBeGreaterThan(0);
    for (const n of nodes) {
      expect(n.state).toBe('locked');
      expect(n.conditions.at(-1)).toEqual({ text: STAND_IN_TEXT.missing, met: false });
    }
    const char = marked.scenes[adultIds[0]].char!;
    expect(nextAffectionGoal(marked, newProgress(marked), char, NOW)).toBeNull();
  });

  it('is never playable in an event\'s hub: locked with the reason while unseen, done once seen, locked after the event', () => {
    // Arrange: an open event listing two adult scenes, the second seen
    const ev = {
      id: 'ev', title: '시험', opens: '2026-12-01T00:00:00+09:00', closes: '2027-02-01T00:00:00+09:00',
      nodes: [{ id: 'e1', type: 'scene' as const, ref: adultIds[0], requires: [] }, { id: 'e2', type: 'scene' as const, ref: adultIds[1], requires: [] }],
      rewards: [],
    };
    const p = { ...everythingMet(marked), seenScenes: [...storyIds, adultIds[1]] };

    const after = Date.UTC(2027, 1, 20); // past the event's close and its reward days

    // Act
    const nodes = eventNodes(ev, marked, p, NOW, statsFor(marked, p));
    const [plainFirst] = eventNodes(ev, pack, p, NOW, statsFor(pack, p));
    const [, seenAfter] = eventNodes(ev, marked, p, after, statsFor(marked, p));
    const [, plainSeenAfter] = eventNodes(ev, pack, p, after, statsFor(pack, p));

    // Assert
    expect(nodes[0]).toMatchObject({ state: 'locked', playable: false });
    expect(nodes[0].conditions.at(-1)).toEqual({ text: STAND_IN_TEXT.missing, met: false });
    expect(nodes[1]).toMatchObject({ state: 'done', playable: false });
    expect(nextEventNode(nodes)).toBeNull();
    expect(plainFirst).toMatchObject({ state: 'open', playable: true });
    expect(seenAfter).toMatchObject({ state: 'locked', playable: false });
    expect(seenAfter.conditions.at(-1)).toEqual({ text: STAND_IN_TEXT.missing, met: false });
    expect(plainSeenAfter).toMatchObject({ state: 'open', playable: true });
  });

  it('is never the scene 과열 진정 plays', () => {
    const p = everythingMet(marked);
    const char = marked.scenes[adultIds[0]].char!;
    expect(bondScene(pack, p, statsFor(pack, p), char, NOW)).not.toBeNull();
    expect(bondScene(marked, p, statsFor(marked, p), char, NOW)).toBeNull();
  });
});

describe('repairStandIns', () => {
  const marked = markStandIns(pack, new Map(adultIds.map((id) => [id, 'missing' as const])));
  const bonusScene = Object.values(pack.scenes).find((s) => s.kind === 'adult' && s.onComplete.statBonus)!;

  it('takes back a dummy scene seen before: not seen any more, its bonus gone, and marks the save repaired', () => {
    // Arrange
    const seen = completeScene(everythingMet(pack), bonusScene);
    const { char, mods } = bonusScene.onComplete.statBonus!;

    // Act
    const out = repairStandIns(seen, marked, new Set(adultIds));

    // Assert
    expect(out).not.toBeNull();
    expect(out!.seenScenes).not.toContain(bonusScene.id);
    for (const k of Object.keys(mods) as (keyof typeof mods)[]) expect(out!.sceneBonuses[char]?.[k] ?? 0).toBe(0);
    expect(out!.repairs).toEqual([STAND_IN_REPAIR]);
    expect(seen.seenScenes).toContain(bonusScene.id);
  });

  it('marks a save with nothing to take back, once, and then does nothing', () => {
    // Arrange
    const p = everythingMet(pack);

    // Act
    const first = repairStandIns(p, marked, new Set(adultIds));
    const again = repairStandIns(first!, marked, new Set(adultIds));

    // Assert
    expect(first).toEqual({ ...p, repairs: [STAND_IN_REPAIR] });
    expect(again).toBeNull();
  });

  it('never takes back more than the save holds, when the pack now gives another bonus', () => {
    // Arrange: recorded with +1, the pack now says +5
    const { char, mods } = bonusScene.onComplete.statBonus!;
    const k = Object.keys(mods)[0] as keyof typeof mods;
    const seen = { ...completeScene(everythingMet(pack), bonusScene) };
    seen.sceneBonuses = { ...seen.sceneBonuses, [char]: { ...seen.sceneBonuses[char], [k]: 1 } };
    const bigger = structuredClone(marked);
    bigger.scenes[bonusScene.id].onComplete.statBonus = { char, mods: { [k]: 5 } };

    // Act
    const out = repairStandIns(seen, bigger, new Set(adultIds))!;

    // Assert
    expect(out.sceneBonuses[char]?.[k]).toBeUndefined();
  });

  it('takes back a bonus whose stat other scenes also moved, the other way too, and passes over a zero', () => {
    // Arrange: the dummy gives atk +3, spd -1 and def 0; other scenes gave spd +4 and def +5
    const { char } = bonusScene.onComplete.statBonus!;
    const mixed = structuredClone(marked);
    mixed.scenes[bonusScene.id].onComplete.statBonus = { char, mods: { atk: 3, spd: -1, def: 0 } };
    const seen = { ...everythingMet(pack), seenScenes: [...storyIds, bonusScene.id] };
    seen.sceneBonuses = { ...seen.sceneBonuses, [char]: { atk: 3, spd: 3, def: 5 } };

    // Act
    const out = repairStandIns(seen, mixed, new Set(adultIds))!;

    // Assert
    expect(out.sceneBonuses[char]).toEqual({ spd: 4, def: 5 });
  });

  it('takes back the affection a dummy scene gave, never below zero', () => {
    // Arrange
    const withAffection = structuredClone(marked);
    const scene = withAffection.scenes[bonusScene.id];
    scene.onComplete.affection = { char: bonusScene.char!, delta: 3 };
    const seen = completeScene(everythingMet(pack), scene);
    const low = { ...seen, affection: { ...seen.affection, [bonusScene.char!]: 2 } };

    // Act
    const out = repairStandIns(seen, withAffection, new Set(adultIds))!;
    const floor = repairStandIns(low, withAffection, new Set(adultIds))!;

    // Assert
    expect(out.affection[bonusScene.char!]).toBe(seen.affection[bonusScene.char!] - 3);
    expect(floor.affection[bonusScene.char!]).toBe(0);
  });

  it('leaves alone a scene that is only unloaded this boot, and a story scene', () => {
    // Arrange
    const unloaded = markStandIns(pack, new Map([[bonusScene.id, 'unloaded' as const], [storyIds[0], 'unloaded' as const]]));
    const seen = completeScene(everythingMet(pack), bonusScene);

    // Act
    const out = repairStandIns(seen, unloaded, new Set(adultIds));

    // Assert
    expect(out!.seenScenes).toEqual(seen.seenScenes);
    expect(out!.sceneBonuses).toEqual(seen.sceneBonuses);
  });
});

describe('repairOnBoot', () => {
  const marked = markStandIns(pack, new Map(adultIds.map((id) => [id, 'missing' as const])));
  const bonusScene = Object.values(pack.scenes).find((s) => s.kind === 'adult' && s.onComplete.statBonus)!;
  const seen = completeScene(everythingMet(pack), bonusScene);

  it('marks the repair once but preserves views and bonuses when a pack loses a script', () => {
    const fixed = repairOnBoot(seen, marked, { source: 'installed', locked: false });
    expect(fixed!.seenScenes).toContain(bonusScene.id);
    expect(fixed).toEqual({ ...seen, repairs: [STAND_IN_REPAIR] });
    expect(repairOnBoot(fixed!, marked, { source: 'installed', locked: false })).toBeNull();
  });

  it('leaves a locked save alone, and does nothing on a fallback or a local boot', () => {
    expect(repairOnBoot(seen, marked, { source: 'installed', locked: true })).toBeNull();
    expect(repairOnBoot(seen, marked, { source: 'fallback', locked: false })).toBeNull();
    expect(repairOnBoot(seen, marked, { source: 'local', locked: false })).toBeNull();
  });
});
