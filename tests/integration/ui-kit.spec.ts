// Playwright: the dev-only UI kit gallery (?scene=UiKit), the components every later screen uses.
// Driven in manual mode (?manual=1): only window.game.step() moves Phaser, so taps, holds and the
// typewriter are counted in exact 1/60 s steps.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { adult } from './game';

const build = (query: string): string => `${pathToFileURL(resolve('dist-single/index.html')).href}?${query}`;
type Knob = { value: number };
const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<
  'dangerHoldMs' | 'textSpeed' | 'autoWaitBaseMs' | 'autoWaitPerCharMs' | 'skipIntervalMs', Knob>;
const theme = JSON.parse(readFileSync(resolve('data/theme.json'), 'utf8')) as {
  space: number[];
  sizes: Record<'primaryW' | 'buttonH' | 'secondaryW' | 'secondaryH' | 'ghostW' | 'ghostH' | 'dangerW' | 'dangerH', number>;
};
const STEP_MS = 1000 / 60;
const EVIDENCE = 'production/qa/evidence';

type Rect = { x: number; y: number; w: number; h: number };
type KitState = {
  scene: string;
  view: Rect;
  uiKit: {
    buttons: number;
    taps: { primary: number; secondary: number; ghost: number; danger: number };
    primaryDisabled: boolean;
    currency: number;
    targets: Record<'primary' | 'secondary' | 'ghost' | 'danger' | 'dialogue' | 'backlog' | 'auto' | 'skip' | 'hide', Rect>;
    dialogue: { index: number; length: number; complete: boolean; auto: boolean; skip: boolean; hidden: boolean; speaker: string | null };
    backlogOpen: boolean;
    bounds: { name: string; rect: Rect }[];
  };
};

/** Opens the gallery at a viewport size, collecting every page error and console error. */
async function openKit(page: Page, w: number, h: number): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setViewportSize({ width: w, height: h });
  await adult(page);
  await page.goto(build('manual=1&scene=UiKit'));
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  // Boot -> UiKit: Boot's loading is asynchronous, so step until UiKit is up, then once more
  // (UiKit has then run two updates, as it did when Boot handed over synchronously).
  await expect.poll(async () => { await step(page, 1); return (await kit(page)).scene; }).toBe('UiKit');
  await step(page, 1);
  return errors;
}

async function step(page: Page, n: number): Promise<void> {
  await page.evaluate(k => window.game!.step(k), n);
}

async function kit(page: Page): Promise<KitState> {
  return page.evaluate(() => window.game!.state as KitState);
}

/** The page point of a world point: the canvas shows the view rectangle scaled to its CSS size. */
async function toPage(page: Page, wx: number, wy: number): Promise<{ x: number; y: number }> {
  const { view } = await kit(page);
  const box = (await page.locator('#game').boundingBox())!;
  const s = box.width / view.w;
  return { x: box.x + (wx - view.x) * s, y: box.y + (wy - view.y) * s };
}

/**
 * Runs n frames about 1/60 s apart in real time. Game logic moves with step() alone, but
 * Phaser 4 times tweens by the wall clock (TweenManager.getDelta uses Date.now), so a screenshot
 * of a state reached through a tween (fade-in, press spring) needs real time to pass too.
 */
async function settle(page: Page, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    await step(page, 1);
    await page.waitForTimeout(STEP_MS);
  }
}

/** Clicks the centre of a world rectangle, then lets one step run. */
async function tap(page: Page, r: Rect): Promise<void> {
  const p = await toPage(page, r.x + r.w / 2, r.y + r.h / 2);
  await page.mouse.click(p.x, p.y);
  await step(page, 1);
}

test('@uikit the gallery draws all four button variants without errors', async ({ page }) => {
  const errors = await openKit(page, 1920, 1080);
  const s = await kit(page);
  expect(s.scene).toBe('UiKit');
  expect(s.uiKit.buttons).toBe(4);
  const names = s.uiKit.bounds.map(b => b.name);
  for (const n of ['button.primary', 'button.secondary', 'button.ghost', 'button.danger', 'panel.default', 'panel.inset', 'resourceBar', 'dialogueBox']) {
    expect(names).toContain(n);
  }
  await step(page, 240); // the first line finishes typing; its next mark is showing
  expect((await kit(page)).uiKit.dialogue.complete).toBe(true);
  await settle(page, 20);
  mkdirSync(EVIDENCE, { recursive: true });
  await page.screenshot({ path: `${EVIDENCE}/t11-uikit-1920x1080.png` });
  expect(errors).toEqual([]);
});

