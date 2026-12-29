// Playwright: 기억 앨범 (통합 할 일 9 §3, spec docs/superpowers/specs/2026-12-28-cg-viewing-design.md;
// src/scenes/AlbumScene.ts, src/core/album.ts). 회상's 앨범 opens the CGs of the scenes the save has
// seen, in the order seen; each card shows a small copy painted from its CG, which is then let go;
// a tap shows the CG whole with no window, 이전/다음 and a swipe go through the album, a tap hides
// the bars, 닫기 and the back button close it. Plain test pictures only (colour bands, no figure).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, pagePoint, seed, seedPack, seedSave, state as stateOf, tap } from './game';
import { settle } from './play';
import type { AlbumView, Screens } from './screens';

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: 'Album' | 'Gallery'): Promise<Screens> => arriveAt<Screens>(page, scene);
const album = async (page: Page): Promise<AlbumView> => (await state(page)).album!;

/** A plain `w` x `h` PNG of soft colour bands, `tint` moving its blue (no figure in it). */
function png(w: number, h: number, tint = 200): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer): number => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4), sum = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    len.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const rows = Buffer.alloc(h * (1 + 3 * w));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) rows.set([90 + Math.round(140 * x / w), 120 + Math.round(100 * y / h), tint], y * (1 + 3 * w) + 1 + 3 * x);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** Eight CGs of one scene, so the album has a second page. */
const MANY = Array.from({ length: 8 }, (_, i) => `cg_alb_p${i + 1}`);
const scene = (id: string): object => ({ id, kind: 'story', requires: [], script: id, onComplete: {} });
/** Test-only story scenes with CGs: two seen first (b, then a), one never seen (c), then the eight (d). */
const PACK = {
  id: 'test_album', version: '0.1.4',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [],
  scenes: { alb_a: scene('alb_a'), alb_b: scene('alb_b'), alb_c: scene('alb_c'), alb_d: scene('alb_d') },
  scripts: {
    alb_a: [{ text: '[앨범 시험 A0]', cg: 'cg_alb_wide' }, { text: '[앨범 시험 A1]', cg: 'cg_alb_tall' }, { text: '[앨범 시험 A2]', cg: '' }],
    alb_b: [{ text: '[앨범 시험 B0]' }, { text: '[앨범 시험 B1]', cg: 'cg_alb_b' }],
    alb_c: [{ text: '[앨범 시험 C0]', cg: 'cg_alb_c' }],
    alb_d: MANY.map((cg, i) => ({ text: `[앨범 시험 D${i}]`, cg })),
  },
};
const ART: Record<string, { data: Buffer; listed?: Buffer }> = {
  'cg_alb_wide.png': { data: png(64, 36) },
  'cg_alb_tall.png': { data: png(18, 32, 120) },
  'cg_alb_b.png': { data: png(32, 18, 160) },
  'cg_alb_c.png': { data: png(32, 18, 60) },
  ...Object.fromEntries(MANY.map((k, i) => [`${k}.png`, { data: png(32, 18, 40 + 20 * i) }])),
};
/** The album's order for a save that saw b, then a, then d. */
const ORDER = ['cg_alb_b', 'cg_alb_wide', 'cg_alb_tall', ...MANY];

/** Seeds the pack (with `art`) and a save that has seen `seen`, and opens `at` (with `query` added to the address). */
async function begin(page: Page, seen: string[], at: 'Album' | 'Gallery' = 'Album', art = ART, query = ''): Promise<string[]> {
  await seedPack(page, PACK, art);
  await seed(page, seedSave({ seenScenes: seen }));
  const errors = await open(page, `scene=${at}${query}`);
  await arrive(page, at);
  return errors;
}

/** Waits until every card of the page is painted (or has given up) and returns the album. */
async function painted(page: Page): Promise<AlbumView> {
  await expect.poll(async () => {
    const a = await album(page);
    return a.ready && !a.painting && Object.values(a.cards).every(c => c.face !== 'loading');
  }, { timeout: 20_000 }).toBe(true);
  return album(page);
}

