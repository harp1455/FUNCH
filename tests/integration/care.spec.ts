// Playwright @care (spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md): the greeting when
// the game opens (§1), 히트 (save field fatigue) and 과열 after a hunt and in the lobby (§2), the care room's 과열 진정
// (§3), the menu popup every top band opens (§4), 무진's rampage hunt going on to his join (§5) and
// two speakers side by side on the story stage (§6). Every number the checks expect comes from
// data/. Real time (helpers in game.ts, drivers in play.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, bootCard, expectInsideSafe, open, seed, seedPack, seedSave, state as stateOf, tap, tapCard, type Rect } from './game';
import { mdScript } from './mdScripts';
import { advanceTo, complete, depart, next, passGreeting, playToResult, settle, skipThroughChoices, story, type HuntDef } from './play';
import { helpFits, helpOpen, type Screen, type Screens } from './screens';

const read = <T>(path: string): T => JSON.parse(readFileSync(resolve(path), 'utf8')) as T;
const config = read<Record<'overheatAt' | 'overheatAffection' | 'careMax' | 'heatWarm', { value: number }>>('data/config.json');
const theme = read<{ sizes: { touchMin: number }; motion: Record<'rewardReveal' | 'bondReward', { ms: number }> }>('data/theme.json');
const careActions = read<{ actions: { id: string; affection: number }[] }>('data/care_actions.json').actions;
const runs = read<Record<string, HuntDef & { next?: { scene: string } }>>('data/base/runs.json');
const scenes = read<Record<string, {
  kind: string; char?: string; requires: { kind: string; char?: string; stat?: string; gte?: number }[];
  onComplete: { statBonus?: { char: string; mods: Record<string, number> } };
}>>('data/base/scenes.json');
const characters = read<Record<string, { name: string; base: Record<string, number> }>>('data/base/characters.json');
/** The care room's note for an overheated member (CareScene refresh): his name with its topic particle (core/format.ts josa). */
const hotNote = (topic: string): string => `${topic} 과열 상태입니다. 진정시키기 전에는 출격할 수 없습니다.\n과열 진정은 케어 기회를 쓰지 않습니다.`;
const upgrades = read<{ stat: string; perLevel: number }[]>('data/base/upgrades.json');
const OVERHEAT = config.overheatAt.value;
/** The affection a 과열 진정 adds. */
const CALM = config.overheatAffection.value;
/** The stories a save has seen once it has watched 「첫 과열」, the first hunt's closing story (taeho_adult_1 waits on it). */
const PAST_FIRSTHEAT = ['prologue_world', 'ch1_intro', 'ch1_amp', 'ch1_firstheat'];
/** …and 강태호 · 1단계 too: his next scene (2단계) waits on the next hunt, attack and affection. */
const PAST_TAEHO_1 = [...PAST_FIRSTHEAT, 'taeho_adult_1'];
/** 강태호 · 1단계's first-view bonus, as a save that has seen it holds it. */
const TAEHO_1_BONUS = scenes.taeho_adult_1.onComplete.statBonus!;
/** The base pack's gallery cards for a roster: its members' adult scenes (core/gallery.ts onRoster). */
const cardsOf = (roster: readonly string[]): number =>
  Object.values(scenes).filter(x => x.kind === 'adult' && x.char !== undefined && roster.includes(x.char)).length;

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
/** A line of a pool as the game shows it: the player's name in place of {{user}}. */
const shown = (id: string, name = '한결'): string[] => mdScript(id).map(l => l.text.replaceAll('{{user}}', name));

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@care the title opens on a roster member\'s greeting, then the lobby', async ({ page }) => {
  await seed(page, seedSave({ seenScenes: ['prologue_world', 'ch1_intro'], party: ['taeho', 'ijun'] }));
  const errors = await open(page);
  const s = await arrive(page, 'Title');
  await tap(page, s.title!.targets.start);
  const g = (await arrive(page, 'Greet')).greet!;
  expect(['taeho', 'ijun']).toContain(g.char);
  expect(shown(`greet_${g.char}`)).toContain(g.text);
  expect(g.speaker).toBe(mdScript(`greet_${g.char}`)[0].speaker);
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/care-greeting.png` });
  await passGreeting(page);
  const l = (await arrive(page, 'Lobby')).lobby!;
  expect(l.featured.id).toBe(g.char); // the one who greeted stands in the lobby
  expect(errors).toEqual([]);
});

test('@care the lobby menu opens: a speed setting holds after a reload, help opens, 닫기 closes', async ({ page }) => {
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.menu.rect);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('menu');
  await settle(page);
  let m = (await state(page)).lobby!.gameMenu!;
  expect(m['textSpeed-normal'].selected).toBe(true);
  expect(m.action).toBeDefined(); // 타이틀로
  // Every settings row is in view, top to bottom, left of the column with 도움말 and the action (통합 할 일 5).
  const rows = ['textSpeed-slow', 'autoSpeed-slow', 'block-tap', 'lockedPreview-on'];
  rows.forEach((k, i) => {
    expect(m[k], k).toBeDefined();
    if (i > 0) expect(m[k].rect.y, k).toBeGreaterThan(m[rows[i - 1]].rect.y);
  });
  for (const k of ['textSpeed-fast', 'autoSpeed-fast', 'block-auto', 'lockedPreview-off']) expect(m[k].rect.x + m[k].rect.w, k).toBeLessThan(m.help.rect.x);
  expect(m.action.rect.y).toBeGreaterThan(m.help.rect.y + m.help.rect.h);
  expect(m['lockedPreview-on'].selected).toBe(true); // 잠긴 장면 예고 보이기 by default
  await tap(page, m['textSpeed-fast'].rect);
  await expect.poll(async () => (await state(page)).lobby!.gameMenu!['textSpeed-fast'].selected).toBe(true);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/care-menu.png` });
  await tap(page, m.help.rect);
  await expect.poll(async () => helpOpen((await state(page)).lobby!.gameMenu!)).toBe(true);
  await settle(page);
  // the help's text (열기, 히트, 과열, 케어, 결속 장면; 2026-12-26 world rules) ends inside its box
  expect(helpFits((await state(page)).lobby!.gameMenu!)).toBe(true);
  await page.screenshot({ path: `${EVIDENCE}/care-menu-help.png` });
  await tap(page, (await state(page)).lobby!.gameMenu!.helpClose.rect);
  await expect.poll(async () => helpOpen((await state(page)).lobby!.gameMenu!)).toBe(false);

  await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('funch.settings') ?? '{}').textSpeed)).toBe('fast');
  await page.reload();
  s = await arrive(page, 'Lobby');
  expect(s.lobby!.modal).toBeNull();
  await tap(page, s.lobby!.buttons.menu.rect);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('menu');
  await settle(page);
  m = (await state(page)).lobby!.gameMenu!;
  expect(m['textSpeed-fast'].selected).toBe(true);
  await tap(page, m.close.rect);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBeNull();
  expect(errors).toEqual([]);
});

