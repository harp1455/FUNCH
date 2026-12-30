// Playwright: the game's sound (통합 할 일 13, spec docs/superpowers/specs/2026-12-30-sound-design.md;
// src/platform/sound.ts SoundPlayer, src/scenes/screenMusic.ts, data/sounds.json, GameMenu's 소리 row).
// With no sound installed no audio device is ever made; with the lobby's music installed the lobby
// plays it, a screen with the same piece keeps it, one whose piece is not installed stops it, 끄기
// stops it and 보통 brings it back, and going away (the document's pause) stops it until resume. A
// release that brings a sound fetches it, and the next start plays it. A story plays its script's
// cues (spec rules 8-11): its music from the line on, its effects once, its screen shaken and
// flashed; skip passes them by and brings the music up to the page it stops on.
// The sounds are bytes made in the check (contentServer.ts mp3): no sound file is in the repository.
// The device and the media element are stand-ins (window.GAME_AUDIO, src/hook.ts; the element's src,
// play and pause), so nothing really decodes or plays: what is checked is what the player asks of them.
import { expect, test, type Page } from '@playwright/test';
import { EVIDENCE, arrive, open, seed, seedPack, seedSave, state, tap, tapsAtOnce } from './game';
import { contentLog, emptyPack, loads, mp3, release, serve } from './contentServer';
import { choicesUp, complete, next, settle, skipOn, story } from './play';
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
      // An effect "decodes" to a tenth of a second and "plays" without a sound.
      decodeAudioData: () => Promise.resolve({ length: 4410, numberOfChannels: 1, sampleRate: 44100, duration: 0.1 }),
      createBufferSource: () => ({ ...node(), buffer: null, onended: null, start: () => undefined, stop: () => undefined }),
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
const storyMenu = async (page: Page): Promise<GameMenuView | null> => (await state<Screens>(page)).story!.gameMenu;

/**
 * Opens the lobby's menu (or, `on: 'story'`, the story's), brings the 소리 row into view, taps
 * `step` and closes the menu; `shot` keeps a picture of the row, and `before` sees the menu just
 * before the tap.
 */
async function pickSound(page: Page, step: 'off' | 'low' | 'normal', shot?: string, before?: (m: GameMenuView) => void, on: 'lobby' | 'story' = 'lobby'): Promise<void> {
  const menu = on === 'lobby' ? lobbyMenu : storyMenu;
  const s = await state<Screens>(page);
  await tap(page, on === 'lobby' ? s.lobby!.buttons.menu.rect : s.story!.targets.menu.rect);
  await expect.poll(() => menu(page)).not.toBeNull();
  await settle(page);
  // The settings rows page a row at a time under the wheel (RowPager): roll until 소리's are in view.
  const first = (await menu(page))!['textSpeed-normal'].rect;
  const box = (await page.locator('#game').boundingBox())!, v = (await state(page)).view, k = box.width / v.w;
  await page.mouse.move(box.x + (first.x + first.w / 2 - v.x) * k, box.y + (first.y + first.h / 2 - v.y) * k);
  await expect.poll(async () => {
    if ((await menu(page))![`sound-${step}`]) return true;
    await page.mouse.wheel(0, 120);
    return false;
  }, { timeout: 10_000, intervals: [300] }).toBe(true);
  await settle(page);
  if (shot) await page.screenshot({ path: `${EVIDENCE}/${shot}` });
  before?.((await menu(page))!);
  await tap(page, (await menu(page))![`sound-${step}`].rect);
  await expect.poll(async () => (await menu(page))![`sound-${step}`].selected).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => menu(page)).toBeNull();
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