/** Drags across the view from `from` to `to` (world px), as a finger swipe. */
async function swipe(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  const a = await pagePoint(page, { ...from, w: 0, h: 0 }), b = await pagePoint(page, { ...to, w: 0, h: 0 });
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

/** The reads held back by the gate (withGate), and every read asked for. */
type Gate = { hold: boolean; waiting: { keys: string[]; go: () => void }[]; reads: string[][] };
type GateWindow = Window & {
  __artGate: Gate; __albumMax: number; __blobs: { on: boolean; made: string[]; gone: string[] };
  /** After-read holds (holdAfterRead): device reads that came back, held before the album sees them. */
  __readGate: (() => void)[];
  /** Decode holds (holdDecode): the addresses the device read gave, and the pictures held before they decode. */
  __albumUrls: Set<string>; __decodeGate: (() => void)[];
};

/**
 * Puts a gate before every whole-CG read (the slow-device seam window.__funchArtDelay): while it
 * holds, each read waits until letGo; it also counts the blob addresses made and let go once
 * __blobs.on is set. Call before begin.
 */
async function withGate(page: Page, hold = false): Promise<void> {
  await page.addInitScript((startHeld: boolean) => {
    const w = window as unknown as GateWindow;
    w.__artGate = { hold: startHeld, waiting: [], reads: [] };
    window.__funchArtDelay = keys => {
      const g = w.__artGate;
      g.reads.push([...keys]);
      return g.hold ? new Promise<void>(go => { g.waiting.push({ keys: [...keys], go }); }) : Promise.resolve();
    };
    w.__blobs = { on: false, made: [], gone: [] };
    const make = URL.createObjectURL.bind(URL), drop = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (o: Blob | MediaSource): string => { const u = make(o); if (w.__blobs.on) w.__blobs.made.push(u); return u; };
    URL.revokeObjectURL = (u: string): void => { if (w.__blobs.on) w.__blobs.gone.push(u); drop(u); };
  }, hold);
}

/** The keys of each read the gate holds now. */
const held = (page: Page): Promise<string[][]> => page.evaluate(() => (window as unknown as GateWindow).__artGate.waiting.map(r => r.keys));

/** Lets the held read `i` go on (every held read when `i` is left out). */
async function letGo(page: Page, i?: number): Promise<void> {
  await page.evaluate((at?: number) => {
    const g = (window as unknown as GateWindow).__artGate;
    const out = at === undefined ? g.waiting.splice(0) : g.waiting.splice(at, 1);
    for (const r of out) r.go();
  }, i);
}

/** Holds the reads from now on, or lets them pass. */
const holdReads = (page: Page, on: boolean): Promise<void> => page.evaluate((v: boolean) => { (window as unknown as GateWindow).__artGate.hold = v; }, on);

/** Counts, from now on, the most of `keys` that are whole textures at once (window.__albumMax). */
async function trackTextures(page: Page, keys: string[]): Promise<void> {
  await page.evaluate((ks: string[]) => {
    const w = window as unknown as GateWindow, tm = window.__phaserGame!.textures, set = new Set(ks);
    const live = new Set(ks.filter(k => tm.exists(k)));
    w.__albumMax = live.size;
    tm.on('addtexture', (k: string) => { if (set.has(k)) { live.add(k); w.__albumMax = Math.max(w.__albumMax, live.size); } });
    tm.on('removetexture', (k: string) => { live.delete(k); });
  }, keys);
}

/** Holds each device read (ctx.storyArt.read) once it has come back, until releaseHeld(page, '__readGate'). */
async function holdAfterRead(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as GateWindow;
    const art = (window.__phaserGame!.registry.get('ctx') as { storyArt: { read(k: readonly string[]): Promise<Record<string, string>> } }).storyArt;
    const read = art.read.bind(art);
    w.__readGate = [];
    art.read = async keys => { const urls = await read(keys); await new Promise<void>(go => { w.__readGate.push(go); }); return urls; };
  });
}