// Review 2026-12-22 (Opus 5.6): the scene keeps its event listeners over a restart, so the lobby
// opened a second time still renamed the band of the first, whose texts were gone: an error, and
// the member never changed.
test('@care back from the care room, a team chip still brings that member to the front', async ({ page }) => {
  await seed(page, seedSave({ party: ['taeho', 'ijun'], seenScenes: ['prologue_world', 'ch1_intro'] }));
  const errors = await open(page, 'scene=Lobby');
  await tap(page, (await arrive(page, 'Lobby')).lobby!.buttons.care.rect);
  await settle(page);
  await tap(page, (await arrive(page, 'Care')).care!.back.rect);
  await settle(page);
  const lobby = (await arrive(page, 'Lobby')).lobby!;
  const other = lobby.team.find(c => c.id !== lobby.featured.id)!;
  await tap(page, other.rect);
  await expect.poll(async () => (await state(page)).lobby?.featured.id).toBe(other.id);
  expect(errors).toEqual([]);
});

test('@care with everyone overheated the lobby still leads to the next story; 과열 진정 calms him with his calm line when no new scene waits', async ({ page }) => {
  // An older save: the first hunt won before its intro 「첫 출동」 existed, 「첫 과열」 not seen yet (so
  // taeho_adult_1 still waits and 과열 진정 has no scene to play or offer again).
  await seed(page, seedSave({
    party: ['taeho', 'ijun'], questsDone: ['q_ch1_hunt1'], seenScenes: ['prologue_world', 'ch1_intro'],
    fatigue: { taeho: OVERHEAT, ijun: OVERHEAT }, careLeft: 1,
  }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.overheated).toBe(true);
  // The next step is 「첫 출동」, the story it never saw: a story needs nobody, so the primary leads
  // there although every member is overheated (spec 2026-12-26-chapter-advance-design §1). A hunt's
  // primary is 먼저 진정 then while a member it fixes is overheated, else off with 전원 과열 and on
  // again after a calm: chapter.spec.ts.
  const story = { kind: 'scene', ref: 'ch1_amp', replay: false };
  expect(s.lobby!.buttons.sortie).toMatchObject({ label: '이야기', enabled: true, step: story });
  expect(s.lobby!.buttons.care.caption).toBe('과열 2명 · 진정 필요');
  expect(s.lobby!.team.map(c => [c.id, c.overheated])).toEqual([['taeho', true], ['ijun', true]]);
  // the name band's bar and both chips' bars are in danger, as in the care room (core heatLevel)
  expect(s.lobby!.heatTone).toBe('danger');
  expect(s.lobby!.team.map(c => c.tone)).toEqual(['danger', 'danger']);
  await settle(page);
  await page.screenshot({ path: `${EVIDENCE}/care-lobby-overheated.png` });

  await tap(page, s.lobby!.buttons.care.rect);
  s = await arrive(page, 'Care');
  expect(s.care!.selected).toBe('taeho');
  expect(s.care!.calm).toMatchObject({ visible: true, enabled: true });
  for (const a of Object.values(s.care!.actions)) expect(a.visible).toBe(false);
  expect(s.care!.heatState).toBe('과열');
  // the status panel's 히트 bar is in danger, as his member card's is
  expect(s.care!.heatTone).toBe('danger');
  expect(s.care!.members.find(m => m.id === 'taeho')!.tone).toBe('danger');
  // the note names him with the particle his name takes (강태호는), not a literal 은(는)
  expect(s.care!.note).toBe(hotNote(`${characters.taeho.name}는`));
  await settle(page);
  await page.screenshot({ path: `${EVIDENCE}/care-overheated.png` });
  // taeho_adult_1 still waits on 「첫 과열」: no scene is played, his calm line shows instead.
  await tap(page, s.care!.calm.rect);
  await expect.poll(async () => (await state(page)).care?.answer?.text).toBeTruthy();
  s = await state(page);
  expect(shown('calm_taeho')).toContain(s.care!.answer!.text);
  expect(s.progress).toMatchObject({ fatigue: { taeho: 0 }, affection: { taeho: config.overheatAffection.value }, careLeft: 1 });
  await tap(page, s.care!.answer!.dialogue);
  await expect.poll(async () => {
    const c = (await state(page)).care!;
    if (c.answer) await tap(page, c.answer.dialogue);
    return c.answer === null;
  }, { intervals: [300] }).toBe(true);
  s = await state(page);
  expect(s.care!.calm.visible).toBe(false);
  expect(s.care!.actions.talk.enabled).toBe(true);
  expect(s.care!.heatState).toBe('안정');

  await tap(page, s.care!.back.rect);
  s = await arrive(page, 'Lobby');
  // One calmed, one still overheated: the tile and the team row say so; the primary still leads to the story.
  expect(s.lobby!.overheated).toBe(false);
  expect(s.lobby!.buttons.care.caption).toBe('과열 1명 · 진정 필요');
  expect(s.lobby!.team.map(c => [c.id, c.overheated])).toEqual([['taeho', false], ['ijun', true]]);
  expect(s.lobby!.buttons.sortie).toMatchObject({ label: '이야기', enabled: true, step: story });
  expect(errors).toEqual([]);
});

test('@care 과열 진정 plays his newly unlocked bond scene and comes back to the care room', async ({ page }) => {
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: PAST_FIRSTHEAT, fatigue: { taeho: OVERHEAT } }));
  const errors = await open(page, 'scene=Care');
  let s = await arrive(page, 'Care');
  expect(s.care!.selected).toBe('taeho');
  await tap(page, s.care!.calm.rect);
  const st = (await arrive(page, 'Story')).story!;
  expect(st).toMatchObject({ sceneId: 'taeho_adult_1', kind: 'adult', replay: false });
  await complete(page);
  while (!(await next(page)).done) { /* the dummy lines */ }
  s = await arrive(page, 'Care');
  expect(s.care!.selected).toBe('taeho');
  expect(s.progress!.seenScenes).toContain('taeho_adult_1');
  expect(s.progress!.fatigue.taeho).toBe(0);
  expect(errors).toEqual([]);
});

