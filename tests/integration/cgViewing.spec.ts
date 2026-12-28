// Playwright: 통합 할 일 9's first part (spec docs/superpowers/specs/2026-12-28-cg-viewing-design.md §1-§2).
// On a scene not seen yet the window's 스킵 asks once a play before it skips (critique 43); a seen
// scene skips at once. With 메뉴 › 설정 › CG 감상 on, a page that brings in a new CG lowers the window
// (the whole picture first), and a tap, or under auto a short wait, brings it back with the line;
// off (the default) the window only goes sheer as before (critique 새2). Plain test pictures only.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, seed, seedPack, seedSave, state as stateOf, tap } from './game';
import { complete, next, settle, story } from './play';
import type { Screens } from './screens';

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: 'Story' | 'Lobby'): Promise<Screens> => arriveAt<Screens>(page, scene);
const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<string, { value: number }>;

/** A plain 4 x 6 PNG (no figure in it), the test CGs' picture. */
const TINY = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAGCAIAAABrW6giAAAAFElEQVR4nGM8EaDBAANMDEiAHA4AYcIBTILgGfkAAAAASUVORK5CYII=', 'base64');

/** A test-only story: a plain page, two CGs one after the other, the same CG again, then none. */
const ID = 'test_cg_view';
const PACK = {
  id: 'test_cg_view', version: '0.1.3',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [],
  scenes: { [ID]: { id: ID, kind: 'story', requires: [], script: ID, onComplete: {} } },
  scripts: { [ID]: [
    { text: '[CG 감상 시험 0]', bg: '지부 1층 사무실, 아침' },
    { text: '[CG 감상 시험 1]', cg: 'cg_test_view_a' },
    { text: '[CG 감상 시험 2]' },
    { text: '[CG 감상 시험 3]', cg: 'cg_test_view_b' },
    { text: '[CG 감상 시험 4]', cg: '' },
    { text: '[CG 감상 시험 끝]' },
  ] },
};
const ART = { 'cg_test_view_a.png': { data: TINY }, 'cg_test_view_b.png': { data: TINY } };

/** A test-only story that opens on a choice: 스킵 cannot start there, so it must not ask either. */
const PICK = 'test_cg_view_pick';
const PICK_PACK = {
  ...PACK, id: 'test_cg_view_pick',
  scenes: { [PICK]: { id: PICK, kind: 'story', requires: [], script: PICK, onComplete: {} } },
  scripts: { [PICK]: [
    { text: '[스킵 시험 선택]', bg: '지부 1층 사무실, 아침', choice: [{ text: '[고르기]', goto: 1 }] },
    { text: '[스킵 시험 1]' },
    { text: '[스킵 시험 끝]' },
  ] },
};

