// Playwright @lobby (통합 할 일 5): the 대표 동료 a team chip keeps (critique 66: Settings.lobbyRep,
// stored in funch.settings beside the save), who then stands in the lobby and greets after a reload,
// and the name band's 결속 bar, which fills toward the featured member's next 결속 장면 over every
// condition it asks (core/bond.ts nextBond; critique 9, 새4) instead of affection alone. Every
// number the checks expect comes from data/. Real time (helpers in game.ts, drivers in play.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, build, expectInsideSafe, open, seed, seedSave, state as stateOf, tap } from './game';
import { mdScript } from './mdScripts';
import { passGreeting, settle } from './play';
import type { Screen, Screens } from './screens';

type Requirement = { kind: string; char?: string; stat?: string; gte?: number };
const read = <T>(path: string): T => JSON.parse(readFileSync(resolve(path), 'utf8')) as T;
const scenes = read<Record<string, { kind: string; char?: string; requires: Requirement[] }>>('data/base/scenes.json');
const characters = read<Record<string, { name: string; base: Record<string, number> }>>('data/base/characters.json');
const config = read<Record<'overheatAt' | 'heatWarm', { value: number }>>('data/config.json');
/** 히트 below heatWarm's share of overheatAt (안정), and at it (달아오름): core/care.ts heatLevel. */
const CALM_HEAT = Math.floor(config.overheatAt.value * config.heatWarm.value / 3);
const WARM_HEAT = Math.ceil(config.overheatAt.value * config.heatWarm.value);
/** The stories a save has seen once it has watched 「첫 과열」, the first hunt's closing story (taeho_adult_1 waits on it). */
const PAST_FIRSTHEAT = ['prologue_world', 'ch1_intro', 'ch1_amp', 'ch1_firstheat'];
/** Past the opening, so the title goes on to the greeting. */
const PAST_OPENING = ['prologue_world', 'ch1_intro'];
/** The launch seed whose greeting draw (GreetScene's own stream) picks 강태호 of 강태호 and 백이준; the fall-back check shows it. */
const TAEHO_SEED = 'seed=1';

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
/** A line of a pool as the game shows it: the player's name in place of {{user}}. */
const shown = (id: string, name = '한결'): string[] => mdScript(id).map(l => l.text.replaceAll('{{user}}', name));
/** The stored settings' lobbyRep (undefined before any is kept). */
const storedRep = (page: Page): Promise<unknown> => page.evaluate(() => (JSON.parse(localStorage.getItem('funch.settings') ?? '{}') as { lobbyRep?: unknown }).lobbyRep);

/** Writes the player's settings before the game first loads; call it after seed(), which leaves the page on the game's origin. */
async function seedSettings(page: Page, settings: Record<string, unknown>): Promise<void> {
  await page.evaluate(s => localStorage.setItem('funch.settings', s), JSON.stringify(settings));
}

