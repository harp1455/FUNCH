// Playwright: 공공장소 가리기 and a seen CG as the rooms' backdrop (통합 할 일 9 §4, spec
// docs/superpowers/specs/2026-12-28-cg-viewing-design.md; src/scenes/stageBackdrop.ts, AlbumScene,
// LobbyScene, CareScene, StoryScene, GalleryScene, core/album.ts albumStage). The album viewer's
// 배경으로 makes the CG shown the lobby's and care room's backdrop (a copy drawn from it; after a
// restart the rooms read it from the device); 가리기 hides CGs and thumbnails everywhere and puts
// the rooms back on their place. Plain test pictures only (colour bands, no figure).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, seed, seedPack, seedSave, state as stateOf, tap, tapsAtOnce } from './game';
import { complete, settle } from './play';
import { png } from './pictures';
import type { AlbumView, GameMenuView, Screen, Screens } from './screens';

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
const album = async (page: Page): Promise<AlbumView> => (await state(page)).album!;

const COPY = 'stage~cg';
const scene = (id: string): object => ({ id, kind: 'story', requires: [], script: id, onComplete: {} });
/** Where stg_a's first page stands (data/backdrops.json names its picture). */
const PLACE_WORDS = '지부 1층 사무실, 아침';
const TEASER = '[가리기 시험 예고]';
/**
 * Test-only story scenes with CGs: stg_a (wide, then tall), stg_b (one more), stg_u (never seen in
 * these checks), stg_c (a choice, then a CG); and a teaser line for the base 결속 장면 ijun_adult_1's locked card.
 */
const PACK = {
  id: 'test_stage', version: '0.1.5',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [],
  scenes: { stg_a: scene('stg_a'), stg_b: scene('stg_b'), stg_u: scene('stg_u'), stg_c: scene('stg_c') },
  scripts: {
    stg_a: [{ text: '[배경 시험 A0]', bg: PLACE_WORDS, cg: 'cg_stg_wide' }, { text: '[배경 시험 A1]', cg: 'cg_stg_tall' }, { text: '[배경 시험 A2]', cg: '' }],
    stg_b: [{ text: '[배경 시험 B0]', cg: 'cg_stg_b' }],
    stg_u: [{ text: '[배경 시험 U0]', cg: 'cg_stg_u' }],
    stg_c: [
      { text: '[가림 시험 선택]', bg: PLACE_WORDS, choice: [{ text: '[고르기]', goto: 1 }] },
      { text: '[가림 시험 C1]', cg: 'cg_stg_b' },
      { text: '[가림 시험 끝]', end: true },
    ],
  },
  scriptTeasers: { ijun_adult_1: TEASER },
};
const ART: Record<string, { data: Buffer }> = {
  'cg_stg_wide.png': { data: png(64, 36) },
  'cg_stg_tall.png': { data: png(18, 32, 120) },
  'cg_stg_b.png': { data: png(2400, 1200, 160) }, // over STAGE_MAX's 1920 wide: its copy is shrunk
  'cg_stg_u.png': { data: png(32, 18, 60) },
  // 회상's pictures of two base 결속 장면: the seen one's thumbnail, the locked one's tease.
  'thumb_taeho_adult_1.png': { data: png(48, 27, 90) },
  'thumb_ijun_adult_1.png': { data: png(48, 27, 140) },
};

type Gate = {
  hold: boolean; waiting: (() => void)[]; reads: string[][]; made: string[]; gone: string[];
  /** While set, a picture given a blob address waits in `decoding` before it decodes (holdDecodes). */
  decode: boolean; decoding: (() => void)[];
  /** The device reads (ctx.storyArt.read) since watchDevice; while `after` is set each waits in `afterHeld` once it has its addresses. */
  device: number; after: boolean; afterHeld: (() => void)[];
};
type GateWindow = Window & { __stageGate: Gate };

/**
 * Before the game loads: every story-picture read passes a gate (the slow-device seam
 * window.__funchArtDelay) that holds it while `hold` is set, and the blob addresses made and let go
 * are counted; while `decode` is set (holdDecodes), a picture given a blob address waits before it
 * decodes. Call before begin.
 */
