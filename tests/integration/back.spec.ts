// Playwright: the Android back button (통합 할 일 10, critique 11; spec 2026-12-28-phone-continuity-design
// §6), pressed here as Escape, which stands for it in a browser (src/platform/backButton.ts). On the
// screen on top it closes the popup on top first (one without a 닫기 stays); else a battle pauses or
// goes on, a story closes its log or shows its hidden window, the lobby and the title ask
// 「게임을 끝낼까요?」 where the game can quit (window.__funchExit stands for that here), and a screen
// with a 뒤로 plate goes back where a tap could reach the plate. The run hub, the augment pick and the
// left-run card do nothing; while Boot's cards are up it quits where the game can.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { EVIDENCE, arrive as arriveAt, bootCard, bootView, build, expectInsideSafe, freePartyPack, open, seed, seedPack, seedSave, state as stateOf, tap } from './game';
import { battle, complete, next, settle, story, takeFirst } from './play';
import type { Screen, Screens } from './screens';

/** A save past the opening story and the first chapter scene. */
const PAST_OPENING = ['prologue_world', 'ch1_intro'];

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);

/** The back button, as a browser gets it. */
const back = (page: Page): Promise<void> => page.keyboard.press('Escape');

/** Lets the game quit (backButton.ts canExit): quitting counts up window.__funchExited instead. */
async function canQuit(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __funchExited: number };
    w.__funchExited = 0;
    window.__funchExit = () => { w.__funchExited += 1; };
  });
}

/** How many times the game quit (canQuit). */
const exited = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __funchExited: number }).__funchExited);

