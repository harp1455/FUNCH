// Playwright: the phone keeps its place (통합 할 일 10, critique 42, 50, 52). The greeting shows once a
// launch: back on the title and in again goes straight to the lobby. The app going to the back (the
// page hidden, or Capacitor's `pause`) pauses a battle, with the pause panel up when the player comes
// back, and stops a story's auto. AUTO and 2× outlive the launch in the settings, but a save's first
// hunt still opens manual at 1×. 메뉴 › 설정 대사 글자 크기 크게 sets the lines larger in a window grown
// upward (critique 31), and 화면 흔들림 끄기 keeps the battle field still (critique 53).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, build, expectInsideSafe, open, seed, seedSave, state as stateOf, tap } from './game';
import { autoFast, battle, passGreeting, settle, story } from './play';
import type { Screen, Screens } from './screens';

const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<'battleFastScale', { value: number }>;
const FAST = config.battleFastScale.value;
/** A save past the opening story and the first chapter scene, so the title goes on to the greeting. */
const PAST_OPENING = ['prologue_world', 'ch1_intro'];

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
/** The stored settings (localStorage funch.settings), or {} before any are stored. */
const stored = (page: Page): Promise<Record<string, unknown>> => page.evaluate(() => JSON.parse(localStorage.getItem('funch.settings') ?? '{}') as Record<string, unknown>);

/** The app goes to the back as a phone would send it: the page hidden, or Capacitor's `pause` on the document. */
async function goAway(page: Page, how: 'hidden' | 'pause'): Promise<void> {
  await page.evaluate(h => {
    if (h === 'pause') { document.dispatchEvent(new Event('pause')); return; }
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, how);
}

/** The app comes back to the front. */
async function comeBack(page: Page): Promise<void> {
  await page.evaluate(() => {
    delete (document as unknown as { visibilityState?: string }).visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('resume'));
  });
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@continuity the greeting shows once a launch: back on the title and in again goes straight to the lobby', async ({ page }) => {
  // Arrange
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  const errors = await open(page);
  let s = await arrive(page, 'Title');
  await tap(page, s.title!.targets.start);
  expect((await arrive(page, 'Greet')).greet!.char).toBeTruthy();
  await passGreeting(page);
  s = await arrive(page, 'Lobby');
  const featured = s.lobby!.featured.id;

  // Act: 메뉴 › 타이틀로, then start again.
  await tap(page, s.lobby!.buttons.menu.rect);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('menu');
  await settle(page);
  await tap(page, (await state(page)).lobby!.gameMenu!.action.rect);
  s = await arrive(page, 'Title');
  await tap(page, s.title!.targets.start);

  // Assert: the lobby, with no greeting waiting for a tap, and the one who greeted still stands there.
  s = await arrive(page, 'Lobby');
  expect(s.lobby!.featured.id).toBe(featured);
  expect(errors).toEqual([]);
});

test('@continuity a new launch greets again', async ({ page }) => {
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  const errors = await open(page);
  let s = await arrive(page, 'Title');
  await tap(page, s.title!.targets.start);
  await arrive(page, 'Greet');
  await passGreeting(page);
  await arrive(page, 'Lobby');

  // A reload is a new launch.
  await page.goto(build());
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  s = await arrive(page, 'Title');
  await tap(page, s.title!.targets.start);
  expect((await arrive(page, 'Greet')).greet!.ready).toBe(true);
  expect(errors).toEqual([]);
});

for (const how of ['hidden', 'pause'] as const) {
  test(`@continuity a battle pauses when the app goes to the back (${how}) and shows the pause panel on return`, async ({ page }) => {
    // Arrange
    await seed(page, seedSave({ seenScenes: PAST_OPENING }));
    const errors = await open(page, 'scene=Battle&seed=1');
    await arrive(page, 'Battle');
    await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);
    expect((await battle(page)).paused).toBe(false);

    // Act
    await goAway(page, how);
    await comeBack(page);

    // Assert: paused, with the panel's 계속 ready; 계속 carries on from the same turn.
    await expect.poll(async () => (await battle(page)).paused).toBe(true);
    let b = await battle(page);
    expect(b.pausePanel?.resume.enabled).toBe(true);
    await settle(page);
    if (how === 'hidden') {
      expectInsideSafe(await state(page));
      await page.screenshot({ path: `${EVIDENCE}/battle-away-paused.png` });
    }
    await tap(page, b.pausePanel!.resume.rect);
    await expect.poll(async () => (await battle(page)).paused).toBe(false);
    b = await battle(page);
    expect(b.awaiting).toBe(true);
    expect(errors).toEqual([]);
  });
}

test('@continuity a story on auto stops auto when the app goes to the back', async ({ page }) => {
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Story&script=ch1_intro');
  await arrive(page, 'Story');
  let s = await story(page);
  await tap(page, s.targets.auto);
  await expect.poll(async () => (await story(page)).auto).toBe(true);

  await goAway(page, 'hidden');
  await comeBack(page);

  await expect.poll(async () => (await story(page)).auto).toBe(false);
  s = await story(page);
  const line = s.line;
  await page.waitForTimeout(1500);
  expect((await story(page)).line).toBe(line); // nothing runs on by itself
  expect(errors).toEqual([]);
});