test('@care 과열 진정 saves with the scene\'s end: leaving it midway leaves him overheated and the scene unseen', async ({ page }) => {
  // Arrange: 이준's first scene, with 「첫 과열」 seen and its attack met by 강화; the calm's own
  // affection is what meets its affection condition (the scene is picked with the calm counted).
  const SCENE = 'ijun_adult_1', IJUN = 'ijun';
  const need = scenes[SCENE].requires.find(r => r.kind === 'affection' && r.char === IJUN)!.gte!;
  const atk = scenes[SCENE].requires.find(r => r.kind === 'stat' && r.char === IJUN)!;
  const ups = Math.ceil((atk.gte! - characters[IJUN].base[atk.stat!]) / upgrades.find(u => u.stat === atk.stat)!.perLevel);
  const before = need - config.overheatAffection.value;
  expect(before).toBeGreaterThanOrEqual(0);
  await seed(page, seedSave({
    party: ['taeho', IJUN], questsDone: ['q_ch1_hunt1'], seenScenes: [...PAST_FIRSTHEAT, 'taeho_adult_1'],
    affection: { [IJUN]: before }, fatigue: { [IJUN]: OVERHEAT }, upgradeLevels: { [IJUN]: { [atk.stat!]: ups } },
  }));
  const errors = await open(page, 'scene=Care');
  let s = await arrive(page, 'Care');
  await tap(page, s.care!.members.find(m => m.id === IJUN)!.rect);
  await expect.poll(async () => (await state(page)).care!.selected).toBe(IJUN);
  // his name ends in a final consonant: 백이준은
  expect((await state(page)).care!.note).toBe(hotNote(`${characters[IJUN].name}은`));

  // Act: calm him, then leave the scene from the menu before its end.
  await tap(page, (await state(page)).care!.calm.rect);
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: SCENE, calm: IJUN, replay: false, standIn: null });
  expect(s.progress).toMatchObject({ fatigue: { [IJUN]: OVERHEAT }, affection: { [IJUN]: before } });
  await tap(page, s.story!.targets.menu.rect);
  await expect.poll(async () => (await state(page)).story?.gameMenu?.action).toBeTruthy();
  await tap(page, (await state(page)).story!.gameMenu!.action.rect);
  s = await arrive(page, 'Care');

  // Assert: nothing was saved; calming again and watching to the end saves both at once.
  expect(s.care!.selected).toBe(IJUN);
  expect(s.progress).toMatchObject({ fatigue: { [IJUN]: OVERHEAT }, affection: { [IJUN]: before } });
  expect(s.progress!.seenScenes).not.toContain(SCENE);
  expect(s.care!.calm).toMatchObject({ visible: true, enabled: true });
  await tap(page, s.care!.calm.rect);
  await arrive(page, 'Story');
  await complete(page);
  while (!(await next(page)).done) { /* the dummy lines */ }
  s = await arrive(page, 'Care');
  expect(s.progress).toMatchObject({ fatigue: { [IJUN]: 0 }, affection: { [IJUN]: need } });
  expect(s.progress!.seenScenes).toContain(SCENE);
  expect(errors).toEqual([]);
});