/** The lobby's popup, after `ms` for a popup that would open to have opened. */
async function lobbyModalAfter(page: Page, ms = 600): Promise<string | null | undefined> {
  await page.waitForTimeout(ms);
  return (await state(page)).lobby?.modal;
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@back the lobby asks 게임을 끝낼까요?: back again or 취소 closes it, 끝내기 quits', async ({ page }) => {
  // Arrange
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  await canQuit(page);
  const errors = await open(page, 'scene=Lobby');
  await arrive(page, 'Lobby');

  // Act + Assert: the card, kept as evidence.
  await back(page);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('quit');
  await settle(page);
  let s = await state(page);
  expect(s.lobby!.quit).toMatchObject({ go: { enabled: true }, cancel: { enabled: true } });
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/lobby-quit-card.png` });

  // The back button again closes it, as 취소 does.
  await back(page);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBeNull();
  await back(page);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('quit');
  await settle(page);
  await tap(page, (await state(page)).lobby!.quit!.cancel.rect);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBeNull();
  expect(await exited(page)).toBe(0);

  // 끝내기 quits.
  await back(page);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('quit');
  await settle(page);
  await tap(page, (await state(page)).lobby!.quit!.go.rect);
  await expect.poll(() => exited(page)).toBe(1);
  expect(errors).toEqual([]);
});

test('@back an open popup closes first: the lobby menu closes, and only the next back asks to quit', async ({ page }) => {
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  await canQuit(page);
  const errors = await open(page, 'scene=Lobby');
  const s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.menu.rect);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('menu');
  await settle(page);

  await back(page);
  expect(await lobbyModalAfter(page)).toBeNull();
  await back(page);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('quit');
  expect(await exited(page)).toBe(0);
  expect(errors).toEqual([]);
});

test('@back in a browser the lobby and the title do nothing on back: the game cannot quit there', async ({ page }) => {
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  const errors = await open(page, 'scene=Lobby');
  await arrive(page, 'Lobby');
  await back(page);
  expect(await lobbyModalAfter(page)).toBeNull();

  await page.goto(build());
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  await arrive(page, 'Title');
  await back(page);
  await page.waitForTimeout(600);
  const s = await state(page);
  expect(s.scene).toBe('Title');
  expect(s.title!.modal).toBeNull();
  expect(errors).toEqual([]);
});

test('@back the title asks 게임을 끝낼까요? too, and 취소 closes it', async ({ page }) => {
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  await canQuit(page);
  const errors = await open(page);
  await arrive(page, 'Title');
  await back(page);
  await expect.poll(async () => (await state(page)).title?.modal).toBe('quit');
  await settle(page);
  await tap(page, (await state(page)).title!.quit!.cancel.rect);
  await expect.poll(async () => (await state(page)).title?.modal).toBeNull();
  expect(await exited(page)).toBe(0);
  expect((await state(page)).scene).toBe('Title');
  expect(errors).toEqual([]);
});

for (const scene of ['Party', 'Gallery', 'Care'] as const) {
  test(`@back ${scene} goes back to the lobby, as its 뒤로 plate does`, async ({ page }) => {
    await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
    const errors = await open(page, `scene=${scene}`);
    await arrive(page, scene);
    await back(page);
    await arrive(page, 'Lobby');
    expect(errors).toEqual([]);
  });
}

test('@back the 전체 명단 list on 편성 closes on back, as its 닫기 does, and the screen stays', async ({ page }) => {
  await seedPack(page, freePartyPack());
  await seed(page, seedSave({ roster: ['taeho', 'ijun'], party: ['ijun'] }));
  const errors = await open(page, 'scene=Party');
  await arrive(page, 'Party');
  await tap(page, { x: 856, y: 692, w: 276, h: 108 }); // 전체 명단 (tests/integration/roster.spec.ts)
  const field = page.locator('#roster-search');
  await expect(field).toBeVisible();

  await back(page);
  await expect(field).toHaveCount(0);
  await page.waitForTimeout(600);
  const s = await state(page);
  expect(s.scene).toBe('Party');
  expect(s.party!.ready).toBe(true);
  expect(errors).toEqual([]);
});

test('@back on the 19+ question in Boot the back button quits where the game can, and does nothing in a browser', async ({ page }) => {
  const errors = await open(page, '', 1920, 1080, { adult: false });
  await bootCard(page, 'adult', 'ask');
  await back(page);
  await page.waitForTimeout(600);
  expect((await bootView(page))?.step).toBe('adult');

  await canQuit(page);
  await page.goto(build());
  await bootCard(page, 'adult', 'ask');
  await back(page);
  await expect.poll(() => exited(page)).toBe(1);
  expect(errors).toEqual([]);
});

test('@back the care room stays while an answer is up over it', async ({ page }) => {
  await seed(page, seedSave({ party: ['ijun'] }));
  const errors = await open(page, 'scene=Lobby');
  await tap(page, (await arrive(page, 'Lobby')).lobby!.buttons.care.rect);
  const s = await arrive(page, 'Care');
  expect(s.care!.actions.talk.enabled).toBe(true);
  await tap(page, s.care!.actions.talk.rect);
  await expect.poll(async () => (await state(page)).care?.answer).not.toBeNull();

  await back(page);
  await page.waitForTimeout(600);
  const after = await state(page);
  expect(after.scene).toBe('Care');
  expect(after.care!.answer).not.toBeNull();
  expect(errors).toEqual([]);
});

test('@back a battle pauses on back and goes on on back again; 전투 도움말 over the panel closes first', async ({ page }) => {
  // Arrange
  await seed(page, seedSave({ seenScenes: PAST_OPENING }));
  const errors = await open(page, 'scene=Battle&seed=1');
  await arrive(page, 'Battle');
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);

  // Act + Assert
  await back(page);
  await expect.poll(async () => (await battle(page)).paused).toBe(true);
  await settle(page);
  await tap(page, (await battle(page)).pausePanel!.help.rect);
  await expect.poll(async () => (await battle(page)).popup).toBe(true);
  await settle(page);
  await back(page);
  await expect.poll(async () => (await battle(page)).popup).toBe(false);
  expect((await battle(page)).paused).toBe(true);
  await back(page);
  await expect.poll(async () => (await battle(page)).paused).toBe(false);
  expect((await battle(page)).awaiting).toBe(true);
  expect(errors).toEqual([]);
});

test('@back a story closes its log first, then shows a hidden window, and otherwise stays on its line', async ({ page }) => {
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Story&script=ch1_intro');
  await arrive(page, 'Story');
  await next(page);
  let s = await complete(page);
  const line = s.line;

  await tap(page, s.targets.log);
  await expect.poll(async () => (await story(page)).backlog.open).toBe(true);
  await settle(page);
  await back(page);
  await expect.poll(async () => (await story(page)).backlog.open).toBe(false);

  await settle(page);
  await tap(page, (await story(page)).targets.hide);
  await expect.poll(async () => (await story(page)).hidden).toBe(true);
  await back(page);
  await expect.poll(async () => (await story(page)).hidden).toBe(false);

  await back(page);
  await page.waitForTimeout(600);
  s = await story(page);
  expect((await state(page)).scene).toBe('Story');
  expect(s).toMatchObject({ line, hidden: false, backlog: { open: false } });
  expect(errors).toEqual([]);
});

test('@back the augment pick, the run hub and the left-run card do nothing on back', async ({ page }) => {
  test.setTimeout(90_000);
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  await canQuit(page);
  const errors = await open(page, 'scene=Run&run=ch1_hunt1&seed=1');

  // The opening pick.
  await arrive(page, 'Augment');
  await back(page);
  await page.waitForTimeout(600);
  expect((await state(page)).scene).toBe('Augment');
  await takeFirst(page);

  // The hub: 토벌 포기 (held) is its way out.
  await arrive(page, 'Run');
  await back(page);
  await page.waitForTimeout(600);
  expect((await state(page)).scene).toBe('Run');

  // The next launch's left-run card has no 닫기: the back button leaves it up.
  await page.goto(build('scene=Lobby'));
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  await arrive(page, 'Lobby');
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('resume');
  await settle(page);
  await back(page);
  expect(await lobbyModalAfter(page)).toBe('resume');
  expect(await exited(page)).toBe(0);
  expect(errors).toEqual([]);
});

test('@back a held key repeats nothing: the battle stays paused', async ({ page }) => {
  await seed(page, seedSave({ seenScenes: PAST_OPENING }));
  const errors = await open(page, 'scene=Battle&seed=1');
  await arrive(page, 'Battle');
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);

  await page.keyboard.down('Escape');
  await page.keyboard.down('Escape'); // a repeat
  await page.keyboard.up('Escape');
  await expect.poll(async () => (await battle(page)).paused).toBe(true);
  await page.waitForTimeout(400);
  expect((await battle(page)).paused).toBe(true);
  expect(errors).toEqual([]);
});