test('@uikit a Button or Panel moved with setPosition or copyPosition keeps its face size', async ({ page }) => {
  // Phaser's Transform has a fourth position axis `w` that setPosition resets and copyPosition
  // copies; the gallery moves primary and ghost with setPosition, secondary, danger and the
  // default Panel with copyPosition from a Vector4 (w 0). The faces must keep their sizes.
  const errors = await openKit(page, 1920, 1080);
  const { targets, bounds } = (await kit(page)).uiKit;
  const z = theme.sizes, margin = theme.space[9];
  expect(targets.primary).toMatchObject({ x: margin, w: z.primaryW, h: z.buttonH });
  expect(targets.secondary).toMatchObject({ w: z.secondaryW, h: z.secondaryH });
  expect(targets.ghost).toMatchObject({ w: z.ghostW, h: z.ghostH });
  expect(targets.danger).toMatchObject({ w: z.dangerW, h: z.dangerH });
  expect(targets.secondary.x).toBe(margin + z.primaryW + theme.space[7]);
  const panel = bounds.find(b => b.name === 'panel.default')!.rect;
  expect(panel).toMatchObject({ x: margin, y: 408, w: 4 * 126 + 3 * theme.space[5] });
  expect(errors).toEqual([]);
});

test('@uikit tapping the primary button fires its onTap and counts up the currency', async ({ page }) => {
  const errors = await openKit(page, 1920, 1080);
  const before = await kit(page);
  await tap(page, before.uiKit.targets.primary);
  const after = await kit(page);
  expect(after.uiKit.taps.primary).toBe(1);
  expect(after.uiKit.currency).toBeGreaterThan(before.uiKit.currency);
  expect(errors).toEqual([]);
});

test('@uikit a disabled button ignores taps and works again once enabled', async ({ page }) => {
  const errors = await openKit(page, 1920, 1080);
  const { targets } = (await kit(page)).uiKit;
  await tap(page, targets.ghost); // the ghost toggles the primary's disabled state
  expect((await kit(page)).uiKit.primaryDisabled).toBe(true);
  await tap(page, targets.primary);
  expect((await kit(page)).uiKit.taps.primary).toBe(0);
  await step(page, 240);
  await settle(page, 20);
  await page.screenshot({ path: `${EVIDENCE}/t11-uikit-disabled-1920x1080.png` });
  await tap(page, targets.ghost);
  expect((await kit(page)).uiKit.primaryDisabled).toBe(false);
  await tap(page, targets.primary);
  expect((await kit(page)).uiKit.taps.primary).toBe(1);
  expect(errors).toEqual([]);
});

test('@uikit the danger button confirms only after the full hold', async ({ page }) => {
  const errors = await openKit(page, 1920, 1080);
  const r = (await kit(page)).uiKit.targets.danger;
  const p = await toPage(page, r.x + r.w / 2, r.y + r.h / 2);
  const holdSteps = Math.ceil(config.dangerHoldMs.value / STEP_MS);

  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await step(page, Math.floor(holdSteps / 2));
  await page.mouse.up(); // let go early: nothing happens
  await step(page, 2);
  expect((await kit(page)).uiKit.taps.danger).toBe(0);

  await page.mouse.down();
  await settle(page, holdSteps - 2);
  expect((await kit(page)).uiKit.taps.danger).toBe(0); // not yet
  await page.screenshot({ path: `${EVIDENCE}/t11-uikit-danger-hold-1920x1080.png` }); // the band has nearly filled
  await step(page, 4);
  expect((await kit(page)).uiKit.taps.danger).toBe(1); // confirmed while still held
  await page.mouse.up();
  await step(page, 2);
  expect((await kit(page)).uiKit.taps.danger).toBe(1); // letting go does not confirm twice
  expect(errors).toEqual([]);
});

