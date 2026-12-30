// Playwright: the game's sound (통합 할 일 13, spec docs/superpowers/specs/2026-12-30-sound-design.md;
// src/platform/sound.ts SoundPlayer, src/scenes/screenMusic.ts, data/sounds.json, GameMenu's 소리 row).
// With no sound installed no audio device is ever made; with the lobby's music installed the lobby
// plays it, a screen with the same piece keeps it, one whose piece is not installed stops it, 끄기
// stops it and 보통 brings it back, and going away (the document's pause) stops it until resume. A
// release that brings a sound fetches it, and the next start plays it.
// The sounds are bytes made in the check (contentServer.ts mp3): no sound file is in the repository.
// The device and the media element are stand-ins (window.GAME_AUDIO, src/hook.ts; the element's src,
// play and pause), so nothing really decodes or plays: what is checked is what the player asks of them.
import { expect, test, type Page } from '@playwright/test';
import { EVIDENCE, arrive, open, seed, seedPack, seedSave, state, tap } from './game';
import { contentLog, emptyPack, loads, mp3, release, serve } from './contentServer';
import { settle } from './play';
import type { GameMenuView, Screens } from './screens';

/** What the stand-in media element keeps on the page: every src it was given and the elements playing now. */
type Media = { srcs: string[]; playing: number };

/**
 * A stand-in audio device (as window.GAME_AUDIO) and media element, on this and every later load.
 * The device starts suspended, as a browser's does before a gesture, and resume() starts it.
 */
async function fakeAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const node = (): object => ({ connect: () => undefined, disconnect: () => undefined });
    const param = (): object => {
      const p = { value: 1, cancelScheduledValues: () => p, setValueAtTime: (v: number) => { p.value = v; return p; }, linearRampToValueAtTime: (v: number) => { p.value = v; return p; } };
      return p;
    };
    const ctx = {
      state: 'suspended', currentTime: 0, destination: node(), onstatechange: null as null | (() => void),
      createGain: () => ({ ...node(), gain: param() }),
      createMediaElementSource: () => node(),
      resume(): Promise<void> { ctx.state = 'running'; ctx.onstatechange?.(); return Promise.resolve(); },
      suspend(): Promise<void> { ctx.state = 'suspended'; ctx.onstatechange?.(); return Promise.resolve(); },
    };
    window.GAME_AUDIO = ctx as unknown as AudioContext;
    const media: Media = { srcs: [], playing: 0 };
    (window as unknown as { __media: Media }).__media = media;
    type El = HTMLMediaElement & { __src?: string; __on?: boolean };
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      configurable: true,
      get(this: El) { return this.__src ?? ''; },
      set(this: El, v: string) { this.__src = v; media.srcs.push(v); },
    });
    HTMLMediaElement.prototype.play = function (this: El) {
      if (!this.__on) media.playing += 1;
      this.__on = true;
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function (this: El) {
      if (this.__on) media.playing -= 1;
      this.__on = false;
    };
  });
}

const media = (page: Page): Promise<Media> => page.evaluate(() => (window as unknown as { __media: Media }).__media);
const sound = async (page: Page): Promise<NonNullable<Screens['sound']>> => (await state<Screens>(page)).sound!;
const lobbyMenu = async (page: Page): Promise<GameMenuView | null> => (await state<Screens>(page)).lobby!.gameMenu;

/**
 * Opens the lobby's menu, brings the 소리 row into view, taps `step` and closes the menu; `shot`
 * keeps a picture of the row, and `before` sees the menu just before the tap.
 */