/** Holds the decoding of every picture a device read gives (the image's src), until releaseHeld(page, '__decodeGate'). */
async function holdDecode(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as GateWindow;
    const art = (window.__phaserGame!.registry.get('ctx') as { storyArt: { read(k: readonly string[]): Promise<Record<string, string>> } }).storyArt;
    const read = art.read.bind(art);
    w.__albumUrls = new Set();
    w.__decodeGate = [];
    art.read = async keys => { const urls = await read(keys); for (const u of Object.values(urls)) w.__albumUrls.add(u); return urls; };
    const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
    // Each image's latest src: a held one goes on only if nothing (the album stopping it) came after it.
    const last = new WeakMap<HTMLImageElement, number>();
    let n = 0;
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      configurable: true,
      get(this: HTMLImageElement) { return src.get!.call(this); },
      set(this: HTMLImageElement, v: string) {
        const mine = ++n;
        last.set(this, mine);
        if (w.__albumUrls.has(v)) w.__decodeGate.push(() => { if (last.get(this) === mine) src.set!.call(this, v); });
        else src.set!.call(this, v);
      },
    });
  });
}

/** How many are held at `gate`. */
const heldAt = (page: Page, gate: '__readGate' | '__decodeGate'): Promise<number> =>
  page.evaluate((g: string) => ((window as unknown as Record<string, (() => void)[]>)[g] ?? []).length, gate);

/** Lets everything held at `gate` go on. */
const releaseHeld = (page: Page, gate: '__readGate' | '__decodeGate'): Promise<void> =>
  page.evaluate((g: string) => { for (const go of ((window as unknown as Record<string, (() => void)[]>)[g] ?? []).splice(0)) go(); }, gate);

/** Starts counting the blob addresses made and let go (withGate). */
const countBlobs = (page: Page): Promise<void> => page.evaluate(() => { (window as unknown as GateWindow).__blobs.on = true; });

/** The blob addresses made since countBlobs that were never let go. */
const leftBlobs = (page: Page): Promise<{ made: number; left: string[] }> => page.evaluate(() => {
  const b = (window as unknown as GateWindow).__blobs;
  return { made: b.made.length, left: b.made.filter(u => !b.gone.includes(u)) };
});

/** The reads asked for since read number `from` (withGate). */
const readsSince = (page: Page, from: number): Promise<string[][]> =>
  page.evaluate((n: number) => (window as unknown as GateWindow).__artGate.reads.slice(n), from);

/** Which of `keys` are textures now, asked of the game's texture manager. */
const textures = (page: Page, keys: string[]): Promise<string[]> =>
  page.evaluate((ks: string[]) => ks.filter(k => window.__phaserGame!.textures.exists(k)), keys);