/** Opens the game again from its title (no ?scene) with `query`, taps start and returns the greeting as it shows. */
async function relaunchToGreeting(page: Page, query: string): Promise<NonNullable<Screens['greet']>> {
  await page.goto(build(query));
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  const s = await arrive(page, 'Title');
  await tap(page, s.title!.targets.start);
  return (await arrive(page, 'Greet')).greet!;
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@lobby a team chip keeps that member as the 대표 동료: after a reload he greets and stands in the lobby', async ({ page }) => {
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  const errors = await open(page, 'scene=Lobby');
  let l = (await arrive(page, 'Lobby')).lobby!;
  expect(l.featured).toMatchObject({ id: 'taeho', kept: false }); // nothing kept: the party's first, as before
  expect(await storedRep(page)).toBeUndefined();

  await tap(page, l.team.find(c => c.id === 'ijun')!.rect);
  await expect.poll(async () => (await state(page)).lobby?.featured.id).toBe('ijun');
  await expect.poll(() => storedRep(page)).toBe('ijun');
  l = (await state(page)).lobby!;
  expect(l.featured).toMatchObject({ id: 'ijun', name: characters.ijun.name, kept: true });
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/lobby-rep.png` });

  // The seed's draw would pick 강태호 (the next check): the kept 백이준 greets instead, with his own line.
  const g = await relaunchToGreeting(page, TAEHO_SEED);
  expect(g.char).toBe('ijun');
  expect(shown('greet_ijun')).toContain(g.text);
  await passGreeting(page);
  expect((await arrive(page, 'Lobby')).lobby!.featured).toMatchObject({ id: 'ijun', kept: true });
  expect(await storedRep(page)).toBe('ijun');
  expect(errors).toEqual([]);
});

test('@lobby a kept member who is not on the roster is passed over: the lobby and the greeting go as before', async ({ page }) => {
  // 무진 joins later (a joins condition), so a new game's roster is 강태호 and 백이준.
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['ijun', 'taeho'] }));
  await seedSettings(page, { lobbyRep: 'mujin' });
  const errors = await open(page, 'scene=Lobby');
  expect((await arrive(page, 'Lobby')).lobby!.featured).toMatchObject({ id: 'ijun', kept: false }); // the party's first

  const g = await relaunchToGreeting(page, TAEHO_SEED);
  expect(g.char).toBe('taeho'); // the seed's own draw
  expect(shown('greet_taeho')).toContain(g.text);
  await passGreeting(page);
  expect((await arrive(page, 'Lobby')).lobby!.featured).toMatchObject({ id: 'taeho', kept: false }); // the one who greeted
  expect(errors).toEqual([]);
});

test('@lobby the 결속 bar counts every condition of his next scene: with 1단계 seen 강태호\'s waits on 공격력, not a full bar (critique 새4)', async ({ page }) => {
  const stage2 = scenes.taeho_adult_2;
  const atk = stage2.requires.find(c => c.kind === 'stat' && c.char === 'taeho')!;
  const love = stage2.requires.find(c => c.kind === 'affection' && c.char === 'taeho')!;
  // Every other condition met, and affection over what it asks: an affection-only bar would be full.
  // Some 히트 on both: 강태호's under heatWarm's share (안정), 백이준's at it (달아오름).
  await seed(page, seedSave({
    party: ['taeho', 'ijun'], questsDone: ['q_ch1_hunt1', 'q_ch1_mujin'], seenScenes: [...PAST_FIRSTHEAT, 'taeho_adult_1'],
    affection: { taeho: love.gte! + 10 }, fatigue: { taeho: CALM_HEAT, ijun: WARM_HEAT },
  }));
  const errors = await open(page, 'scene=Lobby');
  const l = (await arrive(page, 'Lobby')).lobby!;
  expect(l.featured.id).toBe('taeho');
  expect(l.featured.affection).toBe(love.gte! + 10);
  const total = stage2.requires.length;
  expect(l.featured.bond).toMatchObject({ sceneId: 'taeho_adult_2', title: `${characters.taeho.name} · 2단계`, ready: false, met: total - 1, total });
  expect(l.featured.bond!.ratio).toBeGreaterThan(0);
  expect(l.featured.bond!.ratio).toBeLessThan(1);
  expect(l.featured.bondText).toBe(`조건 ${total - 1}/${total}`);
  // Level 1, no upgrade and no scene bonus in the save: his base 공격력.
  expect(l.featured.bondHint).toBe(`${characters.taeho.name} 공격력 ${atk.gte} 이상 (현재 ${characters.taeho.base.atk})`);
  expect(l.featured.bondHint!.length).toBeLessThanOrEqual(22); // a lock condition line (ui-direction §4.4)
  // 히트 bars in their level's colour (core heatLevel): 안정's accent2 under heatWarm, not 달아오름's accent.
  expect(CALM_HEAT).toBeGreaterThan(0);
  expect(l.fatigue).toBe(CALM_HEAT);
  expect(l.heatTone).toBe('accent2');
  expect(l.team.map(c => [c.id, c.fatigue, c.tone])).toEqual([['taeho', CALM_HEAT, 'accent2'], ['ijun', WARM_HEAT, 'accent']]);
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/lobby-bond.png` });

  // The care room on him reads the same 히트 the same way: 안정 in accent2, 백이준's card in accent.
  await tap(page, l.buttons.care.rect);
  const c = (await arrive(page, 'Care')).care!;
  expect(c.selected).toBe('taeho');
  expect(c).toMatchObject({ heatState: '안정', heatTone: l.heatTone });
  expect(c.members.map(m => [m.id, m.tone])).toEqual(l.team.map(t => [t.id, t.tone]));
  expect(errors).toEqual([]);
});

test('@lobby the 결속 bar says a scene can be seen now, and follows the member a chip brings in', async ({ page }) => {
  // taeho_adult_1 asks the first hunt and 「첫 과열」: both done. 백이준's first scene still waits.
  await seed(page, seedSave({ party: ['taeho', 'ijun'], questsDone: ['q_ch1_hunt1'], seenScenes: PAST_FIRSTHEAT }));
  const errors = await open(page, 'scene=Lobby');
  let l = (await arrive(page, 'Lobby')).lobby!;
  expect(l.featured.bond).toMatchObject({ sceneId: 'taeho_adult_1', ready: true, ratio: 1 });
  expect(l.featured.bondText).toBe('지금 볼 수 있어요');
  expect(l.featured.bondHint).toBeNull();

  await tap(page, l.team.find(c => c.id === 'ijun')!.rect);
  await expect.poll(async () => (await state(page)).lobby?.featured.bond?.sceneId).toBe('ijun_adult_1');
  l = (await state(page)).lobby!;
  const reqs = scenes.ijun_adult_1.requires;
  expect(l.featured.bond).toMatchObject({ ready: false, total: reqs.length });
  expect(l.featured.bondText).toBe(`조건 ${l.featured.bond!.met}/${reqs.length}`);
  expect(l.featured.bondHint).not.toBeNull();
  expectInsideSafe(await state(page));
  expect(errors).toEqual([]);
});

test('@lobby with every 결속 장면 of his seen the bar is empty: 다음 결속 준비 중', async ({ page }) => {
  const all = Object.entries(scenes).filter(([, s]) => s.kind === 'adult' && s.char === 'taeho').map(([id]) => id);
  await seed(page, seedSave({ party: ['taeho', 'ijun'], questsDone: ['q_ch1_hunt1', 'q_ch1_mujin'], seenScenes: [...PAST_FIRSTHEAT, ...all] }));
  const errors = await open(page, 'scene=Lobby');
  const l = (await arrive(page, 'Lobby')).lobby!;
  expect(l.featured).toMatchObject({ id: 'taeho', bond: null, bondText: '다음 결속 준비 중', bondHint: null });
  expectInsideSafe(await state(page));
  expect(errors).toEqual([]);
});