/** A test-only story with cues: 0 music, 1 an effect + shake + flash, 2 music off, 3 other music + the effect, 4 a shake + flash. */
const CUE = 'test_sound_cue';
const CUE_PACK = {
  id: 'test_sound_cue', version: '0.1.4',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [],
  scenes: { [CUE]: { id: CUE, kind: 'story', requires: [], script: CUE, onComplete: {} } },
  scripts: { [CUE]: [
    { text: '[소리 시험 0]', bg: '지부 1층 사무실, 아침', music: 'bgm_cue' },
    { text: '[소리 시험 1]', sfx: ['sfx_cue'], screen: ['shake', 'flash'] },
    { text: '[소리 시험 2]', music: '' },
    { text: '[소리 시험 3]', music: 'bgm_cue_b', sfx: ['sfx_cue'] },
    { text: '[소리 시험 끝]', screen: ['shake', 'flash'] },
  ] },
};

/** A test-only story whose choice leads to a page with an effect and a shake. */
const CUE_PICK = 'test_sound_pick';
const CUE_PICK_PACK = {
  ...CUE_PACK, id: 'test_sound_pick',
  scenes: { [CUE_PICK]: { id: CUE_PICK, kind: 'story', requires: [], script: CUE_PICK, onComplete: {} } },
  scripts: { [CUE_PICK]: [
    { text: '[소리 고르기]', bg: '지부 1층 사무실, 아침', choice: [{ text: '[고르기]', goto: 1 }] },
    { text: '[소리 고른 뒤]', sfx: ['sfx_cue'], screen: ['shake'] },
    { text: '[소리 고르기 끝]' },
  ] },
};

/** A test-only story whose second page, a choice, carries an effect, a shake and a flash. */
const CUE_ASK = 'test_sound_ask';
const CUE_ASK_PACK = {
  ...CUE_PACK, id: 'test_sound_ask',
  scenes: { [CUE_ASK]: { id: CUE_ASK, kind: 'story', requires: [], script: CUE_ASK, onComplete: {} } },
  scripts: { [CUE_ASK]: [
    { text: '[소리 묻기 앞]', bg: '지부 1층 사무실, 아침' },
    { text: '[소리 묻기]', sfx: ['sfx_cue'], screen: ['shake', 'flash'], choice: [{ text: '[고르기]', goto: 2 }] },
    { text: '[소리 묻기 끝]' },
  ] },
};

/** A test-only story whose choice page brings other music. */
const CUE_TURN = 'test_sound_turn';
const CUE_TURN_PACK = {
  ...CUE_PACK, id: 'test_sound_turn',
  scenes: { [CUE_TURN]: { id: CUE_TURN, kind: 'story', requires: [], script: CUE_TURN, onComplete: {} } },
  scripts: { [CUE_TURN]: [
    { text: '[소리 바꾸기 앞]', bg: '지부 1층 사무실, 아침', music: 'bgm_cue' },
    { text: '[소리 바꾸기]', music: 'bgm_cue_b', choice: [{ text: '[고르기]', goto: 2 }] },
    { text: '[소리 바꾸기 끝]' },
  ] },
};

/** The story camera's flash: `alpha` now, and `_alpha`, the strength the flash running (or last run) started from. */
const flashOf = (page: Page): Promise<{ alpha: number; base: number }> => page.evaluate(() => {
  const f = window.__phaserGame!.scene.getScene('Story').cameras.main.flashEffect as unknown as { alpha: number; _alpha: number };
  return { alpha: f.alpha, base: f._alpha };
});
const CUE_SOUNDS = { 'bgm_cue.mp3': mp3(11), 'bgm_cue_b.mp3': mp3(12), 'sfx_cue.mp3': mp3(13) };

/**
 * Opens the cue story (or `pack`'s scene `id`) with its sounds installed; `seen`: it was seen (skip
 * asks nothing), `settings` stored first.
 */
async function cueStory(page: Page, opts: { seen?: boolean; settings?: object; pack?: { version: string }; id?: string } = {}): Promise<string[]> {
  const id = opts.id ?? CUE;
  await fakeAudio(page);
  await seedPack(page, opts.pack ?? CUE_PACK, {}, CUE_SOUNDS);
  await seed(page, seedSave({ seenScenes: opts.seen ? [id] : [] }));
  if (opts.settings) await page.evaluate(v => localStorage.setItem('funch.settings', JSON.stringify(v)), opts.settings);
  const errors = await open(page, `scene=Story&script=${id}`);
  await arrive<Screens>(page, 'Story');
  return errors;
}

