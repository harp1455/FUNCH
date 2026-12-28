// Playwright: the Android back button (통합 할 일 10, critique 11; spec 2026-12-28-phone-continuity-design
// §6), pressed here as Escape, which stands for it in a browser (src/platform/backButton.ts). On the
// screen on top it closes the popup on top first (one without a 닫기 stays); else a battle pauses or
// goes on, a story closes its log or shows its hidden window, the lobby and the title ask
// 「게임을 끝낼까요?」 where the game can quit (window.__funchExit stands for that here), and a screen
// with a 뒤로 plate goes back where a tap could reach the plate. The run hub, the augment pick and the
// left-run card do nothing; while Boot's cards are up it sends the app to the back where it can. While a
// finger (the mouse button here) is down it does nothing, so letting go is never a tap it uncovered.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { EVIDENCE, arrive as arriveAt, bootCard, bootView, build, expectInsideSafe, freePartyPack, open, pagePoint, seed, seedPack, seedSave, state as stateOf, tap } from './game';
import { battle, careAction, complete, next, settle, story, takeFirst } from './play';
import type { Screen, Screens } from './screens';

/** A save past the opening story and the first chapter scene. */
const PAST_OPENING = ['prologue_world', 'ch1_intro'];

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);

/** The back button, as a browser gets it. */
const back = (page: Page): Promise<void> => page.keyboard.press('Escape');

/** Lets the game quit or go to the back (backButton.ts canExit): each is noted in window.__funchLeft instead. */
async function canQuit(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __funchLeft: string[] };
    w.__funchLeft = [];
    window.__funchExit = how => { w.__funchLeft.push(how); };
  });
}

/** The quit card's line, as each state of saving gives it (src/scenes/quitPopup.ts). */
const QUIT_SAVED = '진행은 저장돼 있어요. 다음에 켜면 이어서 할 수 있어요.';
const QUIT_FAILING = '방금 한 진행을 아직 저장하지 못했어요. 지금 끝내면 그 진행은 사라져요.';
const QUIT_LOCKED = '이번 실행은 저장하지 않고 있어요. 지금 끝내면 이번에 한 진행은 사라져요.';

/** Makes localStorage's `op` of the main save throw while window.__saveFails is true (recovery.spec.ts). */
async function failSave(page: Page, op: 'getItem' | 'setItem'): Promise<void> {
  await page.addInitScript((name) => {
    const w = window as unknown as { __saveFails: boolean };
    w.__saveFails = true;
    const real = Storage.prototype[name] as (...a: unknown[]) => unknown;
    Storage.prototype[name] = function (this: Storage, ...args: unknown[]) {
      if (w.__saveFails && args[0] === 'funch.save') throw new DOMException('test: storage refused', 'QuotaExceededError');
      return real.apply(this, args);
    } as never;
  }, op);
}

/** A rect of 2 px at the bottom middle of `r`, inside it: a tap there misses a button whose published rect is off. */
const nearBottom = (r: { x: number; y: number; w: number; h: number }) => ({ x: r.x + r.w / 2 - 1, y: r.y + r.h - 6, w: 2, h: 2 });

