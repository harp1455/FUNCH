// Playwright: the single-file build opened from disk, driven through the
// game-state hook (src/hook.ts). npm run smoke runs only the @boot test.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { adult } from './game';

const build = (query: string): string => `${pathToFileURL(resolve('dist-single/index.html')).href}?${query}`;

/** Opens the build and collects every page error and console error. */
async function open(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await adult(page); // past the 19+ question (adult.spec.ts asks it)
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
  // The boot mark is out of the way, so the line is what the player reads, on the navy and not on
  // black (design 2026-12-26 §3.1).
  expect(await markState(page)).toBe('hidden');
  expect(await look(page)).toEqual({ corner: NAVY, black: 0 });
  mkdirSync('production/qa/evidence', { recursive: true });
  await page.screenshot({ path: 'production/qa/evidence/final-boot-error.png' });
  // Logged once as a boot error; nothing escaped uncaught.
  expect(errors).toHaveLength(1);
  expect(errors[0]).toMatch(/^boot: /);
});

// The boot mark (design 2026-12-26 §3.1): the page's own FUNCH mark and '불러오는 중' on the navy,
// in index.html itself, so the wait for the bundle, the fonts and Boot is never a black screen.
// Boot hides it when it hands over to the first screen or draws something itself.

/** The theme's background (data/theme.json colors.bg), as `r,g,b`: the one colour behind the start. */
const NAVY = ((hex: string): string => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(','))(
  (JSON.parse(readFileSync('data/theme.json', 'utf8')) as { colors: { bg: string } }).colors.bg,
);
/** A pixel darker than this (r + g + b) counts as black: the navy itself adds up to 50. */
const BLACK_BELOW = 24;

type MarkState = 'missing' | 'hidden' | 'shown';

/** Whether the page has the mark and shows it. */
const markState = (page: Page): Promise<MarkState> => page.evaluate(() => {
  const el = document.getElementById('boot-mark');
  if (!el) return 'missing';
  return getComputedStyle(el).display === 'none' ? 'hidden' : 'shown';
});

/** Which of the mark's two lines the player can read. */
const markLines = (page: Page): Promise<{ wait: boolean; slow: boolean }> => page.evaluate(() => {
  const seen = (id: string): boolean => (document.getElementById(id)?.getClientRects().length ?? 0) > 0;
  return { wait: seen('boot-mark-wait'), slow: seen('boot-mark-slow') };
});

/** The empty page that reads each game page's screenshots (look). */
const readers = new WeakMap<Page, Page>();

/**
 * What a player would see right now: a screenshot of the page, decoded by the browser in a second,
 * empty page. `corner` is the top-left pixel as `r,g,b`; `black` the share of black pixels (0 to 1).
 */
async function look(page: Page): Promise<{ corner: string; black: number }> {
  let reader = readers.get(page);
  if (!reader) readers.set(page, reader = await page.context().newPage());
  const png = (await page.screenshot()).toString('base64');
  return reader.evaluate(async ([b64, below]) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const g = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    g.drawImage(image, 0, 0);
    const d = g.getImageData(0, 0, image.width, image.height).data;
    let black = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < below) black++;
    return { corner: `${d[0]},${d[1]},${d[2]}`, black: black / (d.length / 4) };
  }, [png, BLACK_BELOW] as const);
}

/**
 * Opens the build as it is before the game's script has run: the same page with that one script
 * taken out. What shows is what index.html draws by itself, and it stays, as on a phone where the
 * bundle is still loading or never starts.
 */
async function openWithoutGame(page: Page): Promise<void> {
  const html = readFileSync('dist-single/index.html', 'utf8');
  const from = html.indexOf('<script type="module"'), to = html.indexOf('</script>', from) + '</script>'.length;
  expect(from).toBeGreaterThan(0);
  await page.setViewportSize({ width: 1920, height: 1080 });
  // The bar's slow glow is stilled, so a screenshot is the same picture every run.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setContent(html.slice(0, from) + html.slice(to));
  expect(await page.evaluate(() => typeof window.game?.step)).toBe('undefined');
}

