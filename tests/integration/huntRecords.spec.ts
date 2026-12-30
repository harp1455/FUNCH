// Playwright: what a won hunt now keeps and shows (통합 할 일 15; spec 2026-12-30-hunt-records-design):
// the result's medals as stars with a NEW tag on one earned for the first time on the hunt, its
// record on the board's head ("클리어 n회 · 최고 n라운드", gold "최고 기록 · n라운드" for a new best),
// "호감도 +1" in each member's row, the record in the save; the hub's medal goals as stars; and the
// story list's done hunt rows with their record and a star per medal. Test-only pack and dummy text.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, seed, seedPack, seedSave, state as stateOf, tap } from './game';
import { autoToEnd } from './play';
import type { Screen, Screens } from './screens';

const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<'winAffection', { value: number }>;
const chapters = JSON.parse(readFileSync(resolve('data/base/chapters.json'), 'utf8')) as Record<string, { nodes: { id: string; type: string; ref: string }[] }>;

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
/** The texts on screen (uiBounds keeps each one's first 16 characters). */
const texts = (s: Screens): string[] => (s.bounds ?? []).filter(b => b.name.startsWith('text:')).map(b => b.name.slice(5));
/** The save's hunt records as written. */
const huntsSaved = (page: Page): Promise<Record<string, unknown>> =>
  page.evaluate(() => (JSON.parse(localStorage.getItem('funch.save') ?? '{}') as { hunts?: Record<string, unknown> }).hunts ?? {});

const PARTY = ['taeho', 'ijun'];
const RUN = 'test_rec';
/**
 * One dummy any party beats in its first round, so 무사 귀환 and 속전속결 (par 2) are earned and 총공세
 * (전원 협공 three times) is not. Little exp, so no level opens a scene. In no chapter: no fixed members.
 */
const recordPack = {
  id: 'test_records', version: '0.1.6',
  characters: {}, skills: {}, augments: {}, scenes: {}, scripts: {}, chapters: {}, upgrades: [],
  enemies: { test_dummy: { id: 'test_dummy', name: '[시험 인형]', base: { hp: 1, atk: 1, def: 0, spd: 1, crit: 0, reflect: 0 }, pattern: ['e_bite'] } },
  runs: { [RUN]: { id: RUN, name: '[시험 기록]', battles: [['test_dummy']], augmentChoices: 0, par: 2, rewards: { exp: 5, currency: 10 } } },
};

/** From RUN's hub, plays its battle on AUTO and waits for the result to take taps; the hub's shot first when `hubShot`. */
async function winRun(page: Page, hubShot?: string): Promise<Screens> {
  const s = await arrive(page, 'Run');
  expect(s.run!.goals.map(g => g.id)).toEqual(['safe', 'swift', 'rally']);
  if (hubShot) {
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${EVIDENCE}/${hubShot}` });
  }
  await tap(page, s.run!.cta.rect);
  await arrive(page, 'Battle');
  await autoToEnd(page);
  await expect.poll(async () => (await state(page)).result?.ready, { timeout: 30_000 }).toBe(true);
  return state(page);
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));
test.describe.configure({ timeout: 120_000 });

test('@records a first win keeps its record, tags both medals it earned NEW and brings each member closer', async ({ page }) => {
  // Arrange: no record of the hunt yet.
  await seedPack(page, recordPack);
  await seed(page, seedSave({ party: PARTY }));
  const errors = await open(page, `scene=Run&run=${RUN}&seed=1`);

  // Act
  const s = await winRun(page, 'hunt-records-goals.png');

  // Assert: the record line (a first clear is no "최고 기록"), NEW on the two earned medals, +1 each.
  const r = s.result!;
  expect(r).toMatchObject({ outcome: 'won', record: { text: '클리어 1회 · 최고 1라운드', best: false } });
  expect(r.medals).toEqual([
    { id: 'safe', earned: true, fresh: true }, { id: 'swift', earned: true, fresh: true }, { id: 'rally', earned: false, fresh: false },
  ]);
  expect(r.affection).toEqual(Object.fromEntries(PARTY.map(c => [c, config.winAffection.value])));
  expect(texts(s)).toContain('클리어 1회 · 최고 1라운드');
  expect(texts(s).filter(t => t === `호감도 +${config.winAffection.value}`)).toHaveLength(PARTY.length);
  expect(texts(s).filter(t => t === 'NEW')).toHaveLength(2);
  expect(s.progress!.affection).toMatchObject(Object.fromEntries(PARTY.map(c => [c, config.winAffection.value])));
  await expect.poll(() => huntsSaved(page)).toEqual({ [RUN]: { lost: 0, clears: 1, best: 1, medals: ['safe', 'swift'] } });
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/hunt-records-first.png` });
  expect(errors).toEqual([]);
});