test('@sound a story plays its script\'s cues: music from its line on, an effect once, the screen shaken and flashed', async ({ page }) => {
  // Arrange + Act: the story opens on the line with [음악: bgm_cue] (not the table's bgm_story).
  const errors = await cueStory(page);

  // Assert
  await expect.poll(async () => (await sound(page)).music).toBe('bgm_cue');
  expect(await story(page)).toMatchObject({ music: 'bgm_cue', effects: { shake: 0, flash: 0 } });

  // Act: the next page cues an effect, a shake and a flash.
  await next(page);
  await page.screenshot({ path: `${EVIDENCE}/story-screen-cue.png` });

  // Assert: each once.
  await expect.poll(async () => (await sound(page)).plays.sfx_cue).toBe(1);
  expect((await story(page)).effects).toEqual({ shake: 1, flash: 1 });

  // Act + Assert: [음악: 끄기] fades the music out.
  await next(page);
  await expect.poll(async () => (await sound(page)).music).toBeNull();
  expect(await story(page)).toMatchObject({ line: 2, music: '' });
  await expect.poll(async () => (await media(page)).playing).toBe(0);

  // Act + Assert: other music, and the effect again.
  await next(page);
  await expect.poll(async () => (await sound(page)).music).toBe('bgm_cue_b');
  await expect.poll(async () => (await sound(page)).plays.sfx_cue).toBe(2);

  // Act: the last page's shake and flash, while the last flash still fades (here: as if it were
  // at a quarter); a flash restarted mid-fade must not keep the faded strength for later ones.
  await page.evaluate(() => { window.__phaserGame!.scene.getScene('Story').cameras.main.flashEffect.alpha = 0.25; });
  await next(page);

  // Assert
  expect((await story(page)).effects).toEqual({ shake: 2, flash: 2 });
  expect((await flashOf(page)).base).toBe(1);
  expect((await sound(page)).plays).toEqual({ bgm_cue: 1, sfx_cue: 2, bgm_cue_b: 1 });
  expect(errors).toEqual([]);
});

test('@sound skip passes the cues by, and the music catches up with the page skip stops on', async ({ page }) => {
  // Arrange: a seen scene, so 스킵 asks nothing.
  const errors = await cueStory(page, { seen: true });
  await expect.poll(async () => (await sound(page)).music).toBe('bgm_cue');
  await complete(page);

  // Act: skip runs to the last page and stops there.
  await skipOn(page);
  await expect.poll(async () => { const s = await story(page); return s.line === 4 && !s.skip; }, { timeout: 15_000 }).toBe(true);

  // Assert: no effect sounded and the screen never moved, even on the page skip stopped on; the
  // music is the last one along the lines skipped, asked once skip ended (none asked on the way:
  // the opening's and that one).
  await expect.poll(async () => (await sound(page)).music).toBe('bgm_cue_b');
  expect(await story(page)).toMatchObject({ music: 'bgm_cue_b', musicAsks: 2, effects: { shake: 0, flash: 0 } });
  expect((await sound(page)).plays.sfx_cue).toBeUndefined();
  expect(errors).toEqual([]);
});

test('@sound skip that stops on a choice page passes that page\'s cues by too', async ({ page }) => {
  // Arrange: a seen scene (스킵 asks nothing) whose second page is a choice with cues.
  const errors = await cueStory(page, { seen: true, pack: CUE_ASK_PACK, id: CUE_ASK });
  await complete(page);

  // Act: skip runs onto the choice page, where it stops.
  await skipOn(page);
  await expect.poll(async () => { const s = await story(page); return s.line === 1 && !s.skip && (s.choices?.length ?? 0) > 0; }, { timeout: 15_000 }).toBe(true);
  await settle(page);

  // Assert: no effect, no shake, no flash.
  expect((await story(page)).effects).toEqual({ shake: 0, flash: 0 });
  expect((await sound(page)).plays.sfx_cue).toBeUndefined();
  expect(errors).toEqual([]);
});