test('@boot before the game\'s script has run, the page already shows the FUNCH mark on the navy', async ({ page }) => {
  await openWithoutGame(page);
  expect(await markState(page)).toBe('shown');
  // Over the whole view, the canvas included, in the theme's colours.
  expect(await page.locator('#boot-mark').boundingBox()).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
  const navy = `rgb(${NAVY.split(',').join(', ')})`;
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(navy);
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('boot-mark')!).backgroundColor)).toBe(navy);
  // The wordmark, the bar under it and one line, all inside the view; the long line waits.
  expect(await markLines(page)).toEqual({ wait: true, slow: false });
  expect(await page.locator('#boot-mark-wait').textContent()).toBe('불러오는 중');
  for (const part of ['#boot-mark svg', '#boot-mark .word', '#boot-mark .bar', '#boot-mark-wait']) {
    const box = (await page.locator(part).boundingBox())!;
    expect(box.width, part).toBeGreaterThan(0);
    expect(box.x, part).toBeGreaterThanOrEqual(0);
    expect(box.y, part).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, part).toBeLessThanOrEqual(1920);
    expect(box.y + box.height, part).toBeLessThanOrEqual(1080);
  }
  // A player who asked for less motion gets a still bar.
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('#boot-mark .bar')!).animationName)).toBe('none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('#boot-mark .bar')!).animationName)).toBe('boot-mark-glow');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  mkdirSync('production/qa/evidence', { recursive: true });
  await page.screenshot({ path: 'production/qa/evidence/boot-mark.png' });
  expect(await look(page)).toEqual({ corner: NAVY, black: 0 });
});

/** Hides the mark and shows it again, as src/platform/bootMark.ts does, with the page's 20 s replaced by `ms`. */
async function showAgain(page: Page, ms: number): Promise<void> {
  await page.evaluate((wait: number) => {
    const mark = document.getElementById('boot-mark')!;
    mark.setAttribute('data-slow-after-ms', String(wait));
    mark.hidden = true;
  }, ms);
  expect(await markState(page)).toBe('hidden');
  await page.evaluate(() => { document.getElementById('boot-mark')!.hidden = false; });
  expect(await markState(page)).toBe('shown');
}

test('@boot the boot mark changes its words when the wait runs long, and starts over each time it shows again', async ({ page }) => {
  await openWithoutGame(page);
  expect(await markLines(page)).toEqual({ wait: true, slow: false });
  expect(await page.locator('#boot-mark').getAttribute('data-slow-after-ms')).toBe('20000');
  // Shown again with a wait that will not run out here: the first words.
  await showAgain(page, 600_000);
  await expect.poll(() => markLines(page)).toEqual({ wait: true, slow: false });
  // Shown again with a short wait: the words change by themselves, with no game to change them.
  await showAgain(page, 100);
  await expect.poll(() => markLines(page)).toEqual({ wait: false, slow: true });
  expect((await page.locator('#boot-mark-slow').textContent())!.replace(/\s+/g, ' ').trim())
    .toBe('시간이 걸리고 있습니다. 계속 멈춰 있으면 앱을 다시 실행해 주세요.');
  const line = (await page.locator('#boot-mark-slow').boundingBox())!, word = (await page.locator('#boot-mark svg').boundingBox())!;
  expect(line.x).toBeGreaterThanOrEqual(word.x - 1);
  expect(line.x + line.width).toBeLessThanOrEqual(word.x + word.width + 1); // wrapped under the wordmark, not wider than it
  mkdirSync('production/qa/evidence', { recursive: true });
  await page.screenshot({ path: 'production/qa/evidence/boot-mark-slow.png' });
  // Hidden and shown once more: the first words are back and the wait is counted anew.
  await showAgain(page, 600_000);
  await expect.poll(() => markLines(page)).toEqual({ wait: true, slow: false });
});

