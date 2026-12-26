// Playwright @care (spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md): the greeting when
// the game opens (§1), 피로도 and 과열 after a hunt and in the lobby (§2), the care room's 과열 진정
// (§3), the menu popup every top band opens (§4), 무진's rampage hunt going on to his join (§5) and
// two speakers side by side on the story stage (§6). Every number the checks expect comes from
// data/. Real time (helpers in game.ts, drivers in play.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, bootCard, expectInsideSafe, open, seed, seedSave, state as stateOf, tap, tapCard } from './game';
import { mdScript } from './mdScripts';
import { advanceTo, complete, depart, next, passGreeting, playToResult, settle, skipThroughChoices, type HuntDef } from './play';
import { helpOpen, type Screen, type Screens } from './screens';

const read = <T>(path: string): T => JSON.parse(readFileSync(resolve(path), 'utf8')) as T;
const config = read<Record<'overheatAt' | 'overheatAffection' | 'careMax', { value: number }>>('data/config.json');
const runs = read<Record<string, HuntDef & { next?: { scene: string } }>>('data/base/runs.json');
const scenes = read<Record<string, { kind: string; char?: string; requires: { kind: string; char?: string; stat?: string; gte?: number }[] }>>('data/base/scenes.json');
const characters = read<Record<string, { base: Record<string, number> }>>('data/base/characters.json');
const upgrades = read<{ stat: string; perLevel: number }[]>('data/base/upgrades.json');
const OVERHEAT = config.overheatAt.value;
/** The stories a save has seen once it has watched 「첫 과열」, the first hunt's closing story (taeho_adult_1 waits on it). */
const PAST_FIRSTHEAT = ['prologue_world', 'ch1_intro', 'ch1_amp', 'ch1_firstheat'];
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

test('@care with everyone overheated nobody can sortie; 과열 진정 calms him with his calm line when no new scene waits', async ({ page }) => {
  await seed(page, seedSave({
    party: ['taeho', 'ijun'], questsDone: ['q_ch1_hunt1'], seenScenes: ['prologue_world', 'ch1_intro'],
    fatigue: { taeho: OVERHEAT, ijun: OVERHEAT }, careLeft: 1,
  }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.overheated).toBe(true);
  expect(s.lobby!.buttons.sortie).toMatchObject({ enabled: false, sub: '전원 과열' });
  expect(s.lobby!.buttons.care.caption).toBe('과열 2명 · 진정 필요');
  expect(s.lobby!.team.map(c => [c.id, c.overheated])).toEqual([['taeho', true], ['ijun', true]]);
  await settle(page);
  await page.screenshot({ path: `${EVIDENCE}/care-lobby-overheated.png` });

  await tap(page, s.lobby!.buttons.care.rect);
  s = await arrive(page, 'Care');
  expect(s.care!.selected).toBe('taeho');
  expect(s.care!.calm).toMatchObject({ visible: true, enabled: true });
  for (const a of Object.values(s.care!.actions)) expect(a.visible).toBe(false);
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

  await tap(page, s.care!.back.rect);
  s = await arrive(page, 'Lobby');
  expect(s.lobby!.overheated).toBe(false);
  expect(s.lobby!.buttons.sortie.sub).not.toBe('전원 과열'); // (the next hunt itself still waits on 무진's story)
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
    party: ['taeho', 'ijun'], questsDone: ['q_ch1_hunt1'], seenScenes: ['prologue_world', 'ch1_intro', 'ch1_mujin'],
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