async function pickSound(page: Page, step: 'off' | 'low' | 'normal', shot?: string, before?: (m: GameMenuView) => void): Promise<void> {
  await tap(page, (await state<Screens>(page)).lobby!.buttons.menu.rect);
  await expect.poll(() => lobbyMenu(page)).not.toBeNull();
  await settle(page);
  // The settings rows page a row at a time under the wheel (RowPager): roll until 소리's are in view.
  const first = (await lobbyMenu(page))!['textSpeed-normal'].rect;
  const box = (await page.locator('#game').boundingBox())!, v = (await state(page)).view, k = box.width / v.w;
  await page.mouse.move(box.x + (first.x + first.w / 2 - v.x) * k, box.y + (first.y + first.h / 2 - v.y) * k);
  await expect.poll(async () => {
    if ((await lobbyMenu(page))![`sound-${step}`]) return true;
    await page.mouse.wheel(0, 120);
    return false;
  }, { timeout: 10_000, intervals: [300] }).toBe(true);
  await settle(page);
  if (shot) await page.screenshot({ path: `${EVIDENCE}/${shot}` });
  before?.((await lobbyMenu(page))!);
  await tap(page, (await lobbyMenu(page))![`sound-${step}`].rect);
  await expect.poll(async () => (await lobbyMenu(page))![`sound-${step}`].selected).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => lobbyMenu(page)).toBeNull();
}

/** Starts scene `key` from the screen that is up. */
const go = (page: Page, key: string): Promise<void> => page.evaluate(k => {
  window.__phaserGame!.scene.getScenes(true)[0].scene.start(k);
}, key);

/** Opens the lobby with the lobby's music installed (and `more` sounds). */
async function lobbyWithMusic(page: Page, more: Record<string, Buffer> = {}): Promise<string[]> {
  await fakeAudio(page);
  await seedPack(page, emptyPack('1.0.1') as { version: string }, {}, { 'bgm_lobby.mp3': mp3(1), ...more });
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Lobby&seed=1');
  await arrive<Screens>(page, 'Lobby');
  return errors;
}

test('@sound with no sound installed no audio device is made, and the menu has 소리 at 보통', async ({ page }) => {
  // Arrange
  await fakeAudio(page);
  await seed(page, seedSave());

  // Act
  const errors = await open(page, 'scene=Lobby&seed=1');
  await arrive<Screens>(page, 'Lobby');

  // Assert: no device, nothing wanted, nothing played; the 소리 row's three steps with 보통 on.
  expect(await sound(page)).toEqual({ level: 'normal', device: 'none', wanted: null, music: null, plays: {}, away: false });
  let row: Record<string, boolean | undefined> = {};
  await pickSound(page, 'normal', 'menu-sound.png', (m) => {
    row = Object.fromEntries(['off', 'low', 'normal'].map(id => [id, m[`sound-${id}`]?.selected]));
  });
  expect(row).toEqual({ off: false, low: false, normal: true });
  const m = (await state<Screens>(page)).sound!;
  expect(m.device).toBe('none');
  expect((await media(page)).srcs).toEqual([]);
  expect(errors).toEqual([]);
});

test('@sound the lobby plays its music; a screen with the same piece keeps it, one without stops it', async ({ page }) => {
  // Arrange + Act: the lobby opens with bgm_lobby installed.
  const errors = await lobbyWithMusic(page);

  // Assert: the device was made and started, and the piece plays from a blob URL.
  await expect.poll(async () => (await sound(page)).music).toBe('bgm_lobby');
  let s = await sound(page);
  expect(s.device).toBe('running');
  expect(s.plays).toEqual({ bgm_lobby: 1 });
  expect((await media(page)).srcs).toEqual([expect.stringMatching(/^blob:/)]);
  await expect.poll(async () => (await media(page)).playing).toBe(1);

  // Act: the gallery has the same piece (data/sounds.json), so it keeps playing, not started again.
  await go(page, 'Gallery');
  await arrive<Screens>(page, 'Gallery');
  s = await sound(page);
  expect(s.music).toBe('bgm_lobby');
  expect(s.plays).toEqual({ bgm_lobby: 1 });

  // Act: the title's piece is not installed, so the music fades out and stops.
  await go(page, 'Title');
  await expect.poll(async () => (await sound(page)).music).toBeNull();
  expect((await sound(page)).wanted).toBeNull();
  await expect.poll(async () => (await media(page)).playing).toBe(0);
  expect(errors).toEqual([]);
});