async function withGate(page: Page, hold: boolean): Promise<void> {
  await page.addInitScript(h => {
    const w = window as GateWindow;
    w.__stageGate = { hold: h, waiting: [], reads: [], made: [], gone: [], decode: false, decoding: [], device: 0, after: false, afterHeld: [] };
    w.__funchArtDelay = keys => {
      const g = w.__stageGate;
      g.reads.push([...keys]);
      return g.hold ? new Promise<void>(go => g.waiting.push(go)) : Promise.resolve();
    };
    const make = URL.createObjectURL.bind(URL), drop = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (o: Blob | MediaSource) => { const u = make(o); w.__stageGate.made.push(u); return u; };
    URL.revokeObjectURL = (u: string) => { w.__stageGate.gone.push(u); drop(u); };
    // Each image's latest address: a held one goes on only if nothing (the game stopping it) came after.
    const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
    const last = new WeakMap<HTMLImageElement, number>();
    let n = 0;
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      configurable: true,
      get(this: HTMLImageElement) { return src.get!.call(this); },
      set(this: HTMLImageElement, v: string) {
        const mine = ++n, g = w.__stageGate;
        last.set(this, mine);
        if (g.decode && v.startsWith('blob:')) g.decoding.push(() => { if (last.get(this) === mine) src.set!.call(this, v); });
        else src.set!.call(this, v);
      },
    });
  }, hold);
}
const gate = (page: Page): Promise<Gate> => page.evaluate(() => {
  const g = (window as GateWindow).__stageGate;
  return {
    hold: g.hold, waiting: g.waiting.map(() => () => {}), reads: g.reads, made: g.made, gone: g.gone,
    decode: g.decode, decoding: [], device: g.device, after: g.after, afterHeld: [],
  };
});
/** Counts the device reads from now on, and holds each once it has its addresses while the gate's `after` is set. */
const watchDevice = (page: Page): Promise<void> => page.evaluate(() => {
  const g = (window as GateWindow).__stageGate;
  type Art = { read(keys: readonly string[]): Promise<Record<string, string>> };
  const art = (window as unknown as { __phaserGame: { registry: { get(k: string): { storyArt: Art } } } }).__phaserGame.registry.get('ctx').storyArt;
  const read = art.read.bind(art);
  art.read = async keys => {
    g.device++;
    const urls = await read(keys);
    if (g.after) await new Promise<void>(go => g.afterHeld.push(go));
    return urls;
  };
});
/** How many device reads are held after they came back. */
const afterHeld = (page: Page): Promise<number> => page.evaluate(() => (window as GateWindow).__stageGate.afterHeld.length);
/** Lets every device read held after it came back go on (and no longer holds new ones). */
const letAfter = (page: Page): Promise<void> => page.evaluate(() => {
  const g = (window as GateWindow).__stageGate;
  g.after = false;
  for (const go of g.afterHeld.splice(0)) go();
});
/** Records, from now on, each texture added whose key is one of `keys` (read with added). */
const trackAdded = (page: Page, keys: string[]): Promise<void> => page.evaluate(ks => {
  const w = window as unknown as { __stageAdded: string[]; __phaserGame: { textures: { on(e: string, f: (k: string) => void): void } } };
  w.__stageAdded = [];
  w.__phaserGame.textures.on('addtexture', (k: string) => { if (ks.includes(k)) w.__stageAdded.push(k); });
}, keys);
/** The textures trackAdded saw added. */
const added = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __stageAdded: string[] }).__stageAdded);
/** Forgets the blob addresses counted so far. */
const forgetBlobs = (page: Page): Promise<void> => page.evaluate(() => {
  const g = (window as GateWindow).__stageGate;
  g.made.length = 0;
  g.gone.length = 0;
});
const waitingReads = async (page: Page): Promise<number> => page.evaluate(() => (window as GateWindow).__stageGate.waiting.length);
/** Lets every held read go (and no longer holds new ones). */
const letGo = (page: Page): Promise<void> => page.evaluate(() => {
  const g = (window as GateWindow).__stageGate;
  g.hold = false;
  for (const go of g.waiting.splice(0)) go();
});
/** Holds every picture given a blob address from now on before it decodes (the game being idle, only story pictures get one). */
const holdDecodes = (page: Page): Promise<void> => page.evaluate(() => { (window as GateWindow).__stageGate.decode = true; });
const heldDecodes = (page: Page): Promise<number> => page.evaluate(() => (window as GateWindow).__stageGate.decoding.length);
/** Lets every held picture decode (and no longer holds new ones). */
const letDecode = (page: Page): Promise<void> => page.evaluate(() => {
  const g = (window as GateWindow).__stageGate;
  g.decode = false;
  for (const go of g.decoding.splice(0)) go();
});
/** The blob addresses made and not let go yet. */
const leftBlobs = async (page: Page): Promise<string[]> => {
  const g = await gate(page);
  return g.made.filter(u => !g.gone.includes(u));
};

/** True while the game's texture manager holds `key`. */
const hasTexture = (page: Page, key: string): Promise<boolean> =>
  page.evaluate(k => (window as unknown as { __phaserGame: { textures: { exists(k: string): boolean } } }).__phaserGame.textures.exists(k), key);
/** The size of texture `key`'s picture. */
const textureSize = (page: Page, key: string): Promise<{ w: number; h: number }> => page.evaluate(k => {
  const src = (window as unknown as { __phaserGame: { textures: { get(k: string): { getSourceImage(): { width: number; height: number } } } } })
    .__phaserGame.textures.get(k).getSourceImage();
  return { w: src.width, h: src.height };
}, key);

/** Seeds the pack, a save that has seen `seen`, and `settings`, then opens `at` (with `query` added). */
async function begin(page: Page, seen: string[], at: Screen, settings: Record<string, string> = {}, query = ''): Promise<string[]> {
  await seedPack(page, PACK, ART);
  await seed(page, seedSave({ seenScenes: seen }));
  await page.evaluate(s => localStorage.setItem('funch.settings', JSON.stringify(s)), settings);
  const errors = await open(page, `scene=${at}${query}`);
  await arrive(page, at);
  return errors;
}