/** Seeds the test pack and a save (`seen`: the test scene counts as seen), with CG 감상 as `cgView`. */
async function begin(page: Page, opts: { seen?: boolean; cgView?: 'on' | 'off' } = {}): Promise<string[]> {
  await seedPack(page, PACK, ART);
  await seed(page, seedSave({ seenScenes: opts.seen ? [ID] : [] }));
  if (opts.cgView) await page.evaluate(v => localStorage.setItem('funch.settings', JSON.stringify({ cgView: v })), opts.cgView);
  const errors = await open(page, `scene=Story&script=${ID}`);
  await arrive(page, 'Story');
  return errors;
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@cg 스킵 on a scene not seen yet asks once: 계속 보기 keeps reading, 스킵 skips, and the play does not ask again', async ({ page }) => {
  // Arrange
  const errors = await begin(page);
  let s = await complete(page);
  expect(s).toMatchObject({ replay: false, asksSkip: true });

  // Act + Assert: the question, the window paused under it (kept as evidence).
  await tap(page, s.targets.skip);
  await expect.poll(async () => (await story(page)).skipAsk).not.toBeNull();
  await settle(page);
  s = await story(page);
  expect(s).toMatchObject({ skip: false, paused: true, skipAsk: { go: { enabled: true }, cancel: { enabled: true } } });
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/story-skip-ask.png` });

  // 계속 보기: no skip, the window goes on, the same line.
  await tap(page, s.skipAsk!.cancel.rect);
  await expect.poll(async () => (await story(page)).skipAsk).toBeNull();
  s = await story(page);
  expect(s).toMatchObject({ skip: false, paused: false, line: 0 });

  // The back button closes it as 계속 보기 does.
  await tap(page, s.targets.skip);
  await expect.poll(async () => (await story(page)).skipAsk).not.toBeNull();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await story(page)).skipAsk).toBeNull();
  expect((await story(page)).skip).toBe(false);

  // 스킵: skip goes on; off and on again, it is not asked twice.
  await tap(page, (await story(page)).targets.skip);
  await expect.poll(async () => (await story(page)).skipAsk).not.toBeNull();
  await settle(page);
  await tap(page, (await story(page)).skipAsk!.go.rect);
  await expect.poll(async () => (await story(page)).skip).toBe(true);
  await tap(page, (await story(page)).targets.skip);
  await expect.poll(async () => (await story(page)).skip).toBe(false);
  await tap(page, (await story(page)).targets.skip);
  await expect.poll(async () => (await story(page)).skip).toBe(true);
  expect((await story(page)).skipAsk).toBeNull();
  expect(errors).toEqual([]);
});

test('@cg 스킵 at a choice neither asks nor skips; after the pick it asks', async ({ page }) => {
  // Arrange
  await seedPack(page, PICK_PACK);
  await seed(page, seedSave());
  const errors = await open(page, `scene=Story&script=${PICK}`);
  await arrive(page, 'Story');
  await expect.poll(async () => (await story(page)).choicesReady).toBe(true);
  let s = await story(page);
  expect(s.asksSkip).toBe(false);

  // Act: 스킵 while the choice waits.
  await tap(page, s.targets.skip);
  await page.waitForTimeout(600);

  // Assert: no question, no skip, the choice still up; after the pick 스킵 asks.
  s = await story(page);
  expect(s).toMatchObject({ skipAsk: null, skip: false, waitingChoice: true, paused: false });
  await tap(page, s.choices![0].rect);
  await expect.poll(async () => (await story(page)).line).toBe(1);
  expect((await story(page)).asksSkip).toBe(true);
  await tap(page, (await story(page)).targets.skip);
  await expect.poll(async () => (await story(page)).skipAsk).not.toBeNull();
  expect(errors).toEqual([]);
});

test('@cg 스킵 on a scene already seen skips at once', async ({ page }) => {
  const errors = await begin(page, { seen: true });
  const s = await complete(page);
  expect(s).toMatchObject({ replay: true, asksSkip: false });
  await tap(page, s.targets.skip);
  await expect.poll(async () => (await story(page)).skip).toBe(true);
  expect((await story(page)).skipAsk).toBeNull();
  expect(errors).toEqual([]);
});

test('@cg CG 감상 off, as installed: a new CG leaves the window up, only sheer', async ({ page }) => {
  const errors = await begin(page);
  await next(page);
  await expect.poll(async () => (await story(page)).stage.cg).toBe('cg_test_view_a');
  const s = await story(page);
  expect(s).toMatchObject({ lowered: false, hidden: false });
  expect(errors).toEqual([]);
});

test('@cg CG 감상 on lowers the window for a new CG until a tap, and the line then types out; the same CG does not lower it again', async ({ page }) => {
  // Arrange
  const errors = await begin(page, { cgView: 'on' });

  // Act: the page with the first CG.
  await next(page);

  // Assert: the window is down and the line waits.
  await expect.poll(async () => (await story(page)).stage.cg).toBe('cg_test_view_a');
  let s = await story(page);
  expect(s).toMatchObject({ line: 1, lowered: true, hidden: true, complete: false });
  await page.waitForTimeout(600);
  expect((await story(page)).complete).toBe(false); // nothing typed while it is down
  await settle(page);
  expect((await state(page)).bounds ?? []).toEqual([]); // no window, no controls: the picture alone
  await page.screenshot({ path: `${EVIDENCE}/story-cg-view-lowered.png` });

  // A tap brings it back, and the line goes on.
  await tap(page, s.targets.dialogue);
  await expect.poll(async () => (await story(page)).lowered).toBe(false);
  s = await complete(page);
  expect(s).toMatchObject({ line: 1, hidden: false });

  // The next page keeps the same CG: the window stays up. The one after brings another: down again.
  s = await next(page);
  expect(s).toMatchObject({ line: 2, lowered: false });
  await next(page);
  await expect.poll(async () => (await story(page)).stage.cg).toBe('cg_test_view_b');
  expect((await story(page)).lowered).toBe(true);
  expect(errors).toEqual([]);
});

test('@cg CG 감상 on under auto: the window comes back by itself after a short wait', async ({ page }) => {
  // Arrange
  const errors = await begin(page, { cgView: 'on' });
  const s = await story(page);
  await tap(page, s.targets.auto);
  await expect.poll(async () => (await story(page)).auto).toBe(true);

  // Act + Assert: auto reaches the CG page, the window goes down, then comes back on its own.
  await expect.poll(async () => (await story(page)).lowered, { timeout: 15_000 }).toBe(true);
  await expect.poll(async () => (await story(page)).lowered, { timeout: config.cgViewMs.value * 4 + 5_000 }).toBe(false);
  expect((await story(page)).line).toBe(1);
  expect(errors).toEqual([]);
});

test('@cg CG 감상 on does not lower the window while skipping', async ({ page }) => {
  // Arrange: a seen scene, so 스킵 does not ask.
  const errors = await begin(page, { seen: true, cgView: 'on' });
  const s = await complete(page);

  // Act
  await tap(page, s.targets.skip);

  // Assert: skip runs past both CGs to the last line and the window never went down.
  const lowered: boolean[] = [];
  await expect.poll(async () => {
    const now = await story(page);
    lowered.push(now.lowered);
    return now.line === PACK.scripts[ID].length - 1 && !now.skip;
  }, { timeout: 15_000, intervals: [50] }).toBe(true);
  expect(lowered.every(v => !v)).toBe(true);
  expect(errors).toEqual([]);
});

test('@cg the menu has a CG 감상 row, and its 켜기 is kept in the settings', async ({ page }) => {
  // Arrange
  const errors = await begin(page);
  await tap(page, (await story(page)).targets.menu.rect);
  await expect.poll(async () => (await story(page)).gameMenu).not.toBeNull();
  await settle(page);

  // Act: page the rows down to the last one, then 켜기.
  const first = (await story(page)).gameMenu!['textSpeed-normal'].rect;
  const box = (await page.locator('#game').boundingBox())!, view = (await state(page)).view, k = box.width / view.w;
  await page.mouse.move(box.x + (first.x + first.w / 2 - view.x) * k, box.y + (first.y + first.h / 2 - view.y) * k);
  await expect.poll(async () => {
    const m = (await story(page)).gameMenu!;
    if (m['cgView-on']) return true;
    await page.mouse.wheel(0, 120);
    return false;
  }, { timeout: 10_000, intervals: [300] }).toBe(true);
  const m = (await story(page)).gameMenu!;
  expect(m['cgView-off'].selected).toBe(true);
  await tap(page, m['cgView-on'].rect);

  // Assert
  await expect.poll(async () => (await story(page)).gameMenu!['cgView-on'].selected).toBe(true);
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('funch.settings') ?? '{}') as { cgView?: string });
  expect(kept.cgView).toBe('on');
  expect(errors).toEqual([]);
});