test('@records a win below the best so far reads 최고 기록 and tags NEW only the medal the hunt never had', async ({ page }) => {
  // Arrange: two wins already, the best 3 rounds, 무사 귀환 earned before.
  await seedPack(page, recordPack);
  await seed(page, seedSave({ party: PARTY, hunts: { [RUN]: { clears: 2, best: 3, medals: ['safe'] } } }));
  const errors = await open(page, `scene=Run&run=${RUN}&seed=1`);

  // Act
  const s = await winRun(page);

  // Assert
  const r = s.result!;
  expect(r.record).toEqual({ text: '최고 기록 · 1라운드', best: true });
  expect(r.medals.map(m => [m.id, m.fresh])).toEqual([['safe', false], ['swift', true], ['rally', false]]);
  expect(texts(s)).toContain('최고 기록 · 1라운드');
  expect(texts(s).filter(t => t === 'NEW')).toHaveLength(1);
  await expect.poll(() => huntsSaved(page)).toEqual({ [RUN]: { lost: 0, clears: 3, best: 1, medals: ['safe', 'swift'] } });
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/hunt-records-best.png` });
  expect(errors).toEqual([]);
});

test('@records the story list shows a done hunt\'s record and its medals as stars, the rematch\'s for 재개발 구역', async ({ page }) => {
  // Arrange: chapter 1 up to 무진's join, both its first hunts won. 재개발 구역 now sends out its rematch,
  // won twice without a counted round; the first fight's own record is not the row's.
  const nodes = chapters.ch1.nodes, row = (ref: string): string => nodes.find(n => n.type === 'run' && n.ref === ref)!.id;
  await seed(page, seedSave({
    party: PARTY,
    seenScenes: ['prologue_world', 'ch1_intro', 'ch1_amp', 'ch1_firstheat', 'ch1_mujin', 'ch1_mujin_join'],
    questsDone: ['q_ch1_hunt1', 'q_ch1_mujin'],
    hunts: {
      ch1_hunt1: { clears: 3, best: 9, medals: ['safe', 'rally'] },
      ch1_mujin: { clears: 1, best: 12, medals: ['safe', 'swift', 'rally'] },
      ch1_mujin_rematch: { clears: 2, medals: ['swift'] },
    },
  }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');

  // Act
  await tap(page, s.lobby!.buttons.story.rect);
  await expect.poll(async () => (await state(page)).lobby?.chapterList?.settled ?? false).toBe(true);
  s = await state(page);

  // Assert
  const rows = s.lobby!.chapterList!.rows;
  expect(rows[row('ch1_hunt1')]).toEqual({ status: '완료 · 클리어 3회 · 최고 9라운드', stars: [true, false, true] });
  expect(rows[row('ch1_mujin')]).toEqual({ status: '완료 · 클리어 2회', stars: [false, true, false] });
  // A row that is no done hunt has no stars, and its status as before.
  expect(rows[nodes.find(n => n.ref === 'ch1_firstheat')!.id]).toEqual({ status: '완료', stars: [] });
  expect(texts(s)).toContain('완료 · 클리어 3회 · 최고');
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/hunt-records-list.png` });
  expect(errors).toEqual([]);
});
