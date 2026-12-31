// Shared Playwright helpers for the screen flows (flow.spec.ts, story.spec.ts): opening the
// single-file build, seeding a save or a test content pack, reading window.game.state and tapping
// world rectangles.
// The game runs in real time here (no ?manual=1): the checks poll window.game.state, which each
// scene publishes, and click world rectangles mapped onto the canvas. Every test starts in a
// new browser context, so storage starts empty unless the test seeds a save.
import { expect, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The build's address, with an optional query (no leading `?`). */
export const build = (query = ''): string => `${pathToFileURL(resolve('dist-single/index.html')).href}${query ? `?${query}` : ''}`;
/** Where screenshots are kept as evidence. */
export const EVIDENCE = 'production/qa/evidence';
/** The 16:9 safe area (docs/ui/ui-direction.md §6). */
export const SAFE = { x: 0, y: 0, w: 1920, h: 1080 };

/** The character pictures the build carries (assets/characters/, src/ui/artFiles.ts), by texture key. */
export const shippedArt: ReadonlySet<string> = new Set(existsSync(resolve('assets/characters'))
  ? readdirSync(resolve('assets/characters')).filter(f => /\.(webp|png)$/.test(f)).map(f => f.replace(/\.[^.]+$/, ''))
  : []);
/** `key` when the build carries that picture, else null. */
export const artOr = (...keys: string[]): string | null => keys.find(k => shippedArt.has(k)) ?? null;

/** The characters a new game starts with: those with no `joins` condition (data/base/characters.json). */
const roster = Object.entries(JSON.parse(readFileSync(resolve('data/base/characters.json'), 'utf8')) as Record<string, { joins?: unknown[] }>)
  .filter(([, c]) => !c.joins?.length).map(([id]) => id);
const meta = (JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as { meta: { appVersion: string; contentPackId: string } }).meta;

/** A world rectangle. */
export type Rect = { x: number; y: number; w: number; h: number };
/** A published button: its touch rect and whether it takes taps. */
export type Btn = { rect: Rect; enabled: boolean };
/** window.game.state.progress (src/scenes/ctx.ts progressSummary). */
export type ProgressSummary = {
  playerName: string; chapter: string; currency: number; party: string[];
  affection: Record<string, number>; questsDone: string[]; seenScenes: string[];
  flags: string[]; sceneBonuses: Record<string, Record<string, number>>;
  roster: string[]; fatigue: Record<string, number>; careLeft: number;
  /** The hunt in progress the save keeps (core/runSave.ts savedRun), or null. */
  run: { runId: string; index: number; status: string } | null;
};
/** What every scene's window.game.state carries; each spec adds its scenes' summaries. */
export type BaseState = {
  scene: string;
  view: Rect;
  progress: ProgressSummary | null;
  bounds?: { name: string; rect: Rect }[];
};

/** The save fields a test may override (progress as saved, not the summary). */
export type SaveOverrides = Partial<Omit<ProgressSummary, 'affection' | 'sceneBonuses' | 'fatigue' | 'careLeft' | 'run'>> & {
  affection?: Record<string, number>;
  sceneBonuses?: Record<string, Record<string, number>>;
  /** Exp by character (its level, core/growth.ts) and 강화 levels by character and stat. */
  exp?: Record<string, number>;
  upgradeLevels?: Record<string, Record<string, number>>;
  /** 히트 by character (save field fatigue) and the care chances left (v4 fields; the 3→4 migration keeps them). */
  fatigue?: Record<string, number>;
  careLeft?: number;
  /** The season fields (optional in every version; the migrations keep them): claimed rewards, earned titles and the one shown. */
  eventClaims?: string[];
  titles?: string[];
  title?: string;
  /**
   * Per hunt, by run id, its record (optional in every version): `lost` is how many runs of it were
   * lost in a row; `clears`, `best` and `medals` its wins, fewest rounds and medals ever earned (통합 15).
   */
  hunts?: Record<string, { lost?: number; clears?: number; best?: number; medals?: string[] }>;
};

/** A whole v3 save (PROGRESS_VERSION 3 is the format under test) for the base pack, with overrides. */
export function seedSave(over: SaveOverrides = {}): string {
  const zero = Object.fromEntries(roster.map(id => [id, 0]));
  return JSON.stringify({
    version: 3, chapter: 'ch1', questsDone: [], flags: [], seenScenes: [], affection: { ...zero },
    upgradeLevels: {}, sceneBonuses: {}, outfit: {}, party: [roster[0]], roster, exp: { ...zero }, currency: 0,
    playerName: '한결', ...over, ...(over.affection ? { affection: { ...zero, ...over.affection } } : {}),
  });
}

/**
 * Writes the save before the game first loads, from another page of the same file:// origin
 * (data/config.json; open() then goes to the game). Not an init script: one that touches
 * localStorage at document start sometimes leaves that document with a storage headless
 * Chromium never keeps, so the seed and everything the game saved are gone after a reload.
 */
export async function seed(page: Page, save: string): Promise<void> {
  await page.goto(pathToFileURL(resolve('data/config.json')).href);
  await page.evaluate(s => localStorage.setItem('funch.save', s), save);
}

/**
 * A content pack (seedPack) whose chapter 1 fixes no one, for the checks of a party picked freely
 * (one ally, an empty draft, any five, a lone ally in battle): 통합 8 fixes 태호 and 이준 on every
 * chapter 1 hunt (data/base/chapters.json ch1.fixed), and an empty `fixed` fixes no one. Only the
 * chapter changes: the pack also gives the base scripts (the 결속 and 이벤트 장면 dummies), so the
 * installed boot it makes stands in for nothing (core/standIn.ts) and plays as the local one does.
 * Nothing of it is in data/.
 * @example await seedPack(page, freePartyPack()); await seed(page, seedSave({ party: ['taeho'] }));
 */
export function freePartyPack(): { version: string } & Record<string, unknown> {
  const chapters = JSON.parse(readFileSync(resolve('data/base/chapters.json'), 'utf8')) as Record<string, object>;
  const scripts = JSON.parse(readFileSync(resolve('data/base/scripts.json'), 'utf8')) as Record<string, unknown>;
  return {
    id: 'test_free_party', version: '0.0.1', characters: {}, skills: {}, enemies: {}, augments: {}, upgrades: [],
    runs: {}, scenes: {}, scripts, chapters: { ch1: { ...chapters.ch1, fixed: [] } },
  };
}

/**
 * Installs `pack` (a content pack with every collection, e.g. a test-only scene) as if the
 * content update had downloaded it, before the game first loads: the pointer manifest at
 * `packs/<contentPackId>/manifest.json` and the pack at `packs/<contentPackId>/<version>/pack.json`
 * (src/core/update.ts) in the web file store, IndexedDB `funch-files` / `files`
 * (src/platform/fileStore.ts). Boot merges it over the base pack when the merge validates, else
 * boots with the base pack alone. `art` adds pictures to it (file name `<key>.<ext>` to bytes),
 * `sound` sounds (`<key>.mp3` to bytes).
 * Written from another page of the same origin, as seed() does.
 * The pack lives only in this browser context; nothing of it is in data/.
 */
export async function seedPack(
  page: Page, pack: { version: string }, art: Record<string, { data: Buffer; listed?: Buffer }> = {}, sound: Record<string, Buffer> = {},
): Promise<void> {
  const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
  const bytes = Buffer.from(JSON.stringify(pack), 'utf8');
  const entries: { path: string; data: Buffer; listed: Buffer }[] = [{ path: 'pack.json', data: bytes, listed: bytes }];
  // Pictures sit where a release puts them (src/core/distribution.ts): art/<sha12>/<key>.<ext>.
  // `listed` (default: the bytes) is what the manifest describes, so a test can install a changed file.
  for (const [name, a] of Object.entries(art)) {
    const listed = a.listed ?? a.data, [key, ext] = name.split('.');
    entries.push({ path: `art/${sha(listed).slice(0, 12)}/${key}.${ext}`, data: a.data, listed });
  }
  // Sounds likewise: sound/<sha12>/<key>.<ext> (bytes made in the check, contentServer.ts mp3).
  for (const [name, data] of Object.entries(sound)) {
    const [key, ext] = name.split('.');
    entries.push({ path: `sound/${sha(data).slice(0, 12)}/${key}.${ext}`, data, listed: data });
  }
  const manifest = {
    packId: meta.contentPackId, version: pack.version, minAppVersion: meta.appVersion,
    files: entries.map(e => ({ path: e.path, sha256: sha(e.listed), size: e.listed.length })),
  };
  const files: [string, number[]][] = [
    ...entries.map((e): [string, number[]] => [`packs/${meta.contentPackId}/${pack.version}/${e.path}`, [...e.data]]),
    [`packs/${meta.contentPackId}/manifest.json`, [...Buffer.from(JSON.stringify(manifest), 'utf8')]],
  ];
  await page.goto(pathToFileURL(resolve('data/config.json')).href);
  await page.evaluate(entries => new Promise<void>((done, fail) => {
    const req = indexedDB.open('funch-files', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files');
    req.onerror = () => fail(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('files', 'readwrite');
      for (const [path, data] of entries) tx.objectStore('files').put(new Uint8Array(data), path);
      tx.oncomplete = () => { db.close(); done(); };
      tx.onerror = () => fail(tx.error);
    };
  }), files);
}

/**
 * Answers the 19+ question for every load of the page, before the game asks it (the seam
 * window.__funchAdult, src/core/adultCheck.ts): every test starts with empty storage, so without
 * it each would meet the question first. Only the question's own spec (adult.spec.ts) leaves it out.
 */
export async function adult(page: Page): Promise<void> {
  await page.addInitScript(() => { window.__funchAdult = true; });
}

/**
 * Turns the battle guides off for every load of the page (the seam window.__funchGuide,
 * BattleScene; spec 2026-12-26-battle-teaching §7): a check not about them plays as a device that
 * has seen them all, so the first battles do not hold under a guide card. guide.spec.ts keeps them.
 */
export async function noGuides(page: Page): Promise<void> {
  await page.addInitScript(() => { window.__funchGuide = false; });
}

/**
 * Opens the build at a viewport size, collecting every page error and console error. The 19+
 * question counts as answered unless `opts.adult` is false; the battle guides are off unless
 * `opts.guides` is true.
 */
export async function open(page: Page, query = '', w = 1920, h = 1080, opts: { adult?: boolean; guides?: boolean } = {}): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setViewportSize({ width: w, height: h });
  if (opts.adult !== false) await adult(page);
  if (opts.guides !== true) await noGuides(page);
  await page.goto(build(query));
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  return errors;
}

/** window.game.state, typed as the spec's own state shape. */
export async function state<S extends BaseState>(page: Page): Promise<S> {
  return page.evaluate(() => window.game!.state as S);
}

/**
 * Waits until `scene` is active and its summary (state[scene in lower case]) says ready: 10 s, or
 * 30 s for the result screen, which says ready only once its whole reveal has played on the tween
 * clock (ResultScene.play): a frame longer than config fxTweenMaxLagMs (50 ms) moves the tweens only
 * fxTweenLagSkipMs (33 ms), so on a loaded machine (100 ms frames) a lost run's 2.25 s reveal is some
 * 70 frames and took 7–8 s.
 */
export async function arrive<S extends BaseState>(page: Page, scene: string): Promise<S> {
  const key = scene.toLowerCase();
  await expect.poll(async () => {
    const s = await state<S & Record<string, unknown>>(page);
    return s.scene === scene && (s[key] as { ready?: boolean } | undefined)?.ready === true;
  }, { timeout: scene === 'Result' ? 30_000 : 10_000 }).toBe(true);
  return state<S>(page);
}

/** The page point over the centre of a world rectangle: the canvas shows the view rectangle scaled to its CSS box. */
export async function pagePoint(page: Page, r: Rect): Promise<{ x: number; y: number }> {
  const { view } = await state(page);
  const box = (await page.locator('#game').boundingBox())!;
  const s = box.width / view.w;
  return { x: box.x + (r.x + r.w / 2 - view.x) * s, y: box.y + (r.y + r.h / 2 - view.y) * s };
}

/** Clicks the centre of a world rectangle. */
export async function tap(page: Page, r: Rect): Promise<void> {
  const p = await pagePoint(page, r);
  await page.mouse.click(p.x, p.y);
}

/**
 * Taps several world rects within one page task: synthetic mouse events on the canvas, which
 * Phaser handles as they arrive, so no frame (and no tween time) passes between the taps.
 * (page.mouse waits on the renderer for each event, about a frame each in headless Chromium.)
 * With ?manual=1 and `steps` > 0, that many game steps run right after the taps in the same task,
 * after one step just before them: Phaser 4 times tweens by the wall clock, and that step restarts
 * it, so a tween a tap starts sees only the wall time the taps and steps take. Returns that time (ms).
 */
export async function tapsAtOnce(page: Page, rects: Rect[], steps = 0): Promise<number> {
  const { view } = await state(page);
  const box = (await page.locator('#game').boundingBox())!;
  const k = box.width / view.w;
  const points = rects.map(r => ({ x: box.x + (r.x + r.w / 2 - view.x) * k, y: box.y + (r.y + r.h / 2 - view.y) * k }));
  return page.evaluate(({ pts, n }) => {
    if (n > 0) window.game!.step(1);
    const t0 = performance.now();
    const canvas = document.querySelector('#game')!;
    for (const p of pts) {
      for (const type of ['mousemove', 'mousedown', 'mouseup']) {
        canvas.dispatchEvent(new MouseEvent(type, { clientX: p.x, clientY: p.y, button: 0, buttons: type === 'mousedown' ? 1 : 0, bubbles: true }));
      }
    }
    if (n > 0) window.game!.step(n);
    return performance.now() - t0;
  }, { pts: points, n: steps });
}

/**
 * Presses the centre of a world rectangle and keeps it pressed until `done()` resolves, then lets
 * go (a danger button's hold-to-confirm). The game's clock can run slower than the wall clock in
 * a headless browser, so a hold waits for its effect instead of a fixed time.
 * @example await hold(page, abandon.rect, () => expect.poll(async () => (await state(page)).scene).toBe('Result'));
 */
export async function hold(page: Page, r: Rect, done: () => Promise<unknown>): Promise<void> {
  const p = await pagePoint(page, r);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  try {
    await done();
  } finally {
    await page.mouse.up();
  }
}

/** One button of Boot's card (src/scenes/bootCard.ts CardView). */
export type CardButton = { name: string; label: string; rect: Rect; enabled: boolean };
/** What Boot publishes while it asks or waits (window.game.state.boot). */
export type BootView = {
  step: 'adult' | 'content' | 'loading';
  /** The 19+ question's or the first download's state. */
  phase?: string;
  card?: {
    title: string; body: string; note: string;
    progress: { pct: number; line: string } | null;
    buttons: CardButton[];
    /** False just after the card was rebuilt, while it takes no taps. */
    ready: boolean;
  } | null;
  error?: string;
};

/** window.game.state.boot, or null once Boot has handed over (or while the page is between documents). */
export const bootView = (page: Page): Promise<BootView | null> =>
  page.evaluate(() => ((window.game?.state as { boot?: BootView } | undefined)?.boot ?? null)).catch(() => null);

/** Waits until Boot's card is in `phase` of `step` and takes taps, and returns what it shows. */
export async function bootCard(page: Page, step: BootView['step'], phase: string): Promise<NonNullable<BootView['card']>> {
  await expect.poll(async () => {
    const b = await bootView(page);
    return b?.step === step && b.phase === phase && !!b.card && b.card.ready;
  }, { timeout: 15_000 }).toBe(true);
  return (await bootView(page))!.card!;
}

/** Taps the button `name` of Boot's card. */
export async function tapCard(page: Page, name: string): Promise<void> {
  const button = (await bootView(page))?.card?.buttons.find(b => b.name === name);
  expect(button, `the boot card's button ${name}`).toBeTruthy();
  expect(button!.enabled, `${name} takes taps`).toBe(true);
  await tap(page, button!.rect);
}

/** Every published label and button rect lies inside the 16:9 safe area (docs/ui/ui-direction.md §6 rule 1). */
export function expectInsideSafe(s: BaseState): void {
  expect(s.bounds?.length ?? 0).toBeGreaterThan(0);
  for (const { name, rect } of s.bounds!) {
    expect(rect.x, name).toBeGreaterThanOrEqual(SAFE.x - 0.5);
    expect(rect.y, name).toBeGreaterThanOrEqual(SAFE.y - 0.5);
    expect(rect.x + rect.w, name).toBeLessThanOrEqual(SAFE.x + SAFE.w + 0.5);
    expect(rect.y + rect.h, name).toBeLessThanOrEqual(SAFE.y + SAFE.h + 0.5);
  }
}