test('@uikit the dialogue box completes a line on the first tap and moves on with the second', async ({ page }) => {
  const errors = await openKit(page, 1920, 1080);
  await step(page, 2);
  const s0 = (await kit(page)).uiKit;
  expect(s0.dialogue).toMatchObject({ index: 0, complete: false });
  await tap(page, s0.targets.dialogue);
  expect((await kit(page)).uiKit.dialogue).toMatchObject({ index: 0, complete: true });
  await tap(page, s0.targets.dialogue);
  const s2 = (await kit(page)).uiKit.dialogue;
  expect(s2.index).toBe(1);
  expect(s2.complete).toBe(false);
  expect(s2.speaker).toBeNull(); // narration: the name plate hides
  await tap(page, s0.targets.dialogue); // complete the narration line: two lines, wrapped by word
  expect((await kit(page)).uiKit.dialogue).toMatchObject({ index: 1, complete: true });
  await settle(page, 20);
  await page.screenshot({ path: `${EVIDENCE}/t11-uikit-narration-1920x1080.png` });
  await tap(page, s0.targets.backlog);
  expect((await kit(page)).uiKit.backlogOpen).toBe(true);
  await settle(page, 30); // past the panelIn entrance
  await page.screenshot({ path: `${EVIDENCE}/t11-uikit-backlog-1920x1080.png` });
  expect(errors).toEqual([]);
});

test('@uikit auto mode moves on only after the line is out and the auto wait has passed', async ({ page }) => {
  const errors = await openKit(page, 1920, 1080);
  const { targets, dialogue } = (await kit(page)).uiKit;
  await tap(page, targets.auto);
  expect((await kit(page)).uiKit.dialogue.auto).toBe(true);
  const typing = Math.ceil((dialogue.length * 1000) / config.textSpeed.value / STEP_MS);
  const wait = Math.ceil((config.autoWaitBaseMs.value + dialogue.length * config.autoWaitPerCharMs.value) / STEP_MS);
  await step(page, typing + wait - 5);
  expect((await kit(page)).uiKit.dialogue.index).toBe(0); // still waiting
  await step(page, 10);
  expect((await kit(page)).uiKit.dialogue).toMatchObject({ index: 1, auto: true });
  expect(errors).toEqual([]);
});

test('@uikit skip fast-forwards until a tap; hide clears the screen until a tap', async ({ page }) => {
  const errors = await openKit(page, 1920, 1080);
  const { targets } = (await kit(page)).uiKit;
  await tap(page, targets.skip);
  expect((await kit(page)).uiKit.dialogue).toMatchObject({ skip: true, complete: true });
  await step(page, 2 * Math.ceil(config.skipIntervalMs.value / STEP_MS) + 2);
  expect((await kit(page)).uiKit.dialogue.index).toBe(2); // two lines skipped through
  await tap(page, targets.dialogue); // a tap stops skipping
  const stopped = (await kit(page)).uiKit.dialogue;
  expect(stopped.skip).toBe(false);
  await step(page, 30);
  expect((await kit(page)).uiKit.dialogue.index).toBe(stopped.index);

  await tap(page, targets.hide);
  expect((await kit(page)).uiKit.dialogue.hidden).toBe(true);
  await tap(page, targets.secondary); // anywhere: the tap brings the box back and does nothing else
  const back = (await kit(page)).uiKit;
  expect(back.dialogue.hidden).toBe(false);
  expect(back.taps.secondary).toBe(0);
  expect(errors).toEqual([]);
});

test('@uikit on a 20:9 screen every component stays inside the 16:9 safe area', async ({ page }) => {
  const errors = await openKit(page, 2400, 1080);
  const s = await kit(page);
  expect(s.view.w).toBe(2400);
  expect(s.view.x).toBe(-240);
  for (const b of s.uiKit.bounds) {
    expect(b.rect.x, b.name).toBeGreaterThanOrEqual(0);
    expect(b.rect.y, b.name).toBeGreaterThanOrEqual(0);
    expect(b.rect.x + b.rect.w, b.name).toBeLessThanOrEqual(1920);
    expect(b.rect.y + b.rect.h, b.name).toBeLessThanOrEqual(1080);
  }
  await step(page, 240);
  await settle(page, 20);
  await page.screenshot({ path: `${EVIDENCE}/t11-uikit-2400x1080.png` });
  expect(errors).toEqual([]);
});