test('@care with a content server but no adult pack, his dummy scene stays locked and is never recorded (critique 새1)', async ({ page }) => {
  // Arrange: a server the game cannot reach yet, so it boots with the base pack (its adult scripts are dummies).
  await page.addInitScript(() => {
    window.__funchContent = { baseUrl: 'https://content.test/live', fetchBytes: async () => { throw new Error('offline'); } };
  });
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: PAST_FIRSTHEAT, fatigue: { taeho: OVERHEAT } }));
  const errors = await open(page, 'scene=Lobby');
  // Nothing is installed and the server does not answer: the first-run screen says so, and 나중에 goes on.
  await bootCard(page, 'content', 'offline');
  await tapCard(page, 'first-later');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.nodes.find(n => n.ref === 'taeho_adult_1')).toMatchObject({ state: 'locked', missing: ['콘텐츠를 받으면 열립니다'] });
  expect(s.lobby!.buttons.gallery.isNew).toBeFalsy();

  // Act: 과열 진정 finds no scene to play.
  await tap(page, s.lobby!.buttons.care.rect);
  s = await arrive(page, 'Care');
  await tap(page, s.care!.calm.rect);
  await expect.poll(async () => (await state(page)).care?.answer?.text).toBeTruthy();

  // Assert: he is calm with his line, and the dummy scene was neither played nor recorded.
  s = await state(page);
  expect(shown('calm_taeho')).toContain(s.care!.answer!.text);
  expect(s.progress!.fatigue.taeho).toBe(0);
  expect(s.progress!.seenScenes).not.toContain('taeho_adult_1');
  expect(errors).toEqual([]);
});