test('@sound 끄기 stops the music and the device, 보통 brings the same piece back', async ({ page }) => {
  // Arrange
  const errors = await lobbyWithMusic(page);
  await expect.poll(async () => (await sound(page)).music).toBe('bgm_lobby');

  // Act
  await pickSound(page, 'off');

  // Assert: nothing plays and the device is suspended (never closed); the piece is still wanted.
  let s = await sound(page);
  expect(s).toMatchObject({ level: 'off', music: null, wanted: 'bgm_lobby', device: 'suspended' });
  await expect.poll(async () => (await media(page)).playing).toBe(0);

  // Act
  await pickSound(page, 'normal');

  // Assert: the same piece plays again from its kept file, not read a second time.
  await expect.poll(async () => (await sound(page)).device).toBe('running');
  s = await sound(page);
  expect(s).toMatchObject({ level: 'normal', music: 'bgm_lobby', plays: { bgm_lobby: 1 } });
  await expect.poll(async () => (await media(page)).playing).toBe(1);
  expect((await media(page)).srcs).toHaveLength(1);

  // Act: a new start keeps 끄기 once it is picked.
  await pickSound(page, 'off');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('funch.settings') ?? '')).toContain('"sound":"off"');
  await page.reload();
  await arrive<Screens>(page, 'Lobby');

  // Assert: the stored setting holds and no device is made.
  expect(await sound(page)).toMatchObject({ level: 'off', device: 'none', music: null, wanted: 'bgm_lobby' });
  expect(errors).toEqual([]);
});

test('@sound going away stops the music and coming back starts it again', async ({ page }) => {
  // Arrange
  const errors = await lobbyWithMusic(page);
  await expect.poll(async () => (await media(page)).playing).toBe(1);

  // Act: the page is hidden (another app or tab in front, the screen off).
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });

  // Assert
  await expect.poll(async () => (await sound(page)).device).toBe('suspended');
  expect(await sound(page)).toMatchObject({ away: true, music: 'bgm_lobby' });
  expect((await media(page)).playing).toBe(0);

  // Act: it shows again.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });

  // Assert
  await expect.poll(async () => (await sound(page)).device).toBe('running');
  expect((await sound(page)).away).toBe(false);
  expect((await media(page)).playing).toBe(1);
  expect(errors).toEqual([]);
});

test('@sound a release that brings the title\'s music fetches it, and the next start plays it on the title', async ({ page }) => {
  // Arrange: an older release with no sound installed; the server has 1.0.2 with bgm_title.
  await fakeAudio(page);
  await seedPack(page, emptyPack('1.0.1') as { version: string });
  await seed(page, seedSave());
  const r = release('1.0.2', {}, { sound: { 'bgm_title.mp3': mp3(2) } });
  await serve(page, r.files);
  const loaded = loads(page), log = contentLog(page);

  // Act: the title fetches the small release and asks; 지금 적용 reloads once into it.
  const errors = await open(page, 'seed=1');
  await expect.poll(async () => (await state<Screens>(page).catch(() => null))?.title?.content?.action.enabled ?? false, { timeout: 15_000 }).toBe(true);
  expect((await sound(page)).device).toBe('none');
  await tap(page, (await state<Screens>(page)).title!.content!.action.rect);
  await expect.poll(() => loaded.n, { timeout: 15_000 }).toBe(2);
  await expect.poll(async () => (await state<Screens>(page).catch(() => null))?.title?.ready ?? false, { timeout: 10_000 }).toBe(true);
  await expect.poll(() => log, { timeout: 10_000 }).toEqual(['check: update 1.0.2', 'download: staged 1.0.2', 'commit: committed 1.0.2', 'check: none']);

  // Assert: the title asks for its piece, and it plays.
  await expect.poll(async () => (await sound(page)).music).toBe('bgm_title');
  expect((await sound(page)).plays).toEqual({ bgm_title: 1 });
  expect(errors).toEqual([]);
});