/** The settings as stored. */
const stored = (page: Page): Promise<{ cover?: string; stageCg?: string }> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('funch.settings') ?? '{}') as { cover?: string; stageCg?: string });

/**
 * Opens the menu of the screen up (`view` gives its menu summary, `menu` its plate), pages its rows
 * down until `<key>-<step>` is in view, taps it and closes the menu.
 */
async function setInMenu(
  page: Page, menu: () => Promise<{ rect: { x: number; y: number; w: number; h: number } }>, view: () => Promise<GameMenuView | null>,
  key: string, step: string, shot?: string, before?: (m: GameMenuView) => void,
): Promise<void> {
  await tap(page, (await menu()).rect);
  await pickInMenu(page, view, key, step, shot, before);
}
/** setInMenu in a menu that is already open (or opening). */
async function pickInMenu(
  page: Page, view: () => Promise<GameMenuView | null>, key: string, step: string, shot?: string, before?: (m: GameMenuView) => void,
): Promise<void> {
  await expect.poll(view).not.toBeNull();
  await settle(page);
  const m0 = (await view())!, first = m0['textSpeed-normal'].rect;
  const box = (await page.locator('#game').boundingBox())!, v = (await state(page)).view, k = box.width / v.w;
  await page.mouse.move(box.x + (first.x + first.w / 2 - v.x) * k, box.y + (first.y + first.h / 2 - v.y) * k);
  await expect.poll(async () => {
    if ((await view())![`${key}-${step}`]) return true;
    await page.mouse.wheel(0, 120);
    return false;
  }, { timeout: 10_000, intervals: [300] }).toBe(true);
  await settle(page);
  if (shot) await page.screenshot({ path: `${EVIDENCE}/${shot}` });
  before?.((await view())!);
  await tap(page, (await view())![`${key}-${step}`].rect);
  await expect.poll(async () => (await view())![`${key}-${step}`].selected).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(view).toBeNull();
}
const albumMenu = (page: Page): [() => Promise<{ rect: { x: number; y: number; w: number; h: number } }>, () => Promise<GameMenuView | null>] =>
  [async () => (await album(page)).targets.menu, async () => (await album(page)).gameMenu];
const lobbyMenu = (page: Page): [() => Promise<{ rect: { x: number; y: number; w: number; h: number } }>, () => Promise<GameMenuView | null>] =>
  [async () => (await state(page)).lobby!.buttons.menu, async () => (await state(page)).lobby!.gameMenu];