test('@care 무진: his rampage hunt tires the party, the result goes on to his join, and he joins the roster', async ({ page }) => {
  test.setTimeout(300_000);
  const HUNT = runs.ch1_mujin;
  await seed(page, seedSave({
    // Up to his story, through the bridge scenes, so the lobby's primary goes to his hunt.
    party: ['taeho', 'ijun'], questsDone: ['q_ch1_hunt1'], seenScenes: [...PAST_FIRSTHEAT, 'ch1_mujin'],
    exp: { taeho: 420, ijun: 420 }, // level 5: AUTO without 막기 is sure to win this hunt
  }));
  const errors = await open(page, 'scene=Lobby&seed=1');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.nodes.find(n => n.id === 'n8')).toMatchObject({ ref: 'ch1_mujin', state: 'open' });
  expect(s.lobby!.nodes.find(n => n.id === 'n9')).toMatchObject({ ref: 'ch1_mujin_join', state: 'locked' });
  expect(s.lobby!.buttons.gallery.total).toBe(cardsOf(['taeho', 'ijun'])); // 회상 has no card of his before he joins
  await depart(page);
  await playToResult(page, HUNT);
  s = await state(page);
  const r = s.result!;
  expect(r.outcome).toBe('won');
  expect(r.story).toBe(HUNT.next!.scene);
  expect(r.cta.label).toBe('이야기 계속');
  for (const id of ['taeho', 'ijun']) {
    expect(r.fatigue[id].gain, id).toBeGreaterThan(0);
    expect(r.fatigue[id].now, id).toBe(s.progress!.fatigue[id]);
  }
  await settle(page);
  await page.screenshot({ path: `${EVIDENCE}/care-mujin-result.png` });

  await tap(page, r.cta.rect);
  const st = (await arrive(page, 'Story')).story!;
  expect(st).toMatchObject({ sceneId: 'ch1_mujin_join', from: 'Lobby', replay: false });
  await skipThroughChoices(page, 'ch1_mujin_join');
  s = await arrive(page, 'Lobby');
  expect(s.progress!.flags).toContain('join_mujin');
  expect(s.progress!.roster).toContain('mujin');
  expect(s.progress!.questsDone).toContain('q_ch1_mujin');
  expect(s.lobby!.nodes.find(n => n.id === 'n9')!.state).toBe('done');
  expect(s.lobby!.team.map(c => c.id)).toContain('mujin');
  expect(s.lobby!.buttons.gallery.total).toBe(cardsOf(['taeho', 'ijun', 'mujin'])); // …and his cards count once he has
  expect(errors).toEqual([]);
});

test('@care the story stage stands two speakers left and right and dims the one not speaking', async ({ page }) => {
  test.setTimeout(150_000); // every line types itself out in real time
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'] }));
  const errors = await open(page, 'scene=Story&script=ch1_mujin');
  await arrive(page, 'Story');
  const lines = mdScript('ch1_mujin');
  // The first line where 태호 and 이준 both stand (the [등장: 태호, 이준] line) and the one after it.
  const both = lines.findIndex(l => (l.portrait ?? []).some(p => p.char === 'ijun') && (l.portrait ?? []).some(p => p.char === 'taeho'));
  expect(both).toBeGreaterThan(0);
  let v = await advanceTo(page, both).then(() => complete(page));
  // On stage: 무진 (since the start), 태호 and 이준, three across; only the speaker is lit.
  expect(v.stage.portraits.map(p => [p.char, p.pos])).toEqual([['mujin', 'left'], ['taeho', 'center'], ['ijun', 'right']]);
  expect(v.stage.portraits.filter(p => p.lit).map(p => p.char)).toEqual([lines[both].speaker === '이준' ? 'ijun' : 'taeho']);
  await settle(page);
  await page.screenshot({ path: `${EVIDENCE}/care-stage-three.png` });
  // After [퇴장: 이준] two stand, left and right.
  const two = lines.findIndex((l, i) => i > both && (l.exit ?? []).includes('ijun'));
  v = await advanceTo(page, two).then(() => complete(page));
  expect(v.stage.portraits.map(p => [p.char, p.pos])).toEqual([['mujin', 'left'], ['taeho', 'right']]);
  await settle(page);
  await page.screenshot({ path: `${EVIDENCE}/care-stage-two.png` });
  expect(errors).toEqual([]);
});

// --- 통합 할 일 5: 과열 진정 다시 보기, the next 결속 장면 in the status panel ---------------------------

/**
 * A test-only pack (seedPack): a long 결속 장면 of 강태호's, plain dummy lines, so that 빨리 보기's skip
 * has a while to run. Nothing of it is in data/.
 */
const LONG = 'test_calm_long';
const longPack = {
  id: 'test_calm', version: '0.1.3',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [],
  scenes: { [LONG]: { id: LONG, kind: 'adult', char: 'taeho', stage: 9, requires: [], script: LONG, onComplete: {} } },
  scripts: { [LONG]: Array.from({ length: 40 }, (_, i) => ({ text: `[빨리 보기 시험 ${i}]` })) },
};

/** Taps 과열 진정 and waits until its choice is up and settled; returns what it shows. */
async function openCalmChoice(page: Page): Promise<NonNullable<NonNullable<Screens['care']>['calmChoice']>> {
  await tap(page, (await state(page)).care!.calm.rect);
  await expect.poll(async () => (await state(page)).care?.calmChoice ?? null).not.toBeNull();
  await settle(page);
  return (await state(page)).care!.calmChoice!;
}

/** Every rect is at least the touch minimum each way. */
const expectTouchable = (...rects: Rect[]): void => {
  for (const r of rects) {
    expect(r.w).toBeGreaterThanOrEqual(theme.sizes.touchMin);
    expect(r.h).toBeGreaterThanOrEqual(theme.sizes.touchMin);
  }
};