test('@continuity AUTO and 2× are remembered for the next launch once the save has fought a hunt', async ({ page }) => {
  // Arrange: a save that has won the first hunt.
  await seed(page, seedSave({ seenScenes: PAST_OPENING, questsDone: ['q_ch1_hunt1'] }));
  const errors = await open(page, 'scene=Battle&seed=1');
  await arrive(page, 'Battle');
  let b = await battle(page);
  expect(b).toMatchObject({ auto: false, speed: 1 });

  // Act: AUTO and 2× on, then a new launch into a battle.
  await tap(page, b.targets.fast.rect);
  await expect.poll(async () => (await battle(page)).speed).toBe(FAST);
  await tap(page, (await battle(page)).targets.auto.rect);
  await expect.poll(async () => (await battle(page)).auto).toBe(true);
  await expect.poll(() => stored(page)).toMatchObject({ battleAuto: true, battleFast: true });
  await page.goto(build('scene=Battle&seed=1'));
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  await arrive(page, 'Battle');

  // Assert
  b = await battle(page);
  expect(b).toMatchObject({ auto: true, speed: FAST });
  expect(errors).toEqual([]);
});

test('@continuity a save\'s first hunt opens manual at 1× whatever the settings remember', async ({ page }) => {
  // Arrange: settings kept from an earlier game (데이터 초기화 keeps them), a save that has fought nothing.
  await seed(page, seedSave({ seenScenes: PAST_OPENING }));
  await page.evaluate(() => localStorage.setItem('funch.settings', JSON.stringify({ textSpeed: 'normal', autoSpeed: 'normal', block: 'tap', lockedPreview: 'on', battleAuto: true, battleFast: true })));
  const errors = await open(page, 'scene=Battle&seed=1');

  // Act
  await arrive(page, 'Battle');

  // Assert
  expect(await battle(page)).toMatchObject({ auto: false, speed: 1 });
  expect(errors).toEqual([]);
});

test('@continuity 대사 글자 크기 크게 sets the story\'s lines larger in a window grown upward, and it holds after a reload', async ({ page }) => {
  // Arrange
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Story&script=ch1_intro');
  await arrive(page, 'Story');
  const before = (await story(page)).type;
  expect(before).toMatchObject({ large: false, fontSize: 34 });

  // Act: 메뉴 › 설정 › 대사 글자 크기 › 크게, while the line is on screen.
  await tap(page, (await story(page)).targets.menu.rect);
  await expect.poll(async () => (await story(page)).gameMenu).not.toBeNull();
  await settle(page);
  const m = (await story(page)).gameMenu!;
  expect(m['textSize-normal'].selected).toBe(true);
  expect(m['shake-on'].selected).toBe(true);
  await tap(page, m['textSize-large'].rect);
  await expect.poll(async () => (await story(page)).type.large).toBe(true);
  await tap(page, (await story(page)).gameMenu!.close.rect);
  await expect.poll(async () => (await story(page)).gameMenu).toBeNull();

  // Assert: 40 px lines in a text block risen by the lift, every line of what is shown inside it.
  const lineH = (size: number): number => size * 1.6;
  let shot = false;
  for (let i = 0; i < 10; i++) {
    const s = await story(page);
    expect(s.type).toMatchObject({ large: true, fontSize: 40 });
    expect(s.type.text.y).toBeLessThan(before.text.y);
    expect(s.type.text.y + s.type.text.h).toBe(before.text.y + before.text.h);
    expect(s.type.lines * lineH(40)).toBeLessThanOrEqual(s.type.text.h);
    // The evidence: the first line with a speaker, whole, its name plate risen with the window.
    if (!shot && s.speaker) {
      await tap(page, s.targets.dialogue);
      await expect.poll(async () => (await story(page)).complete).toBe(true);
      await settle(page);
      expectInsideSafe(await state(page));
      await page.screenshot({ path: `${EVIDENCE}/story-large-type.png` });
      shot = true;
    }
    await tap(page, s.targets.dialogue);
    await tap(page, s.targets.dialogue);
  }
  expect(shot).toBe(true);
  await expect.poll(() => stored(page)).toMatchObject({ textSize: 'large' });
  await page.reload();
  await arrive(page, 'Story');
  expect((await story(page)).type).toMatchObject({ large: true, fontSize: 40 });
  expect(errors).toEqual([]);
});

test('@continuity 화면 흔들림 끄기 keeps the battle field still while hits still land', async ({ page }) => {
  // Arrange: shake off in the stored settings.
  await seed(page, seedSave({ seenScenes: PAST_OPENING }));
  await page.evaluate(() => localStorage.setItem('funch.settings', JSON.stringify({ shake: 'off' })));
  const errors = await open(page, 'scene=Battle&seed=1');
  await arrive(page, 'Battle');

  // Act: AUTO at 2× until hits have landed.
  await autoFast(page);
  await expect.poll(async () => {
    const fx = (await battle(page)).fx;
    return fx.popups.normal + fx.popups.crit;
  }, { timeout: 30_000 }).toBeGreaterThan(2);

  // Assert: hits landed, the field never shook.
  expect((await battle(page)).fx.shakes).toBe(0);
  expect(errors).toEqual([]);
});