/** Steps the viewer by `by` (1: 다음, -1: 이전) `times`, waiting for each step. */
async function stepViewer(page: Page, by: 1 | -1, times: number): Promise<void> {
  for (let i = 0; i < times; i++) {
    const v = (await album(page)).viewer!;
    await tap(page, (by === 1 ? v.next : v.prev).rect);
    await expect.poll(async () => (await album(page)).viewer?.at).toBe(v.at + by);
  }
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@album 회상\'s 앨범 opens the CGs of the scenes seen, in the order seen, as small copies; 뒤로 goes back to 회상', async ({ page }) => {
  // Arrange
  const errors = await begin(page, ['alb_b', 'alb_a', 'alb_d'], 'Gallery');
  const g = (await state(page)).gallery!;
  expect(g.targets.album.enabled).toBe(true);

  // Act
  await tap(page, g.targets.album.rect);
  await arrive(page, 'Album');

  // Assert: the order seen, the unseen scene's CG left out, the first page painted and every whole CG let go.
  let a = await painted(page);
  expect(a.entries.map(e => e.key)).toEqual(ORDER);
  expect(a.entries.slice(0, 3).map(e => [e.sceneId, e.nth, e.of])).toEqual([['alb_b', 1, 1], ['alb_a', 1, 2], ['alb_a', 2, 2]]);
  expect(a).toMatchObject({ page: 0, pages: 2, whole: [] });
  expect(Object.keys(a.cards)).toEqual(ORDER.slice(0, 8));
  expect(Object.values(a.cards).every(c => c.face === 'copy')).toBe(true);
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/album-page.png` });

  // 다음 shows the second page and paints it; 이전 comes back.
  expect(a.targets.prev).toMatchObject({ enabled: false });
  await tap(page, a.targets.next!.rect);
  await expect.poll(async () => (await album(page)).page).toBe(1);
  a = await painted(page);
  expect(Object.keys(a.cards)).toEqual(ORDER.slice(8));
  expect(a.targets.next).toMatchObject({ enabled: false });
  expect(a.whole).toEqual([]);
  await tap(page, a.targets.prev!.rect);
  await expect.poll(async () => (await album(page)).page).toBe(0);

  // 뒤로: back to 회상, and the album has let go every picture it made, whole CGs and small copies.
  await tap(page, (await album(page)).targets.back);
  await arrive(page, 'Gallery');
  expect(await textures(page, [...ORDER, ...ORDER.map(k => `${k}~album`)])).toEqual([]);
  expect(errors).toEqual([]);
});

test('@album a tap shows the CG whole over the dark; 이전/다음 and a swipe go through the album; a tap hides the bars; 닫기 closes on its page', async ({ page }) => {
  // Arrange
  const errors = await begin(page, ['alb_b', 'alb_a', 'alb_d']);
  let a = await painted(page);

  // Act: the wide CG (the album's second).
  await tap(page, a.cards.cg_alb_wide.rect);

  // Assert: whole, as large as the view takes a 16:9 picture, and the only whole CG held.
  await expect.poll(async () => (await album(page)).viewer?.shown).toBe(true);
  a = await album(page);
  const view = (await state(page)).view;
  expect(a.viewer).toMatchObject({ at: 1, key: 'cg_alb_wide', chrome: true, counter: `2 / ${ORDER.length}`, note: null });
  const pic = a.viewer!.picture!;
  expect(pic.w / pic.h).toBeCloseTo(64 / 36, 2);
  expect(pic.x).toBeGreaterThanOrEqual(view.x - 1);
  expect(pic.y).toBeGreaterThanOrEqual(view.y - 1);
  expect(pic.x + pic.w).toBeLessThanOrEqual(view.x + view.w + 1);
  expect(pic.y + pic.h).toBeLessThanOrEqual(view.y + view.h + 1);
  expect(Math.max(pic.w / view.w, pic.h / view.h)).toBeCloseTo(1, 2);
  expect(a.whole).toEqual(['cg_alb_wide']);
  await settle(page);
  await page.screenshot({ path: `${EVIDENCE}/album-viewer.png` });

  // 다음: the tall one, whole; the wide one let go.
  await tap(page, a.viewer!.next.rect);
  await expect.poll(async () => { const v = (await album(page)).viewer; return v?.key === 'cg_alb_tall' && v.shown; }).toBe(true);
  a = await album(page);
  expect(a.viewer!.picture!.w / a.viewer!.picture!.h).toBeCloseTo(18 / 32, 2);
  expect(a.whole).toEqual(['cg_alb_tall']);

  // A swipe to the right goes back; one to the left on again.
  const mid = { x: view.x + view.w / 2, y: view.y + view.h / 2 };
  await swipe(page, { x: mid.x - 300, y: mid.y }, { x: mid.x + 300, y: mid.y });
  await expect.poll(async () => (await album(page)).viewer?.key).toBe('cg_alb_wide');
  await swipe(page, { x: mid.x + 300, y: mid.y }, { x: mid.x - 300, y: mid.y });
  await expect.poll(async () => (await album(page)).viewer?.key).toBe('cg_alb_tall');

  // A tap on the picture hides the bars, another shows them.
  await tap(page, { ...mid, w: 0, h: 0 });
  await expect.poll(async () => (await album(page)).viewer?.chrome).toBe(false);
  expect((await state(page)).bounds?.some(b => b.name === 'button:viewer-close')).toBe(false);
  await tap(page, { ...mid, w: 0, h: 0 });
  await expect.poll(async () => (await album(page)).viewer?.chrome).toBe(true);

  // On to the ninth CG (the second page), then 닫기: the album shows that page, and holds no whole CG.
  for (let i = 0; i < 6; i++) {
    const at = (await album(page)).viewer!.at;
    await tap(page, (await album(page)).viewer!.next.rect);
    await expect.poll(async () => (await album(page)).viewer?.at).toBe(at + 1);
  }
  expect((await album(page)).viewer!.key).toBe(ORDER[8]);
  await tap(page, (await album(page)).viewer!.close.rect);
  await expect.poll(async () => (await album(page)).viewer).toBeNull();
  a = await painted(page);
  expect(a.page).toBe(1);
  expect(a.whole).toEqual([]);
  expect(errors).toEqual([]);
});

test('@album the back button closes the viewer first, then leaves for 회상', async ({ page }) => {
  // Arrange
  const errors = await begin(page, ['alb_a']);
  const a = await painted(page);
  await tap(page, a.cards.cg_alb_tall.rect);
  await expect.poll(async () => (await album(page)).viewer?.shown).toBe(true);

  // Act + Assert
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await album(page)).viewer).toBeNull();
  expect((await state(page)).scene).toBe('Album');
  await page.keyboard.press('Escape');
  await arrive(page, 'Gallery');
  expect(errors).toEqual([]);
});

test('@album with no CG seen it says how CGs come', async ({ page }) => {
  // Arrange + Act: nothing seen.
  const errors = await begin(page, []);

  // Assert
  const a = await painted(page);
  expect(a).toMatchObject({ entries: [], pages: 1, cards: {}, targets: { prev: null, next: null } });
  expect((await state(page)).bounds?.some(b => b.name.startsWith('text:아직 모은 CG가'))).toBe(true);
  expect(errors).toEqual([]);
});

test('@album a CG whose picture cannot be read says 그림 없음, and the viewer says it could not load it', async ({ page }) => {
  // Arrange: the wide CG changed on the device, so it cannot be read.
  const errors = await begin(page, ['alb_a'], 'Album', { ...ART, 'cg_alb_wide.png': { data: Buffer.from('not the picture'), listed: png(64, 36) } });

  // Assert: its card says 그림 없음, the other is painted; the viewer says it could not load it.
  const a = await painted(page);
  expect(a.cards.cg_alb_wide.face).toBe('missing');
  expect(a.cards.cg_alb_tall.face).toBe('copy');
  await tap(page, a.cards.cg_alb_wide.rect);
  await expect.poll(async () => (await album(page)).viewer?.note).toBe('그림을 불러오지 못했어요');
  expect((await album(page)).viewer!.shown).toBe(false);
  expect(errors).toEqual([]);
});

test('@album one whole CG is read at a time: stepping fast through unread CGs holds two at most, and the CG comes back shows once', async ({ page }) => {
  // Arrange: the first page painted, then every read held.
  await withGate(page);
  const errors = await begin(page, ['alb_b', 'alb_a', 'alb_d']);
  let a = await painted(page);
  await trackTextures(page, ORDER);
  await holdReads(page, true);
  const from = (await readsSince(page, 0)).length;

  // Act: open the wide CG, step five on and five back to it while its read is held, then let the reads go.
  await tap(page, a.cards.cg_alb_wide.rect);
  await expect.poll(async () => (await album(page)).viewer?.note).toBe('불러오는 중');
  await stepViewer(page, 1, 5);
  await stepViewer(page, -1, 5);
  await expect.poll(async () => {
    await letGo(page);
    return (await album(page)).viewer?.shown;
  }).toBe(true);

  // Assert: one read was asked for, one picture is shown, and no more than two CGs were ever whole at once.
  a = await album(page);
  expect(a.viewer).toMatchObject({ key: 'cg_alb_wide', pictures: 1 });
  expect(await readsSince(page, from)).toEqual([['cg_alb_wide']]);
  expect(await held(page)).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as GateWindow).__albumMax)).toBeLessThanOrEqual(2);

  // And on: the next CG comes, still one picture; closing lets every whole CG go.
  await stepViewer(page, 1, 1);
  await expect.poll(async () => { await letGo(page); return (await album(page)).viewer?.shown; }).toBe(true);
  expect((await album(page)).viewer).toMatchObject({ key: 'cg_alb_tall', pictures: 1 });
  expect(await readsSince(page, from)).toEqual([['cg_alb_wide'], ['cg_alb_tall']]);
  expect(await page.evaluate(() => (window as unknown as GateWindow).__albumMax)).toBeLessThanOrEqual(2);
  await tap(page, (await album(page)).viewer!.close.rect);
  await expect.poll(async () => textures(page, ORDER)).toEqual([]);
  expect(errors).toEqual([]);
});

test('@album a read from a visit that was left makes nothing a texture in the next visit', async ({ page }) => {
  // Arrange: every read held; the album's first card is being read as 뒤로 is tapped.
  await withGate(page, true);
  const errors = await begin(page, ['alb_a']);
  await expect.poll(async () => held(page)).toEqual([['cg_alb_wide']]);
  await tap(page, (await album(page)).targets.back);
  await arrive(page, 'Gallery');
  await tap(page, (await state(page)).gallery!.targets.album.rect);
  await arrive(page, 'Album');
  await expect.poll(async () => held(page)).toEqual([['cg_alb_wide'], ['cg_alb_wide']]);
  await trackTextures(page, ['cg_alb_wide', 'cg_alb_tall', 'cg_alb_wide~album']);

  // Act: the first visit's read comes back.
  await letGo(page, 0);
  await page.waitForTimeout(1000);

  // Assert: nothing came of it; this visit still waits on its own read.
  expect(await page.evaluate(() => (window as unknown as GateWindow).__albumMax)).toBe(0);
  expect(await album(page)).toMatchObject({ reading: 'cg_alb_wide', cards: { cg_alb_wide: { face: 'loading' } } });

  // And this visit's own reads paint both cards, one at a time.
  await holdReads(page, false);
  await letGo(page);
  const a = await painted(page);
  expect(Object.values(a.cards).map(c => c.face)).toEqual(['copy', 'copy']);
  expect(a.whole).toEqual([]);
  expect(errors).toEqual([]);
});

test('@album a press that slides off 다음 onto a card opens nothing', async ({ page }) => {
  // Arrange
  const errors = await begin(page, ['alb_b', 'alb_a', 'alb_d']);
  const a = await painted(page);
  const from = await pagePoint(page, a.targets.next!.rect), to = await pagePoint(page, a.cards[ORDER[6]].rect);

  // Act: press 다음, slide up onto the card above it, let go there.
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();

  // Assert: no viewer (a tap on 다음 after it still turns the page, which an open viewer would stop).
  await tap(page, a.targets.next!.rect);
  await expect.poll(async () => (await album(page)).page).toBe(1);
  expect((await album(page)).viewer).toBeNull();
  expect(errors).toEqual([]);
});

test('@album a swipe in the viewer that ends on 이전 still turns the CG on', async ({ page }) => {
  // Arrange
  const errors = await begin(page, ['alb_b', 'alb_a', 'alb_d']);
  const a = await painted(page);
  await tap(page, a.cards.cg_alb_wide.rect);
  await expect.poll(async () => (await album(page)).viewer?.shown).toBe(true);
  const prev = (await album(page)).viewer!.prev.rect, view = (await state(page)).view;

  // Act: from the middle of the view, along the bottom bar, to 이전 (a swipe to the left).
  await swipe(page, { x: view.x + view.w / 2, y: prev.y + prev.h / 2 }, { x: prev.x + prev.w / 2, y: prev.y + prev.h / 2 });

  // Assert: on to the next CG, not back.
  await expect.poll(async () => (await album(page)).viewer?.at).toBe(2);
  expect(errors).toEqual([]);
});

test('@album a CG the viewer could not read before its card was painted says 그림 없음 on the card too', async ({ page }) => {
  // Arrange: the tall CG cannot be read; every read held, so the viewer asks for it before the card is painted.
  await withGate(page, true);
  const errors = await begin(page, ['alb_a'], 'Album', { ...ART, 'cg_alb_tall.png': { data: Buffer.from('not the picture'), listed: png(18, 32, 120) } });
  await expect.poll(async () => held(page)).toEqual([['cg_alb_wide']]);
  await tap(page, (await album(page)).cards.cg_alb_tall.rect);
  await expect.poll(async () => (await album(page)).viewer?.key).toBe('cg_alb_tall');

  // Act
  await holdReads(page, false);
  await letGo(page);
  await expect.poll(async () => (await album(page)).viewer?.note).toBe('그림을 불러오지 못했어요');
  await tap(page, (await album(page)).viewer!.close.rect);

  // Assert: the card says so as drawn.
  const a = await painted(page);
  expect(a.cards).toMatchObject({ cg_alb_wide: { face: 'copy' }, cg_alb_tall: { face: 'missing' } });
  expect((await state(page)).bounds?.filter(b => b.name === 'text:그림 없음')).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('@album every picture address the album reads is let go, also when the viewer asks for a CG being read', async ({ page }) => {
  // Arrange: the first card being read (held) when the viewer asks for the same CG.
  await withGate(page, true);
  const errors = await begin(page, ['alb_a']);
  await expect.poll(async () => held(page)).toEqual([['cg_alb_wide']]);
  await page.evaluate(() => { (window as unknown as GateWindow).__blobs.on = true; });
  await tap(page, (await album(page)).cards.cg_alb_wide.rect);
  await expect.poll(async () => (await album(page)).viewer?.key).toBe('cg_alb_wide');

  // Act: the card's read first, then whatever else was asked for.
  await letGo(page, 0);
  await expect.poll(async () => (await album(page)).cards.cg_alb_wide.face).toBe('copy');
  await holdReads(page, false);
  await letGo(page);
  await expect.poll(async () => (await album(page)).viewer?.shown).toBe(true);
  await tap(page, (await album(page)).viewer!.close.rect);
  await painted(page);
  await tap(page, (await album(page)).targets.back);
  await arrive(page, 'Gallery');

  // Assert: every blob address made while the album read was let go.
  const blobs = await page.evaluate(() => (window as unknown as GateWindow).__blobs);
  expect(blobs.made.length).toBeGreaterThan(0);
  expect(blobs.made.filter(u => !blobs.gone.includes(u))).toEqual([]);
  expect(errors).toEqual([]);
});

test('@album a right or middle click in the viewer is not a swipe: it leaves the CG where it is', async ({ page }) => {
  // Arrange: a swipe has turned the viewer on once.
  const errors = await begin(page, ['alb_b', 'alb_a', 'alb_d']);
  const a = await painted(page);
  await tap(page, a.cards.cg_alb_wide.rect);
  await expect.poll(async () => (await album(page)).viewer?.shown).toBe(true);
  const view = (await state(page)).view, mid = { x: view.x + view.w / 2, y: view.y + view.h / 2 };
  await swipe(page, { x: mid.x + 300, y: mid.y }, { x: mid.x - 300, y: mid.y });
  await expect.poll(async () => (await album(page)).viewer?.at).toBe(2);

  // Act: a right click and a middle click on the picture, then a plain tap (which hides the bars).
  const p = await pagePoint(page, { ...mid, w: 0, h: 0 });
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.mouse.click(p.x, p.y, { button: 'middle' });
  await tap(page, { ...mid, w: 0, h: 0 });

  // Assert: the bars are hidden by the tap, and the CG is the same.
  await expect.poll(async () => (await album(page)).viewer?.chrome).toBe(false);
  expect((await album(page)).viewer!.at).toBe(2);
  expect(errors).toEqual([]);
});

test('@album a device read that comes back after the album was left is let go and makes nothing', async ({ page }) => {
  // Arrange: the first card's read goes to the device and is held once it has come back.
  await withGate(page, true);
  const errors = await begin(page, ['alb_a']);
  await expect.poll(async () => held(page)).toEqual([['cg_alb_wide']]);
  await holdDecode(page); // under the after-read hold: any image given the late address is held, and counted
  await holdAfterRead(page);
  await countBlobs(page);
  await letGo(page);
  await expect.poll(async () => heldAt(page, '__readGate')).toBe(1);

  // Act: leave, then let the read come back.
  await tap(page, (await album(page)).targets.back);
  await arrive(page, 'Gallery');
  await trackTextures(page, ['cg_alb_wide', 'cg_alb_tall']);
  await releaseHeld(page, '__readGate');
  await page.waitForTimeout(500);

  // Assert: no image was even given the address, nothing became a texture, the address was let go.
  expect(await heldAt(page, '__decodeGate')).toBe(0);
  expect(await page.evaluate(() => (window as unknown as GateWindow).__albumMax)).toBe(0);
  const blobs = await leftBlobs(page);
  expect(blobs.made).toBeGreaterThan(0);
  expect(blobs.left).toEqual([]);
  expect(errors).toEqual([]);
});

test('@album a picture still decoding when the album is left never becomes a texture', async ({ page }) => {
  // Arrange: the first card's picture held as it decodes.
  await withGate(page, true);
  const errors = await begin(page, ['alb_a']);
  await expect.poll(async () => held(page)).toEqual([['cg_alb_wide']]);
  await holdDecode(page);
  await countBlobs(page);
  await letGo(page);
  await expect.poll(async () => heldAt(page, '__decodeGate')).toBe(1);

  // Act: leave, then let it decode.
  await tap(page, (await album(page)).targets.back);
  await arrive(page, 'Gallery');
  await trackTextures(page, ['cg_alb_wide', 'cg_alb_tall']);
  await releaseHeld(page, '__decodeGate');
  await page.waitForTimeout(500);

  // Assert
  expect(await page.evaluate(() => (window as unknown as GateWindow).__albumMax)).toBe(0);
  expect((await leftBlobs(page)).left).toEqual([]);
  expect(errors).toEqual([]);
});

test('@album a picture that decodes after the wait is over is dropped, and its card says 그림 없음', async ({ page }) => {
  // Arrange: both waits three seconds (?artWait; they run from the album's start), the first card's picture held as it decodes.
  await withGate(page, true);
  const errors = await begin(page, ['alb_a'], 'Album', ART, '&artWait=3000');
  await holdDecode(page);
  await countBlobs(page);
  await trackTextures(page, ['cg_alb_wide']);
  await expect.poll(async () => held(page)).toEqual([['cg_alb_wide']]);
  await letGo(page);
  await expect.poll(async () => heldAt(page, '__decodeGate')).toBe(1);

  // Act: the wait runs out while it decodes; then it decodes.
  await expect.poll(async () => (await album(page)).cards.cg_alb_wide.face, { timeout: 15_000 }).toBe('missing');
  expect((await leftBlobs(page)).left).toEqual([]); // given up at once: its address already let go
  await releaseHeld(page, '__decodeGate');
  await page.waitForTimeout(500);

  // Assert
  expect(await page.evaluate(() => (window as unknown as GateWindow).__albumMax)).toBe(0);
  expect((await album(page)).cards.cg_alb_wide.face).toBe('missing');
  expect((await leftBlobs(page)).left).toEqual([]);
  expect(errors).toEqual([]);
});

test('@album the viewer fits the view again when the window changes size', async ({ page }) => {
  // Arrange: the tall CG, which a taller view shows larger (a 16:9 one would fill the safe area in either).
  const errors = await begin(page, ['alb_a']);
  const a = await painted(page);
  await tap(page, a.cards.cg_alb_tall.rect);
  await expect.poll(async () => (await album(page)).viewer?.shown).toBe(true);

  // Act: a 4:3 window (the view grows above and below the safe area).
  await page.setViewportSize({ width: 1440, height: 1080 });

  // Assert: the dark covers the new view, the CG is as large as it takes, and a tap in the new strip still hides the bars.
  await expect.poll(async () => {
    const s = await state(page), ar = s.album?.viewer?.area;
    return ar !== undefined && s.view.h > 1100 && Math.abs(ar.x - s.view.x) < 1 && Math.abs(ar.y - s.view.y) < 1 && Math.abs(ar.w - s.view.w) < 1 && Math.abs(ar.h - s.view.h) < 1;
  }).toBe(true);
  const view = (await state(page)).view, pic = (await album(page)).viewer!.picture!;
  expect(pic.w / pic.h).toBeCloseTo(18 / 32, 2);
  expect(Math.max(pic.w / view.w, pic.h / view.h)).toBeCloseTo(1, 2);
  expect(pic.y).toBeGreaterThanOrEqual(view.y - 1);
  expect(pic.y + pic.h).toBeLessThanOrEqual(view.y + view.h + 1);
  await tap(page, { x: view.x + view.w / 2, y: view.y + 20, w: 0, h: 0 });
  await expect.poll(async () => (await album(page)).viewer?.chrome).toBe(false);
  expect(errors).toEqual([]);
});