/** Plays the story that is up through its lines, then waits for its end. */
async function playThrough(page: Page): Promise<void> {
  await complete(page);
  while (!(await next(page)).done) { /* the dummy lines */ }
}

test('@care 과열 진정 with a seen scene and no new one asks how; 닫기 does nothing, 스킵하기 calms him at once', async ({ page }) => {
  // Arrange: 강태호 has seen 1단계, 2단계 is still locked, and he is overheated.
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: PAST_TAEHO_1, fatigue: { taeho: OVERHEAT }, affection: { taeho: 4 } }));
  const errors = await open(page, 'scene=Care');
  await arrive(page, 'Care');

  // Act: 과열 진정 opens the choice, with his one seen scene and no chips.
  let c = await openCalmChoice(page);

  // Assert
  expect(c.scenes).toEqual([{ id: 'taeho_adult_1', title: '강태호 · 1단계', rect: null, selected: true }]);
  expect(c.picked).toBe('taeho_adult_1');
  expect(c.note).toBe(`어느 쪽을 골라도 히트를 풀어 줘요. 히트 0, 호감도 +${CALM}`);
  expect([c.replay.enabled, c.fast.enabled, c.skip.enabled]).toEqual([true, true, true]);
  expectTouchable(c.replay.rect, c.fast.rect, c.skip.rect, c.close!.rect);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/care-calm-choice-one.png` });

  // 닫기: nothing is saved, and he is still overheated.
  await tap(page, c.close!.rect);
  await expect.poll(async () => (await state(page)).care!.calmChoice).toBeNull();
  let s = await state(page);
  expect(s.progress).toMatchObject({ fatigue: { taeho: OVERHEAT }, affection: { taeho: 4 } });
  expect(s.care!.calm).toMatchObject({ visible: true, enabled: true });
  expect(s.care!.answer).toBeNull();

  // 스킵하기: the calm at once, with his calm line; no scene is played or recorded.
  c = await openCalmChoice(page);
  await tap(page, c.skip.rect);
  await expect.poll(async () => (await state(page)).care?.answer?.text).toBeTruthy();
  s = await state(page);
  expect(s.scene).toBe('Care');
  expect(shown('calm_taeho')).toContain(s.care!.answer!.text);
  expect(s.progress).toMatchObject({ fatigue: { taeho: 0 }, affection: { taeho: 4 + CALM } });
  expect(s.progress!.seenScenes).toEqual(PAST_TAEHO_1);
  await expect.poll(async () => (await state(page)).care!.calmChoice).toBeNull();
  expect(errors).toEqual([]);
});

test('@care 다시 보기 plays his seen scene again as a replay, and its end saves the calm and says so', async ({ page }) => {
  await seed(page, seedSave({
    questsDone: ['q_ch1_hunt1'], seenScenes: PAST_TAEHO_1, sceneBonuses: { taeho: TAEHO_1_BONUS.mods },
    fatigue: { taeho: OVERHEAT }, affection: { taeho: 4 },
  }));
  const errors = await open(page, 'scene=Care');
  await arrive(page, 'Care');
  const c = await openCalmChoice(page);

  // Act: 다시 보기.
  await tap(page, c.replay.rect);
  let s = await arrive(page, 'Story');

  // Assert: the scene again, calming him at its end; nothing is saved before it.
  expect(s.story).toMatchObject({ sceneId: 'taeho_adult_1', from: 'Care', calm: 'taeho', replay: true, fast: false, skip: false });
  expect(s.progress!.fatigue.taeho).toBe(OVERHEAT);
  await playThrough(page);
  const r = (await story(page)).reward!;
  expect(r).toMatchObject({ title: '강태호 · 1단계', gains: [], calm: `히트 0, 호감도 +${CALM}` });
  expect(r.next).toMatch(/^다음 결속: 강태호 · 2단계, 조건 \d+\/\d+$/);
  await page.waitForTimeout(theme.motion.rewardReveal.ms);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/story-bond-reward-calm.png` });
  s = await arrive(page, 'Care');
  expect(s.care!.selected).toBe('taeho');
  expect(s.progress).toMatchObject({ fatigue: { taeho: 0 }, affection: { taeho: 4 + CALM }, sceneBonuses: { taeho: TAEHO_1_BONUS.mods } });
  expect(s.progress!.seenScenes).toEqual(PAST_TAEHO_1);
  expect(errors).toEqual([]);
});