/** What the page noted while it started (watchStart). */
type StartLog = {
  /** The mark and the hook when the page had been read (DOMContentLoaded). */
  parsed: { mark: MarkState; hook: boolean } | null;
  /** The mark at the moment Phaser was created on the canvas, and when that was (ms since the page opened). */
  game: { mark: MarkState; at: number } | null;
  /** When the browser first painted the page's content, the mark (ms since the page opened), or null. */
  paintedAt: number | null;
};

/** Before the page loads: has it note the mark's state at the moments of the start that matter. */
async function watchStart(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const log: StartLog = { parsed: null, game: null, paintedAt: null };
    (window as unknown as { __start: StartLog }).__start = log;
    const mark = (): MarkState => {
      const el = document.getElementById('boot-mark');
      if (!el) return 'missing';
      return getComputedStyle(el).display === 'none' ? 'hidden' : 'shown';
    };
    document.addEventListener('DOMContentLoaded', () => {
      log.parsed = { mark: mark(), hook: typeof window.game?.step === 'function' };
    });
    // main.ts keeps the Phaser game here as soon as it has made it: from then on the canvas is Phaser's.
    let game: unknown;
    Object.defineProperty(window, '__phaserGame', {
      configurable: true,
      get: () => game,
      set: v => {
        game = v;
        log.game = { mark: mark(), at: performance.now() };
      },
    });
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) if (e.name === 'first-contentful-paint') log.paintedAt = e.startTime;
    }).observe({ type: 'paint', buffered: true });
  });
}

test('@boot the boot mark is up before the game exists and gone once the title is, and no frame on the way is black', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await watchStart(page);
  const errors = await open(page, 'manual=1');

  // The mark was there when the page had been read, was painted, and lay over the canvas when
  // Phaser took it: nothing of the game existed before the player could see the mark.
  // (The browser reports its first paint a moment after it happens, hence the wait for the note.)
  await expect.poll(() => page.evaluate(() => (window as unknown as { __start: StartLog }).__start.paintedAt)).not.toBeNull();
  const start = await page.evaluate(() => (window as unknown as { __start: StartLog }).__start);
  expect(start.parsed).toEqual({ mark: 'shown', hook: false });
  expect(start.game?.mark).toBe('shown');
  expect(start.paintedAt!).toBeLessThan(start.game!.at);

  // One frame at a time to the title, looking at the page after each. Boot does its work between
  // the frames, so how many of them it takes differs from run to run.
  const seen: { scene: string; mark: MarkState; corner: string; black: number }[] = [];
  await expect.poll(async () => {
    await page.evaluate(() => window.game!.step(1));
    const mark = await markState(page), scene = await page.evaluate(() => window.game!.scene);
    seen.push({ scene, mark, ...await look(page) });
    return scene;
  }, { timeout: 20_000 }).toBe('Title');

  // Hidden, not taken out of the page, and never back once it has gone; gone when the title is up.
  const marks = seen.map(s => s.mark);
  expect(marks).not.toContain('missing');
  const gone = marks.indexOf('hidden');
  expect(gone).toBeGreaterThanOrEqual(0);
  expect(marks.slice(gone)).toEqual(marks.slice(gone).map(() => 'hidden'));
  expect(seen.at(-1)).toMatchObject({ scene: 'Title', mark: 'hidden' });
  // Every frame of Boot is the navy from edge to edge, under the mark or without it, and the
  // title's first frame is not a black canvas either.
  const boot = seen.filter(s => s.scene === 'Boot');
  expect(boot.map(s => `${s.corner} ${s.black}`)).toEqual(boot.map(() => `${NAVY} 0`));
  expect(Math.max(...seen.map(s => s.black))).toBeLessThan(0.01);
  expect(errors).toEqual([]);
});