/** How the game left so far (canQuit): 'quit' (App.exitApp) or 'background' (App.minimizeApp), in order. */
const left = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __funchLeft: string[] }).__funchLeft);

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
  expect(s.lobby!.quit).toMatchObject({ line: QUIT_SAVED, go: { enabled: true }, cancel: { enabled: true } });
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/lobby-quit-card.png` });

  // The back button again closes it, as 취소 does.
  await back(page);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBeNull();
  await back(page);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('quit');
  await settle(page);
  // Near the bottom edge of the rect published once the card came to rest: the button is there.
  await tap(page, nearBottom((await state(page)).lobby!.quit!.cancel.rect));
  await expect.poll(async () => (await state(page)).lobby?.modal).toBeNull();
  expect(await left(page)).toEqual([]);

  // 끝내기 quits.
  await back(page);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('quit');
  await settle(page);
  await tap(page, (await state(page)).lobby!.quit!.go.rect);
  await expect.poll(() => left(page)).toEqual(['quit']);
  expect(errors).toEqual([]);
});

test('@back the quit card on the title and the lobby says what quitting loses when this launch does not save (G-01)', async ({ page }) => {
  // Arrange: the stored save cannot be read, so this launch never writes (ctx.saveLocked).
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  await failSave(page, 'getItem');
  await canQuit(page);

  // Act + Assert: the title, then the lobby.
  let errors = await open(page);
  await arrive(page, 'Title');
  await back(page);
  await expect.poll(async () => (await state(page)).title?.modal).toBe('quit');
  expect((await state(page)).title!.quit!.line).toBe(QUIT_LOCKED);
  expect(errors).toEqual([]);
  errors = await open(page, 'scene=Lobby');
  await arrive(page, 'Lobby');
  await back(page);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('quit');
  expect((await state(page)).lobby!.quit!.line).toBe(QUIT_LOCKED);
  expect(errors).toEqual([]);
});

test('@back while writes fail the quit card says so, and says it is kept once a write works again (G-02)', async ({ page }) => {
  test.setTimeout(90_000);
  // Arrange: a care talk whose write fails (the notice at the top says so), then back to the lobby.
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['ijun'] }));
  await failSave(page, 'setItem');
  await canQuit(page);
  const errors = await open(page, 'scene=Lobby');
  await tap(page, (await arrive(page, 'Lobby')).lobby!.buttons.care.rect);
  await arrive(page, 'Care');
  await careAction(page, 'talk');
  await expect(page.locator('#save-notice')).toHaveAttribute('data-state', 'failing', { timeout: 10_000 });
  await back(page);
  await arrive(page, 'Lobby');

  // Act + Assert: the card says the talk is not saved, and changes its line once a retry works.
  await back(page);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('quit');
  expect((await state(page)).lobby!.quit!.line).toBe(QUIT_FAILING);
  await page.evaluate(() => { (window as unknown as { __saveFails: boolean }).__saveFails = false; });
  await expect(page.locator('#save-notice')).toHaveCount(0, { timeout: 15_000 });
  await expect.poll(async () => (await state(page)).lobby?.quit?.line).toBe(QUIT_SAVED);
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
  expect(await left(page)).toEqual([]);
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
  expect((await state(page)).title!.quit!.line).toBe(QUIT_SAVED);
  await tap(page, nearBottom((await state(page)).title!.quit!.cancel.rect));
  await expect.poll(async () => (await state(page)).title?.modal).toBeNull();
  expect(await left(page)).toEqual([]);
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

test('@back on the 19+ question in Boot the back button sends the app to the back where it can, and does nothing in a browser', async ({ page }) => {
  const errors = await open(page, '', 1920, 1080, { adult: false });
  await bootCard(page, 'adult', 'ask');
  await back(page);
  await page.waitForTimeout(600);
  expect((await bootView(page))?.step).toBe('adult');

  await canQuit(page);
  await page.goto(build());
  await bootCard(page, 'adult', 'ask');
  await back(page);
  await expect.poll(() => left(page)).toEqual(['background']); // not quit: a download there goes on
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
  expect(after.care!.ready).toBe(true); // not leaving (the wipe to the lobby takes a while)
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
  expect(await left(page)).toEqual([]);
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

test('@back does nothing while a finger is down on the pause panel: letting go uses no skill on the foe under it', async ({ page }) => {
  // Arrange: paused on the player's turn (a skill armed), the mouse button down on the panel's 자동,
  // which lies over the first foe.
  await seed(page, seedSave({ seenScenes: PAST_OPENING }));
  const errors = await open(page, 'scene=Battle&seed=1');
  await arrive(page, 'Battle');
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);
  await back(page);
  await expect.poll(async () => (await battle(page)).paused).toBe(true);
  await settle(page);
  const before = (await battle(page)).units.map(u => u.hp);
  const at = await pagePoint(page, (await battle(page)).pausePanel!['block-auto'].rect);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();

  // Act
  await back(page);
  await page.waitForTimeout(300);
  const held = await battle(page);
  await page.mouse.up();
  await page.waitForTimeout(600);

  // Assert
  expect(held.paused).toBe(true);
  const after = await battle(page);
  expect(after.paused).toBe(true);
  expect(after.units.map(u => u.hp)).toEqual(before);
  expect(errors).toEqual([]);
});

test('@back does nothing while a finger is down on a popup: letting go over the lobby opens nothing under it', async ({ page }) => {
  // Arrange: the menu open, the mouse button down on its dim over the goal card.
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  const errors = await open(page, 'scene=Lobby');
  const s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.menu.rect);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('menu');
  await settle(page);
  const at = await pagePoint(page, { x: 1780, y: 767, w: 20, h: 20 });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();

  // Act
  await back(page);
  const held = await lobbyModalAfter(page, 400);
  await page.mouse.up();

  // Assert: the menu stays, and only the next back (no finger down) closes it.
  expect(held).toBe('menu');
  expect(await lobbyModalAfter(page)).toBe('menu');
  await back(page);
  expect(await lobbyModalAfter(page)).toBeNull();
  expect(errors).toEqual([]);
});

/** A one-picture story whose pictures the test holds back (tests/integration/storyArt.spec.ts). */
const WAIT_ID = 'test_story_wait';
const TINY = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAGCAIAAABrW6giAAAAFElEQVR4nGM8EaDBAANMDEiAHA4AYcIBTILgGfkAAAAASUVORK5CYII=', 'base64');
const WAIT_PACK = {
  id: 'adult', version: '1.0.3',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [],
  scenes: { [WAIT_ID]: { id: WAIT_ID, kind: 'story', requires: [], script: WAIT_ID, onComplete: {} } },
  scripts: { [WAIT_ID]: [{ text: '[그림 대기 시험 0]', bg: '지부 1층 사무실, 아침', cg: 'cg_test_wait' }, { text: '[그림 대기 시험 끝]', end: true }] },
};

test('@back a press whose release never reached the page does not keep the back button off once the mouse moves', async ({ page }) => {
  // Arrange: the mouse button goes down on the lobby, and its release is lost (the window lost focus,
  // a browser menu took it): the next move says no button is held.
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  await canQuit(page);
  const errors = await open(page, 'scene=Lobby');
  await arrive(page, 'Lobby');
  const at = await pagePoint(page, { x: 950, y: 30, w: 20, h: 20 });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.evaluate(({ x, y }) => {
    document.querySelector('#game')!.dispatchEvent(new MouseEvent('mousemove', { clientX: x + 4, clientY: y, buttons: 0, bubbles: true }));
  }, at);

  // Act
  await back(page);

  // Assert
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('quit');
  await page.mouse.up();
  expect(errors).toEqual([]);
});

test('@back a story still waiting for its pictures takes the back button quietly, then shows', async ({ page }) => {
  // Arrange: the story's pictures are held back.
  await seedPack(page, WAIT_PACK, { 'bg_office_day.png': { data: TINY }, 'cg_test_wait.png': { data: TINY } });
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Lobby&seed=1');
  await arrive(page, 'Lobby');
  await page.evaluate(() => {
    const w = window as unknown as { __artRelease?: () => void };
    const held = new Promise<void>(done => { w.__artRelease = done; });
    window.__funchArtDelay = () => held;
  });
  await page.evaluate(id => { window.__phaserGame!.scene.getScenes(true)[0].scene.start('Story', { sceneId: id }); }, WAIT_ID);
  await expect.poll(async () => (await state(page)).story?.loading).toBe(true);

  // Act
  await back(page);
  await page.waitForTimeout(300);
  await page.evaluate(() => (window as unknown as { __artRelease: () => void }).__artRelease());

  // Assert: no error, and the story comes up on its first line.
  const s = (await arrive(page, 'Story')).story!;
  expect(s).toMatchObject({ sceneId: WAIT_ID, line: 0 });
  expect(errors).toEqual([]);
});