test('@care 빨리 보기 with two seen scenes: chips pick the one seen last first, and the scene opens with skip on', async ({ page }) => {
  // Arrange: a long test scene of his, seen after 1단계.
  await seedPack(page, longPack);
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: [...PAST_TAEHO_1, LONG], fatigue: { taeho: OVERHEAT } }));
  const errors = await open(page, 'scene=Care');
  await arrive(page, 'Care');

  // Act: the choice, a chip a scene.
  let c = await openCalmChoice(page);

  // Assert: the one seen last is picked first; a chip picks the other.
  expect(c.scenes.map(x => [x.id, x.title, x.selected])).toEqual([[LONG, '강태호 · 9단계', true], ['taeho_adult_1', '강태호 · 1단계', false]]);
  for (const x of c.scenes) expectTouchable(x.rect!);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/care-calm-choice.png` });
  await tap(page, c.scenes[1].rect!);
  await expect.poll(async () => (await state(page)).care!.calmChoice!.picked).toBe('taeho_adult_1');
  await tap(page, c.scenes[0].rect!);
  await expect.poll(async () => (await state(page)).care!.calmChoice!.picked).toBe(LONG);
  c = (await state(page)).care!.calmChoice!;

  // 빨리 보기: the scene opens with skip on, which runs to its last page and stops there.
  await tap(page, c.fast.rect);
  let s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: LONG, from: 'Care', calm: 'taeho', replay: true, fast: true, skip: true });
  const last = longPack.scripts[LONG].length - 1;
  await expect.poll(async () => { const v = await story(page); return [v.line, v.skip]; }, { timeout: 15_000 }).toEqual([last, false]);
  expect((await next(page)).done).toBe(true);
  expect((await story(page)).reward).toMatchObject({ gains: [], calm: `히트 0, 호감도 +${CALM}` });
  s = await arrive(page, 'Care');
  expect(s.progress).toMatchObject({ fatigue: { taeho: 0 }, affection: { taeho: CALM } });
  expect(s.progress!.seenScenes).toEqual([...PAST_TAEHO_1, LONG]);
  expect(errors).toEqual([]);
});

test('@care the status panel names his next 결속 장면 over every condition: after 1단계, 2단계 and its unmet attack (critique 새4)', async ({ page }) => {
  // Arrange: 2단계's affection met, so an affection-only bar would read full; its hunt and attack are not.
  // Some 히트 below heatWarm's share, so both his bars show 안정's colour.
  const S2 = scenes.taeho_adult_2;
  const aff = S2.requires.find(r => r.kind === 'affection')!.gte!;
  const atk = S2.requires.find(r => r.kind === 'stat')!;
  const have = characters.taeho.base[atk.stat!] + (TAEHO_1_BONUS.mods[atk.stat!] ?? 0);
  const calmHeat = Math.floor(OVERHEAT * config.heatWarm.value / 2);
  await seed(page, seedSave({
    questsDone: ['q_ch1_hunt1'], seenScenes: PAST_TAEHO_1, sceneBonuses: { taeho: TAEHO_1_BONUS.mods }, affection: { taeho: aff }, fatigue: { taeho: calmHeat },
  }));
  const errors = await open(page, 'scene=Care');

  // Act
  const s = await arrive(page, 'Care');

  // Assert: 안정 with some 히트, the panel's bar in his card bar's colour (accent2, not 달아오름's accent).
  expect(calmHeat).toBeGreaterThan(0);
  expect(s.care!.heatState).toBe('안정');
  expect(s.care!.heatTone).toBe('accent2');
  expect(s.care!.members.find(m => m.id === 'taeho')).toMatchObject({ fatigue: calmHeat, tone: 'accent2' });

  // Assert: 2단계 with two of its four conditions met, not a full bar, and the attack among the missing.
  const b = s.care!.bond!;
  expect(b).toMatchObject({ sceneId: 'taeho_adult_2', title: '강태호 · 2단계', ready: false, met: 2, total: S2.requires.length });
  expect(b.ratio).toBeGreaterThan(0);
  expect(b.ratio).toBeLessThan(1);
  expect(b.missing).toHaveLength(2);
  expect(b.missing).toContain(`강태호 공격력 ${atk.gte} 이상 (현재 ${have})`);
  expect(s.care!.play.visible).toBe(false);
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/care-bond.png` });
  expect(errors).toEqual([]);
});

