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

/** Seeds the pack (with `art`) and a save that has seen `seen`, and opens `at`. */
async function begin(page: Page, seen: string[], at: 'Album' | 'Gallery' = 'Album', art = ART): Promise<string[]> {
  await seedPack(page, PACK, art);
  await seed(page, seedSave({ seenScenes: seen }));
  const errors = await open(page, `scene=${at}`);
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

  // 뒤로: back to 회상.
  await tap(page, (await album(page)).targets.back);
  await arrive(page, 'Gallery');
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
