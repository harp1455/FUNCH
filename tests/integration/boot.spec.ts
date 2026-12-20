// Playwright: the single-file build opened from disk, driven through the
// game-state hook (src/hook.ts). npm run smoke runs only the @boot test.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const build = (query: string): string => `${pathToFileURL(resolve('dist-single/index.html')).href}?${query}`;

/** Opens the build and collects every page error and console error. */
async function open(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(build(query));
  // Until the game installs its hook, window.game is the canvas (an element's id is a window
  // property), so wait for the hook itself: a library may start after the page has loaded.
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  return errors;
}

/**
 * Steps the game until `scene` is active. Boot loads the content pack and the save before it
 * starts the first screen, and that work is asynchronous (IndexedDB, storage), so it finishes
 * between steps rather than within a fixed number of them.
 */
async function stepUntil(page: Page, scene: string): Promise<void> {
  await expect.poll(async () => {
    await page.evaluate(() => window.game!.step(1));
    return page.evaluate(() => window.game!.scene);
  }).toBe(scene);
}

test('@boot landscape 1920x1080', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const errors = await open(page, 'manual=1');
  await stepUntil(page, 'Title'); // Boot -> Title
  const size = await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('#game')!;
    return { w: c.width, h: c.height };
  });
  expect(size).toEqual({ w: 1920, h: 1080 });
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('ko'); // the game's text is Korean
  mkdirSync('production/qa/evidence', { recursive: true });
  await page.screenshot({ path: 'production/qa/evidence/t01-title.png' });
  expect(errors).toEqual([]);
});

test('@boot a wide screen keeps the 16:9 safe area centred', async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 1080 });
  const errors = await open(page, 'manual=1');
  await stepUntil(page, 'Title');
  const s = await page.evaluate(() => window.game!.state as { scene: string; view: { x: number; w: number } });
  expect(s.scene).toBe('Title');
  expect(s.view.w).toBeGreaterThan(1920);
  expect(s.view.x).toBeCloseTo(-(s.view.w - 1920) / 2, 5);
  expect(errors).toEqual([]);
});

// Every scene is built since Task 14b, so an unknown key stands in for "no such scene".
test('@boot ?scene= falls back to Title for an unknown scene', async ({ page }) => {
  const errors = await open(page, 'manual=1&scene=Nowhere');
  await stepUntil(page, 'Title');
  expect(errors).toEqual([]);
});

/** The seed this launch plays with (window.game.state.seed, R30). */
async function seedOf(page: Page, query: string): Promise<number> {
  await open(page, query);
  await stepUntil(page, 'Title');
  return page.evaluate(() => (window.game!.state as { seed: number }).seed);
}

test('@boot ?seed= picks the seed; without it every launch draws a fresh one (R30)', async ({ browser }) => {
  // The fresh seed comes from crypto.getRandomValues. Each launch gets a source with a known value
  // (T-02: two truly random draws could, very rarely, be equal), so the check is that every launch
  // draws its own and plays with it, and that ?seed= does not draw at all.
  const seeds: number[] = [];
  const draws: number[] = [];
  for (const [query, value] of [['manual=1&seed=7', 1111], ['manual=1', 2222], ['manual=1', 3333]] as const) {
    const page = await browser.newPage();
    await page.addInitScript((v: number) => {
      (window as unknown as { __draws: number }).__draws = 0;
      crypto.getRandomValues = (<T extends ArrayBufferView | null>(a: T): T => {
        (window as unknown as { __draws: number }).__draws++;
        if (a instanceof Uint32Array) a.fill(v);
        return a;
      }) as typeof crypto.getRandomValues;
    }, value);
    seeds.push(await seedOf(page, query));
    draws.push(await page.evaluate(() => (window as unknown as { __draws: number }).__draws));
    await page.close();
  }
  expect(seeds).toEqual([7, 2222, 3333]); // config seed 0: a new seed each launch, from the source
  expect(draws).toEqual([0, 1, 1]);
});

test('@boot a failure while booting shows a plain error line instead of a black screen', async ({ page }) => {
  // Fault injection, test only: picking the launch seed (R30) throws inside Boot.
  await page.addInitScript(() => {
    crypto.getRandomValues = () => { throw new Error('test fault'); };
  });
  await page.setViewportSize({ width: 1920, height: 1080 });
  const errors = await open(page, 'manual=1');
  await expect.poll(async () => {
    await page.evaluate(() => window.game!.step(1));
    return page.evaluate(() => (window.game!.state as { boot?: { error: string } }).boot?.error ?? null);
  }).not.toBeNull();
  await page.evaluate(() => window.game!.step(2));
  expect(await page.evaluate(() => window.game!.scene)).toBe('Boot');
  mkdirSync('production/qa/evidence', { recursive: true });
  await page.screenshot({ path: 'production/qa/evidence/final-boot-error.png' });
  // Logged once as a boot error; nothing escaped uncaught.
  expect(errors).toHaveLength(1);
  expect(errors[0]).toMatch(/^boot: /);
});