test('@care 지금 보기 plays his ready 결속 장면; the reward panel names its gain and the 히트 it released, a tap goes on, and the story comes back here', async ({ page }) => {
  // Arrange: 1단계 is open and unseen, and he is not overheated but 달아오름 (at heatWarm's share of overheatAt).
  const warm = Math.ceil(OVERHEAT * config.heatWarm.value);
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: PAST_FIRSTHEAT, fatigue: { taeho: warm } }));
  const errors = await open(page, 'scene=Care');
  let s = await arrive(page, 'Care');
  expect(s.care!.heatState).toBe('달아오름');
  expect(s.care!.heatTone).toBe('accent');
  expect(s.care!.members.find(m => m.id === 'taeho')).toMatchObject({ fatigue: warm, overheated: false, tone: 'accent' });
  expect(s.care!.bond).toMatchObject({ sceneId: 'taeho_adult_1', ready: true, missing: [] });
  expect(s.care!.play).toMatchObject({ visible: true, enabled: true });
  expectTouchable(s.care!.play.rect);
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/care-bond-ready.png` });

  // Act: 지금 보기, then the scene to its end.
  await tap(page, s.care!.play.rect);
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: 'taeho_adult_1', from: 'Care', calm: null, replay: false, fast: false });
  await playThrough(page);

  // Assert: the first view's gain and his next goal; a tap (after skipGuard) goes on before the panel would.
  const bonus = TAEHO_1_BONUS;
  const r = (await story(page)).reward!;
  // the first full view released his 히트 (no 과열 진정, so no calm row and no calm affection)
  expect(r).toMatchObject({ title: '강태호 · 1단계', gains: [`강태호 공격력 +${bonus.mods.atk}`, '강태호 히트 0'], calm: null });
  expect(r.next).toBe(`다음 결속: 강태호 · 2단계, 조건 1/${scenes.taeho_adult_2.requires.length}`);
  const shownAt = Date.now();
  await page.waitForTimeout(400);
  await tap(page, r.rect);
  await expect.poll(async () => { const v = await state(page); return v.scene === 'Care' && v.care?.ready === true; }, { intervals: [100], timeout: 10_000 }).toBe(true);
  expect(Date.now() - shownAt).toBeLessThan(theme.motion.rewardReveal.ms + theme.motion.bondReward.ms);
  s = await state(page);
  expect(s.care!.selected).toBe('taeho');
  expect(s.progress!.seenScenes).toEqual(PAST_TAEHO_1);
  expect(s.progress!.sceneBonuses).toEqual({ taeho: bonus.mods });
  expect(s.progress!.fatigue.taeho).toBe(0);
  expect(s.progress!.affection.taeho ?? 0).toBe(0);
  expect(s.care!.heatState).toBe('안정');
  expect(s.care!.heatTone).toBe('accent2');
  expect(s.care!.bond).toMatchObject({ sceneId: 'taeho_adult_2', ready: false });
  expect(errors).toEqual([]);
});

test('@care a care action that opens his scene flashes the bond block and pops a note, with no popup in the way', async ({ page }) => {
  // Arrange: 이준's first scene waits only on affection, one 상담 short; his attack is met by 강화.
  const SCENE = 'ijun_adult_1', IJUN = 'ijun', TALK = careActions.find(a => a.id === 'talk')!;
  const need = scenes[SCENE].requires.find(r => r.kind === 'affection' && r.char === IJUN)!.gte!;
  const atk = scenes[SCENE].requires.find(r => r.kind === 'stat' && r.char === IJUN)!;
  const ups = Math.ceil((atk.gte! - characters[IJUN].base[atk.stat!]) / upgrades.find(u => u.stat === atk.stat)!.perLevel);
  await seed(page, seedSave({
    party: ['taeho', IJUN], questsDone: ['q_ch1_hunt1'], seenScenes: PAST_TAEHO_1,
    affection: { [IJUN]: need - TALK.affection }, upgradeLevels: { [IJUN]: { [atk.stat!]: ups } },
  }));
  const errors = await open(page, 'scene=Care');
  let s = await arrive(page, 'Care');
  await tap(page, s.care!.members.find(m => m.id === IJUN)!.rect);
  await expect.poll(async () => (await state(page)).care!.selected).toBe(IJUN);
  s = await state(page);
  expect(s.care!.bond).toMatchObject({ sceneId: SCENE, ready: false, missing: [`백이준 호감도 ${need} 이상 (현재 ${need - TALK.affection})`] });
  expect(s.care!.flashes).toBe(0);

  // Act: one 상담.
  await tap(page, s.care!.actions.talk.rect);
  await expect.poll(async () => (await state(page)).care?.answer).not.toBeNull();

  // Assert: the block flashed and the pop says so, over his answer; the scene is ready to play.
  s = await state(page);
  expect(s.care).toMatchObject({ opened: [SCENE], flashes: 1, toast: ['새 결속 장면이 열렸어요'] });
  expect(s.care!.bond).toMatchObject({ sceneId: SCENE, ready: true, missing: [] });
  await page.waitForTimeout(theme.motion.rewardReveal.ms);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/care-bond-opened.png` });
  await expect.poll(async () => {
    const c = (await state(page)).care!;
    if (c.answer) await tap(page, c.answer.dialogue);
    return c.answer === null;
  }, { intervals: [300] }).toBe(true);
  s = await state(page);
  expect(s.care!.play).toMatchObject({ visible: true, enabled: true });
  // Nothing is in the way: 뒤로 goes back at once.
  await tap(page, s.care!.back.rect);
  await arrive(page, 'Lobby');
  expect(errors).toEqual([]);
});
