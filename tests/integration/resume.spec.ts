// Playwright: a hunt left when the app closed goes on at the next launch (통합 할 일 10, critique 12;
// spec 2026-12-28-phone-continuity-design §4). The save keeps the run at every boundary between the
// run screens; the next launch's lobby opens on the left-run card: 이어 하기 goes back to the run as
// it stood (a battle left in the middle starts again in front of it), 그만두기 (held) ends it lost
// and the result settles it once.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, build, expectInsideSafe, hold, open, seed, seedSave, state as stateOf, tap } from './game';
import { autoToEnd, battle, passGreeting, playToResult, settle, takeFirst, type HuntDef } from './play';
import type { Screen, Screens } from './screens';

/** A save past the opening story and the first chapter scene, so the title goes on to the greeting. */
const PAST_OPENING = ['prologue_world', 'ch1_intro'];
const RUN = 'ch1_hunt1';
const HUNT = (JSON.parse(readFileSync(resolve('data/base/runs.json'), 'utf8')) as Record<string, HuntDef>)[RUN];

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);

/** A new launch (the page loaded again) through the title and the greeting to the lobby. */
async function relaunch(page: Page): Promise<Screens> {
  await page.goto(build());
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  const s = await arrive(page, 'Title');
  await tap(page, s.title!.targets.start);
  await passGreeting(page);
  return arrive(page, 'Lobby');
}

/** The lobby with its left-run card come to rest. */
async function cardUp(page: Page): Promise<NonNullable<Screens['lobby']>['resume'] & object> {
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('resume');
  await settle(page);
  return (await state(page)).lobby!.resume!;
}

/** The run hub of RUN past its opening pick and its first battle: the save keeps it at battle 2. */
async function hubAtSecondBattle(page: Page): Promise<Screens> {
  await open(page, `scene=Run&run=${RUN}&seed=1`);
  await takeFirst(page);
  let s = await arrive(page, 'Run');
  await tap(page, s.run!.cta.rect);
  await arrive(page, 'Battle');
  await autoToEnd(page);
  await takeFirst(page);
  s = await arrive(page, 'Run');
  expect(s.run!.index).toBe(1);
  return s;
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));
// Each check plays at least one battle and launches the game twice.
test.describe.configure({ timeout: 180_000 });

test('@resume a hunt left between battles goes on at the next launch where it stood', async ({ page }) => {
  // Arrange
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  const before = (await hubAtSecondBattle(page)).run!;
  expect((await state(page)).progress!.run).toEqual({ runId: RUN, index: 1, status: 'battle' });

  // Act
  await relaunch(page);
  const card = await cardUp(page);

  // Assert: the card names the hunt and its battle; 이어 하기 opens the hub as the run stood.
  expect(card.head).toContain('전투 2/3');
  expect(card.quit?.enabled).toBe(true);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/lobby-resume-card.png` });
  await tap(page, card.go.rect);
  const run = (await arrive(page, 'Run')).run!;
  expect(run).toMatchObject({ runId: RUN, index: 1, status: 'battle', augments: before.augments });
  expect(run.party).toEqual(before.party);
  expect(run.goals).toEqual(before.goals);
});

test('@resume a battle left in the middle starts again in front of it', async ({ page }) => {
  // Arrange: into the first battle of a fresh run, a few turns in.
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  const errors = await open(page, `scene=Run&run=${RUN}&seed=1`);
  await takeFirst(page);
  const hub = (await arrive(page, 'Run')).run!;
  await tap(page, hub.cta.rect);
  await arrive(page, 'Battle');
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);

  // Act
  await relaunch(page);
  await tap(page, (await cardUp(page)).go.rect);

  // Assert: the hub in front of battle 1, the party as it went in.
  const run = (await arrive(page, 'Run')).run!;
  expect(run).toMatchObject({ index: 0, status: 'battle', augments: hub.augments });
  expect(run.party).toEqual(hub.party);
  expect(errors).toEqual([]);
});

test('@resume 그만두기 ends the left hunt lost, the result settles it once, and the next launch has no card', async ({ page }) => {
  // Arrange
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  await hubAtSecondBattle(page);
  await relaunch(page);
  const card = await cardUp(page);

  // Act: hold 그만두기.
  await hold(page, card.quit!.rect, () => expect.poll(async () => (await state(page)).scene, { timeout: 15_000 }).toBe('Result'));

  // Assert: 토벌 실패 with the reduced exp (a battle was fought), and the save no longer keeps the run.
  const s = await arrive(page, 'Result');
  expect(s.result!.outcome).toBe('lost');
  expect(Object.values(s.result!.exp).every(n => n > 0)).toBe(true);
  await expect.poll(async () => (await state(page)).progress!.run).toBeNull();
  const lobby = await relaunch(page);
  await settle(page);
  expect((await state(page)).lobby!.modal).toBeNull();
  expect(lobby.lobby!.resume).toBeNull();
});

test('@resume a won hunt settles once: its pay and the end of the kept run are one write', async ({ page }) => {
  // Arrange: a run of the first hunt played to its result.
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  await open(page, `scene=Run&run=${RUN}&seed=1`);
  await playToResult(page, HUNT);
  const result = (await arrive(page, 'Result')).result!;
  const currency = (await state(page)).progress!.currency;

  // Act: a new launch.
  await relaunch(page);
  await settle(page);

  // Assert: no card, nothing paid twice.
  const s = await state(page);
  expect(s.lobby!.modal).toBeNull();
  expect(s.progress!.run).toBeNull();
  expect(s.progress!.currency).toBe(currency);
  expect(result.outcome).toBe('won');
});