/** Waits until every card of the album page is painted (or covered) and returns the album. */
async function painted(page: Page): Promise<AlbumView> {
  await expect.poll(async () => {
    const a = await album(page);
    return a.ready && !a.painting && Object.values(a.cards).every(c => c.face !== 'loading');
  }, { timeout: 20_000 }).toBe(true);
  return album(page);
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@stage 배경으로 in the album viewer stands the lobby and the care room on that CG at once; the card says 배경', async ({ page }) => {
  // Arrange: an album of stg_a's two CGs, the viewer on the first.
  const errors = await begin(page, ['stg_a'], 'Album');
  let a = await painted(page);
  await tap(page, a.cards.cg_stg_wide.rect);
  await expect.poll(async () => (await album(page)).viewer?.shown).toBe(true);
  a = await album(page);
  expect(a.viewer!.stage).toMatchObject({ enabled: true, label: '배경으로' });

  // Act: 배경으로.
  await tap(page, a.viewer!.stage.rect);

  // Assert: kept, said, the button turned, and the copy drawn there and then from the CG shown.
  await expect.poll(async () => (await album(page)).viewer!.stage.label).toBe('배경 해제');
  a = await album(page);
  expect(a.stageCg).toBe('cg_stg_wide');
  expect(a.toast).toEqual(['로비와 케어 방의 배경으로 정했어요']);
  expect((await stored(page)).stageCg).toBe('cg_stg_wide');
  expect(await hasTexture(page, COPY)).toBe(true);
  expect(await textureSize(page, COPY)).toEqual({ w: 64, h: 36 }); // small already: never grown
  await settle(page);
  await page.screenshot({ path: `${EVIDENCE}/album-viewer-stage.png` });
  await tap(page, a.viewer!.close.rect);
  await expect.poll(async () => (await album(page)).viewer).toBeNull();
  a = await painted(page);
  expect(a.cards.cg_stg_wide.stage).toBe(true);
  expect(a.cards.cg_stg_tall.stage).toBe(false);
  await expect.poll(async () => (await album(page)).toast, { timeout: 10_000 }).toBeNull();
  await page.screenshot({ path: `${EVIDENCE}/album-stage-mark.png` });

  // The lobby, then the care room: on the copy as they open, no read, no whole CG.
  await page.keyboard.press('Escape');
  await arrive(page, 'Gallery');
  await page.keyboard.press('Escape');
  const l = (await arrive(page, 'Lobby')).lobby!;
  expect(l.backdrop).toEqual({ texture: COPY, cg: 'cg_stg_wide', pick: 'cg_stg_wide' });
  expect(await hasTexture(page, 'cg_stg_wide')).toBe(false);
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/lobby-cg-backdrop.png` });
  await tap(page, l.buttons.care.rect);
  const c = (await arrive(page, 'Care')).care!;
  expect(c.backdrop).toEqual({ texture: COPY, cg: 'cg_stg_wide', pick: 'cg_stg_wide' });
  await settle(page);
  await page.screenshot({ path: `${EVIDENCE}/care-cg-backdrop.png` });

  // 가리기 from the care room's menu: its place at once.
  await setInMenu(page, async () => (await state(page)).care!.menu, async () => (await state(page)).care!.gameMenu, 'cover', 'on');
  expect((await state(page)).care!.backdrop).toMatchObject({ cg: null, pick: null });
  expect((await state(page)).care!.backdrop.texture).not.toBe(COPY);
  expect(errors).toEqual([]);
});

test('@stage 배경으로 on another CG replaces the copy: one copy, of the new pick, and the rooms stand on it', async ({ page }) => {
  // Arrange: 배경으로 on stg_a's first CG.
  const errors = await begin(page, ['stg_a'], 'Album');
  await tap(page, (await painted(page)).cards.cg_stg_wide.rect);
  await expect.poll(async () => (await album(page)).viewer?.shown).toBe(true);
  await tap(page, (await album(page)).viewer!.stage.rect);
  await expect.poll(async () => (await album(page)).viewer!.stage.label).toBe('배경 해제');
  expect(await textureSize(page, COPY)).toEqual({ w: 64, h: 36 });

  // Act: the next CG, and 배경으로 on it.
  await tap(page, (await album(page)).viewer!.next.rect);
  await expect.poll(async () => { const v = (await album(page)).viewer!; return v.shown && v.key; }).toBe('cg_stg_tall');
  expect((await album(page)).viewer!.stage.label).toBe('배경으로');
  await tap(page, (await album(page)).viewer!.stage.rect);

  // Assert: the pick and the copy follow; the lobby stands on the new one.
  await expect.poll(async () => (await album(page)).viewer!.stage.label).toBe('배경 해제');
  expect((await stored(page)).stageCg).toBe('cg_stg_tall');
  expect(await textureSize(page, COPY)).toEqual({ w: 18, h: 32 });
  await page.keyboard.press('Escape'); // the viewer
  await expect.poll(async () => (await album(page)).viewer).toBeNull();
  const a = await painted(page);
  expect(a.cards.cg_stg_wide.stage).toBe(false);
  expect(a.cards.cg_stg_tall.stage).toBe(true);
  await page.keyboard.press('Escape');
  await arrive(page, 'Gallery');
  await page.keyboard.press('Escape');
  expect((await arrive(page, 'Lobby')).lobby!.backdrop).toEqual({ texture: COPY, cg: 'cg_stg_tall', pick: 'cg_stg_tall' });
  expect(errors).toEqual([]);
});

test('@stage 배경 해제 on the backdrop CG puts the rooms back on their place and lets the copy go', async ({ page }) => {
  // Arrange: the pick cg_stg_tall kept; the lobby stands on its copy, then 회상 › 앨범, the viewer on it.
  const errors = await begin(page, ['stg_a'], 'Lobby', { stageCg: 'cg_stg_tall' });
  await expect.poll(async () => (await state(page)).lobby!.backdrop.cg, { timeout: 15_000 }).toBe('cg_stg_tall');
  expect(await hasTexture(page, COPY)).toBe(true);
  await tap(page, (await state(page)).lobby!.buttons.gallery.rect);
  await tap(page, (await arrive(page, 'Gallery')).gallery!.targets.album.rect);
  await arrive(page, 'Album');
  let a = await painted(page);
  expect(a.cards.cg_stg_tall.stage).toBe(true);
  await tap(page, a.cards.cg_stg_tall.rect);
  await expect.poll(async () => (await album(page)).viewer?.shown).toBe(true);
  expect((await album(page)).viewer!.stage.label).toBe('배경 해제');

  // Act
  await tap(page, (await album(page)).viewer!.stage.rect);

  // Assert: forgotten, said, the copy let go, the mark gone; the rooms on their place.
  await expect.poll(async () => (await album(page)).viewer!.stage.label).toBe('배경으로');
  a = await album(page);
  expect(a.stageCg).toBeNull();
  expect(a.toast).toEqual(['로비와 케어 방을 원래 배경으로 돌렸어요']);
  expect((await stored(page)).stageCg).toBeUndefined();
  expect(await hasTexture(page, COPY)).toBe(false);
  await page.keyboard.press('Escape'); // the viewer
  await expect.poll(async () => (await album(page)).viewer).toBeNull();
  expect((await painted(page)).cards.cg_stg_tall.stage).toBe(false);
  await page.keyboard.press('Escape');
  await arrive(page, 'Gallery');
  await page.keyboard.press('Escape');
  const l = (await arrive(page, 'Lobby')).lobby!;
  expect(l.backdrop).toMatchObject({ cg: null, pick: null });
  expect(l.backdrop.texture).not.toBe(COPY);
  expect(await hasTexture(page, COPY)).toBe(false);
  expect(errors).toEqual([]);
});

test('@stage after a restart the lobby reads the picked CG into a copy: its place first, never the whole CG, every address let go', async ({ page }) => {
  // Arrange: the pick kept from before, its read held at the gate.
  await withGate(page, true);
  const errors = await begin(page, ['stg_a', 'stg_b'], 'Lobby', { stageCg: 'cg_stg_b' });
  await expect.poll(() => waitingReads(page)).toBe(1);
  let l = (await state(page)).lobby!;
  expect(l.backdrop).toMatchObject({ cg: null, pick: 'cg_stg_b' }); // the room's own place while it is read
  expect(l.backdrop.texture).not.toBe(COPY);
  await forgetBlobs(page);
  await trackAdded(page, ['cg_stg_b']);

  // Act
  await letGo(page);

  // Assert: the copy, from one read; no whole CG, no address kept.
  await expect.poll(async () => (await state(page)).lobby!.backdrop.cg, { timeout: 15_000 }).toBe('cg_stg_b');
  l = (await state(page)).lobby!;
  expect(l.backdrop.texture).toBe(COPY);
  expect((await gate(page)).reads).toEqual([['cg_stg_b']]);
  expect(await hasTexture(page, 'cg_stg_b')).toBe(false);
  expect(await added(page)).toEqual([]); // not even for a moment
  expect(await textureSize(page, COPY)).toEqual({ w: 1920, h: 960 }); // 2400x1200 shrunk into 1920x1440
  await expect.poll(() => leftBlobs(page)).toEqual([]);

  // The care room has it at once: no read more.
  await tap(page, l.buttons.care.rect);
  expect((await arrive(page, 'Care')).care!.backdrop).toEqual({ texture: COPY, cg: 'cg_stg_b', pick: 'cg_stg_b' });
  expect((await gate(page)).reads).toEqual([['cg_stg_b']]);
  expect(errors).toEqual([]);
});

test('@stage a pick that is not in the album leaves the rooms on their place and reads nothing', async ({ page }) => {
  // Arrange + Act: the picked CG's scene was never seen (a 데이터 초기화 wiped it, say).
  await withGate(page, false);
  const errors = await begin(page, ['stg_a'], 'Lobby', { stageCg: 'cg_stg_u' });

  // Assert
  await settle(page);
  const l = (await state(page)).lobby!;
  expect(l.backdrop).toMatchObject({ cg: null, pick: null });
  expect(l.backdrop.texture).not.toBe(COPY);
  expect((await gate(page)).reads).toEqual([]);
  expect(await hasTexture(page, COPY)).toBe(false);
  expect(errors).toEqual([]);
});

test('@cover 가리기 in the lobby menu takes the CG backdrop away at once; a read that comes back after makes nothing; 끄기 brings it back', async ({ page }) => {
  test.setTimeout(90_000);
  // Arrange: the lobby reading its pick, held before the device read (long waits, so only 가리기 ends a read).
  await withGate(page, true);
  const errors = await begin(page, ['stg_a'], 'Lobby', { stageCg: 'cg_stg_wide' }, '&artWait=60000');
  await expect.poll(() => waitingReads(page)).toBe(1);
  await watchDevice(page);

  // Act: 가리기 on, then the read goes on.
  await setInMenu(page, ...lobbyMenu(page), 'cover', 'on');
  expect((await state(page)).lobby!.backdrop).toMatchObject({ cg: null, pick: null });
  await letGo(page);

  // Assert: both rounds' reads end before the device is asked; nothing made.
  await expect.poll(async () => (await gate(page)).reads.length).toBe(2);
  await settle(page);
  expect((await gate(page)).device).toBe(0);
  expect(await leftBlobs(page)).toEqual([]);
  expect(await hasTexture(page, COPY)).toBe(false);
  expect(await hasTexture(page, 'cg_stg_wide')).toBe(false);
  expect((await stored(page)).cover).toBe('on');

  // 끄기 reads again; 켜기 while the device read is back but held: its address let go, nothing made.
  await forgetBlobs(page);
  await page.evaluate(() => { (window as GateWindow).__stageGate.after = true; });
  await setInMenu(page, ...lobbyMenu(page), 'cover', 'off');
  await expect.poll(() => afterHeld(page)).toBe(1);
  await setInMenu(page, ...lobbyMenu(page), 'cover', 'on');
  await holdDecodes(page);
  await letAfter(page);
  await expect.poll(() => leftBlobs(page)).toEqual([]);
  await settle(page);
  expect(await heldDecodes(page)).toBe(0); // let go as it came back: no picture was given it to decode
  await letDecode(page);
  expect((await gate(page)).made.length).toBeGreaterThan(0); // the device read did give an address
  expect((await gate(page)).device).toBe(1);
  expect(await hasTexture(page, COPY)).toBe(false);
  expect(await hasTexture(page, 'cg_stg_wide')).toBe(false);
  expect((await state(page)).lobby!.backdrop).toMatchObject({ cg: null, pick: null });

  // 끄기: read again, and the room stands on it.
  await setInMenu(page, ...lobbyMenu(page), 'cover', 'off');
  await expect.poll(async () => (await state(page)).lobby!.backdrop.cg, { timeout: 15_000 }).toBe('cg_stg_wide');

  // 켜기 again with the copy up: the room's place at once.
  await setInMenu(page, ...lobbyMenu(page), 'cover', 'on');
  const l = (await state(page)).lobby!;
  expect(l.backdrop).toMatchObject({ cg: null, pick: null });
  expect(l.backdrop.texture).not.toBe(COPY);
  expect(errors).toEqual([]);
});

test('@cover 가리기 while the picked CG is decoding makes no copy when it decodes; the room stays on its place', async ({ page }) => {
  // Arrange: the lobby's read of its pick comes back, and the picture is held before it decodes.
  await withGate(page, true);
  const errors = await begin(page, ['stg_a'], 'Lobby', { stageCg: 'cg_stg_wide' }, '&artWait=60000');
  await expect.poll(() => waitingReads(page)).toBe(1);
  await holdDecodes(page);
  await letGo(page);
  await expect.poll(() => heldDecodes(page)).toBe(1);

  // Act: 가리기 on, then the picture decodes.
  await setInMenu(page, ...lobbyMenu(page), 'cover', 'on');
  await letDecode(page);

  // Assert: no copy and no whole CG; its address let go; the room on its place.
  await expect.poll(() => leftBlobs(page)).toEqual([]);
  await settle(page);
  expect(await hasTexture(page, COPY)).toBe(false);
  expect(await hasTexture(page, 'cg_stg_wide')).toBe(false);
  const l = (await state(page)).lobby!;
  expect(l.backdrop).toMatchObject({ cg: null, pick: null });
  expect(l.backdrop.texture).not.toBe(COPY);
  expect(errors).toEqual([]);
});

test('@stage a picture that does not decode within the wait is stopped and let go: no copy, the room stays on its place', async ({ page }) => {
  // Arrange: short waits; the lobby's read of its pick comes back and the picture is held before it decodes.
  await withGate(page, true);
  const errors = await begin(page, ['stg_a'], 'Lobby', { stageCg: 'cg_stg_wide' }, '&artWait=3000');
  await expect.poll(() => waitingReads(page)).toBe(1);
  await holdDecodes(page);
  await letGo(page);
  await expect.poll(() => heldDecodes(page)).toBe(1);

  // Act: the waits run out (two rounds of 3 s from the lobby's start) with the picture still held.
  await expect.poll(() => leftBlobs(page), { timeout: 15_000 }).toEqual([]);

  // Assert: its address let go while still held; once let go it makes nothing; one read only.
  await letDecode(page);
  await settle(page);
  expect(await hasTexture(page, COPY)).toBe(false);
  expect(await hasTexture(page, 'cg_stg_wide')).toBe(false);
  expect((await gate(page)).reads).toEqual([['cg_stg_wide']]);
  const l = (await state(page)).lobby!;
  expect(l.backdrop).toMatchObject({ cg: null, pick: 'cg_stg_wide' });
  expect(l.backdrop.texture).not.toBe(COPY);
  expect(errors).toEqual([]);
});

test('@cover a CG named directly as a background is hidden too', async ({ page }) => {
  const pack = structuredClone(PACK);
  pack.scripts.stg_a[0].bg = 'cg_stg_wide';
  await seedPack(page, pack, ART);
  await seed(page, seedSave({ seenScenes: [] }));
  await page.evaluate(() => localStorage.setItem('funch.settings', JSON.stringify({ cover: 'on' })));
  const errors = await open(page, 'scene=Story&script=stg_a');
  await arrive(page, 'Story');
  const { stage } = await complete(page);
  expect(stage.bg).toBeNull();
  expect(stage.backdrop).not.toBe('cg_stg_wide');
  expect(stage.layers.cg).toBe(0);
  expect(errors).toEqual([]);
});

for (const failure of ['read', 'json', 'cover']) {
  test('@cover a bad settings ' + failure + ' starts covered', async ({ page }) => {
    if (failure === 'read') await page.addInitScript(() => {
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        if (key === 'funch.settings') throw new Error('read failed');
        return get.call(this, key);
      };
    });
    await seedPack(page, PACK, ART);
    await seed(page, seedSave({ seenScenes: [] }));
    const raw = failure === 'json' ? '{' : JSON.stringify({ cover: failure === 'read' ? 'on' : 1 });
    await page.evaluate(v => localStorage.setItem('funch.settings', v), raw);
    const errors = await open(page, 'scene=Story&script=stg_a');
    await arrive(page, 'Story');
    const { stage } = await complete(page);
    expect(stage.layers.cg).toBe(0);
    expect(stage.bg).toBe(PLACE_WORDS);
    expect(errors).toEqual([]);
  });
}

test('@cover 가리기 hides a story CG: the page shows its place, and the story menu brings the CG back at once', async ({ page }) => {
  // Arrange: a story whose first page has a CG, 가리기 on.
  const errors = await begin(page, [], 'Story', { cover: 'on' }, '&script=stg_a');
  let s = await complete(page);
  expect(s.stage.cg).toBeNull();
  expect(s.stage.layers.cg).toBe(0);
  expect(s.stage.bg).toBe(PLACE_WORDS);
  expect(s.stage.backdrop).not.toBeNull();
  expect(s.stage.layers.bg).toBeGreaterThan(0);
  await settle(page);
  await page.screenshot({ path: `${EVIDENCE}/story-covered-place.png` });
  const story = async (): Promise<NonNullable<Screens['story']>> => (await state(page)).story!;

  // Act: 끄기 under the story's menu.
  await setInMenu(page, async () => (await story()).targets.menu, async () => (await story()).gameMenu, 'cover', 'off');

  // Assert: the CG is back on the same page; 켜기 takes it away again.
  s = await story();
  expect(s.stage.cg).toBe('cg_stg_wide');
  expect(s.line).toBe(0);
  await setInMenu(page, async () => (await story()).targets.menu, async () => (await story()).gameMenu, 'cover', 'on');
  expect((await story()).stage.cg).toBeNull();
  expect(errors).toEqual([]);
});

test('@cover 가리기 under a menu opened as a choice fades brings back the window CG 감상 lowered for the CG it takes away', async ({ page }) => {
  // Arrange: CG 감상 on; 메뉴 tapped as the choice fades, so the next page's new CG lowers the window under the menu.
  const errors = await begin(page, [], 'Story', { cgView: 'on' }, '&script=stg_c');
  const story = async (): Promise<NonNullable<Screens['story']>> => (await state(page)).story!;
  await expect.poll(async () => (await story()).choicesReady).toBe(true);
  const s0 = await story();
  await tapsAtOnce(page, [s0.choices![0].rect, s0.targets.menu.rect]); // in one task: no frame between
  await expect.poll(async () => (await story()).gameMenu).not.toBeNull();
  await expect.poll(async () => (await story()).lowered).toBe(true);
  expect((await story()).stage.cg).toBe('cg_stg_b');

  // Act: 가리기 on in that menu, then 닫기.
  await pickInMenu(page, async () => (await story()).gameMenu, 'cover', 'on');

  // Assert: the CG gone, and the window up over the place.
  const s = await story();
  expect(s.stage.cg).toBeNull();
  expect(s.lowered).toBe(false);
  expect(s.hidden).toBe(false);
  expect(errors).toEqual([]);
});

test('@cover 회상 shows no scene thumbnail and no locked tease under 가리기', async ({ page }) => {
  // Arrange: 태호's first 결속 장면 seen (its thumbnail installed), 이준's first locked (its thumbnail too).
  const errors = await begin(page, ['taeho_adult_1'], 'Gallery');
  let g = (await state(page)).gallery!;
  expect(g.faces.taeho_adult_1).toBe('thumb_taeho_adult_1');
  expect(g.entries.find(e => e.id === 'ijun_adult_1')).toMatchObject({ state: 'locked', preview: 'thumb', teaser: TEASER });

  // Act
  await setInMenu(page, async () => (await state(page)).gallery!.targets.menu, async () => (await state(page)).gallery!.gameMenu, 'cover', 'on');

  // Assert: drawn again at once, with neither.
  g = (await state(page)).gallery!;
  expect(g.faces.taeho_adult_1).not.toMatch(/^thumb_/);
  expect(g.entries.find(e => e.id === 'ijun_adult_1')).toMatchObject({ state: 'locked', preview: 'none', teaser: null });
  await settle(page);
  await page.screenshot({ path: `${EVIDENCE}/gallery-covered.png` });
  expect(errors).toEqual([]);
});

test('@cover the album covers every card and reads nothing under 가리기; a tap only says how to see them, and 끄기 brings the copies back', async ({ page }) => {
  // Arrange
  await withGate(page, false);
  const errors = await begin(page, ['stg_a', 'stg_b'], 'Album', { cover: 'on' });
  let a = await painted(page);

  // Assert: covered, nothing read, nothing whole.
  expect(a.covered).toBe(true);
  expect(Object.values(a.cards).map(c => c.face)).toEqual(['covered', 'covered', 'covered']);
  expect(a.painting).toBe(false);
  expect(a.whole).toEqual([]);
  expect((await gate(page)).reads).toEqual([]);
  await settle(page);
  await page.screenshot({ path: `${EVIDENCE}/album-covered.png` });

  // Act: a tap on a card.
  await tap(page, a.cards.cg_stg_wide.rect);

  // Assert: the note, no viewer.
  await expect.poll(async () => (await album(page)).toast).toEqual(['공공장소 가리기를 켜 두었어요. 메뉴 › 설정에서 끌 수 있어요.']);
  expect((await album(page)).viewer).toBeNull();

  // 끄기 under the album's menu (the menu's row kept as evidence): the copies come.
  await setInMenu(page, ...albumMenu(page), 'cover', 'off');
  a = await painted(page);
  expect(a.covered).toBe(false);
  expect(Object.values(a.cards).map(c => c.face)).toEqual(['copy', 'copy', 'copy']);
  expect((await stored(page)).cover).toBe('off');
  expect(errors).toEqual([]);
});

test('@cover 가리기 turned on while the album reads a CG cuts the read short: nothing read or made, and 끄기 reads it again', async ({ page }) => {
  // Arrange: the album reading its first card's CG, held before the device read.
  await withGate(page, true);
  const errors = await begin(page, ['stg_a'], 'Album');
  await expect.poll(() => waitingReads(page)).toBe(1);
  await watchDevice(page);
  await trackAdded(page, ['cg_stg_wide', 'cg_stg_tall']);

  // Act: 가리기 on under the album's menu, then the read goes on.
  await setInMenu(page, ...albumMenu(page), 'cover', 'on');
  await letGo(page);

  // Assert: both rounds' reads end before the device is asked; nothing whole; every card covered.
  let a = await painted(page);
  expect(a.covered).toBe(true);
  expect(Object.values(a.cards).map(c => c.face)).toEqual(['covered', 'covered']);
  expect((await gate(page)).reads).toEqual([['cg_stg_wide'], ['cg_stg_wide']]);
  expect((await gate(page)).device).toBe(0);
  expect(await added(page)).toEqual([]);
  expect(await leftBlobs(page)).toEqual([]);

  // 끄기: the cut read was no failure, so both cards' copies come.
  await setInMenu(page, ...albumMenu(page), 'cover', 'off');
  a = await painted(page);
  expect(Object.values(a.cards).map(c => c.face)).toEqual(['copy', 'copy']);
  expect(errors).toEqual([]);
});

test('@cover 가리기 turned on after the album\'s device read came back lets its address go and makes nothing; 끄기 reads it again', async ({ page }) => {
  // Arrange: the album's read of its first card's CG back from the device and held there (long waits, so only 가리기 ends it).
  await withGate(page, true);
  const errors = await begin(page, ['stg_a'], 'Album', {}, '&artWait=60000');
  await expect.poll(() => waitingReads(page)).toBe(1);
  await watchDevice(page);
  await trackAdded(page, ['cg_stg_wide', 'cg_stg_tall']);
  await page.evaluate(() => { (window as GateWindow).__stageGate.after = true; });
  await letGo(page);
  await expect.poll(() => afterHeld(page)).toBe(1);

  // Act: 가리기 on under the album's menu, then the read goes on.
  await setInMenu(page, ...albumMenu(page), 'cover', 'on');
  await holdDecodes(page);
  await letAfter(page);

  // Assert: its address let go as it came back, no picture given it, nothing whole; covered.
  let a = await painted(page);
  expect(a.covered).toBe(true);
  expect(Object.values(a.cards).map(c => c.face)).toEqual(['covered', 'covered']);
  await expect.poll(() => leftBlobs(page)).toEqual([]);
  expect(await heldDecodes(page)).toBe(0);
  expect((await gate(page)).device).toBe(1);
  expect(await added(page)).toEqual([]);
  await letDecode(page);

  // 끄기: read again, both cards' copies come.
  await setInMenu(page, ...albumMenu(page), 'cover', 'off');
  a = await painted(page);
  expect(Object.values(a.cards).map(c => c.face)).toEqual(['copy', 'copy']);
  expect(errors).toEqual([]);
});

test('@cover 가리기 turned on while the album decodes a CG makes no texture of it when it decodes; 끄기 reads it again', async ({ page }) => {
  // Arrange: the album's read of its first card's CG back, its picture held before it decodes.
  await withGate(page, true);
  const errors = await begin(page, ['stg_a'], 'Album', {}, '&artWait=60000');
  await expect.poll(() => waitingReads(page)).toBe(1);
  await trackAdded(page, ['cg_stg_wide', 'cg_stg_tall']);
  await holdDecodes(page);
  await letGo(page);
  await expect.poll(() => heldDecodes(page)).toBe(1);

  // Act: 가리기 on under the album's menu, then the picture decodes.
  await setInMenu(page, ...albumMenu(page), 'cover', 'on');
  await letDecode(page);

  // Assert: nothing whole, its address let go; covered.
  let a = await painted(page);
  expect(a.covered).toBe(true);
  expect(Object.values(a.cards).map(c => c.face)).toEqual(['covered', 'covered']);
  await expect.poll(() => leftBlobs(page)).toEqual([]);
  expect(await added(page)).toEqual([]);

  // 끄기: read again, both cards' copies come.
  await setInMenu(page, ...albumMenu(page), 'cover', 'off');
  a = await painted(page);
  expect(Object.values(a.cards).map(c => c.face)).toEqual(['copy', 'copy']);
  expect(errors).toEqual([]);
});

test('@cover the menu has a 공공장소 가리기 row, 끄기 by default, and its 켜기 is kept', async ({ page }) => {
  // Arrange
  const errors = await begin(page, ['stg_a'], 'Album');
  const [menu, view] = albumMenu(page);

  // Act
  await setInMenu(page, menu, view, 'cover', 'on', 'menu-cover-row.png', m => {
    // Assert (before the tap): off as a new install has it.
    expect(m['cover-off'].selected).toBe(true);
    expect(m['cover-on'].selected).toBe(false);
  });

  // Assert
  expect((await stored(page)).cover).toBe('on');
  expect((await album(page)).covered).toBe(true);
  expect(errors).toEqual([]);
});