test('@sound skip that goes on and stops within one frame still brings the music of the page it stopped on', async ({ page }) => {
  // Arrange: a seen scene whose second page, a choice, brings other music.
  const errors = await cueStory(page, { seen: true, pack: CUE_TURN_PACK, id: CUE_TURN });
  await expect.poll(async () => (await sound(page)).music).toBe('bgm_cue');
  await complete(page);

  // Act: skip on, and one frame long enough for its step (a slow device, or a short skip interval):
  // the choice page comes in and stops skip before the screen's own check ever saw it on.
  await page.evaluate(() => {
    const scene = window.__phaserGame!.scene.getScene('Story');
    (scene as unknown as { box: { setSkip(on: boolean): void } }).box.setSkip(true);
    scene.events.emit('update', scene.time.now, 10_000);
  });

  // Assert: on the choice page with skip off, and its music asked for.
  await expect.poll(async () => { const v = await story(page); return v.line === 1 && !v.skip; }).toBe(true);
  expect(await story(page)).toMatchObject({ music: 'bgm_cue_b', musicAsks: 2 });
  await expect.poll(async () => (await sound(page)).music).toBe('bgm_cue_b');
  expect(errors).toEqual([]);
});

test('@sound 소리 turned on from the story\'s menu: the script\'s next effect sounds at once', async ({ page }) => {
  // Arrange: the story opens under 소리 끄기, so it prepares nothing.
  const errors = await cueStory(page, { settings: { sound: 'off' } });
  expect(await sound(page)).toMatchObject({ level: 'off', device: 'none' });

  // Act: 소리 보통 from the story's own menu, then the page with [효과음: sfx_cue].
  await pickSound(page, 'normal', undefined, undefined, 'story');
  await expect.poll(async () => (await sound(page)).device).toBe('running');
  await next(page);

  // Assert: that first cue sounds (it is not lost to a load it only then starts).
  await expect.poll(async () => (await sound(page)).plays.sfx_cue).toBe(1);
  expect((await story(page)).effects).toEqual({ shake: 1, flash: 1 });
  expect(errors).toEqual([]);
});

test('@sound under 화면 흔들림 끄기 the story does not shake, but it still flashes and sounds', async ({ page }) => {
  // Arrange
  const errors = await cueStory(page, { settings: { shake: 'off' } });
  await expect.poll(async () => (await sound(page)).music).toBe('bgm_cue');

  // Act
  await next(page);

  // Assert
  await expect.poll(async () => (await sound(page)).plays.sfx_cue).toBe(1);
  expect((await story(page)).effects).toEqual({ shake: 0, flash: 1 });
  expect(errors).toEqual([]);
});

test('@sound a page shown under the menu keeps its cues until the menu closes', async ({ page }) => {
  // Arrange
  const errors = await cueStory(page, { pack: CUE_PICK_PACK, id: CUE_PICK });
  const s = await choicesUp(page);

  // Act: the choice and 메뉴 in one go: the next page comes in behind the menu.
  await tapsAtOnce(page, [s.choices![0].rect, s.targets.menu.rect]);
  await expect.poll(async () => { const v = await story(page); return v.line === 1 && v.gameMenu !== null; }).toBe(true);
  await settle(page);

  // Assert: nothing sounded or shook under the menu.
  expect((await story(page)).effects).toEqual({ shake: 0, flash: 0 });
  expect((await sound(page)).plays.sfx_cue).toBeUndefined();

  // Act: the menu closes.
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await story(page)).gameMenu).toBeNull();

  // Assert: the page's cues, once.
  await expect.poll(async () => (await sound(page)).plays.sfx_cue).toBe(1);
  expect((await story(page)).effects).toEqual({ shake: 1, flash: 0 });
  expect(errors).toEqual([]);
});
