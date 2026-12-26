// Playwright: the battle guides, the 막기 ring under AUTO and the first 막기 practice, and the pause
// panel (spec docs/superpowers/specs/2026-12-26-battle-teaching-design.md §1, §3, §4). Every other
// spec plays with the guides off (game.ts open, the seam window.__funchGuide); these keep them.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive, hold, open, seed, seedSave, state, tap } from './game';
import { battle } from './play';
import type { Screens } from './screens';

const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<'blockPracticeSlow' | 'blockPracticeRetries' | 'battleFastScale', { value: number }>;
/** Every guide's id (src/core/battleGuide.ts GUIDES). */
const ALL = ['weak', 'rally', 'ult', 'heat', 'block', 'auto'];
/** A new player's save with both first companions in the party: the first hunt's first battle. */
const fresh = (): string => seedSave({ seenScenes: ['ch1_intro'], party: ['taeho', 'ijun'] });

/** Writes the guides this device has seen (localStorage funch.guides.seen) before the game loads, from the same origin as seed(). */
async function seen(page: Page, ids: string[]): Promise<void> {
  await page.evaluate(v => localStorage.setItem('funch.guides.seen', JSON.stringify(v)), ids);
}

/** The seen guides as the game stored them. */
const stored = (page: Page): Promise<string[]> => page.evaluate(() => JSON.parse(localStorage.getItem('funch.guides.seen') ?? '[]') as string[]);

/** A spot to tap on the field that is not a button (the middle of the sky). */
const FIELD = { x: 940, y: 60, w: 40, h: 40 };

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@guide the first turn holds under the weakness guide until a tap, and it does not come back', async ({ page }) => {
  await seed(page, fresh());
  const errors = await open(page, 'scene=Battle&seed=1', 1920, 1080, { guides: true });
  await arrive(page, 'Battle');
  await expect.poll(async () => (await battle(page)).guide?.id, { timeout: 15_000 }).toBe('weak');
  let b = await battle(page);
  // It lights the weak enemy's plate and a skill cell of the type it is weak to.
  expect(b.guide!.lit.length).toBeGreaterThanOrEqual(2);
  expect(b.guide!.rect.y + b.guide!.rect.h).toBeLessThan(b.guide!.lit[0].y);
  const held = { turn: b.turn, units: b.units, armed: b.armed };
  // Held: nothing moves while it is up.
  await page.waitForTimeout(800);
  b = await battle(page);
  expect({ turn: b.turn, units: b.units, armed: b.armed, guide: b.guide?.id }).toEqual({ ...held, guide: 'weak' });
  await page.screenshot({ path: `${EVIDENCE}/battle-guide-weak.png` });
  // A tap on a skill cell only closes it: the skill is not used.
  await tap(page, b.targets.skills[0].rect);
  await expect.poll(async () => (await battle(page)).guide).toBeNull();
  b = await battle(page);
  expect({ turn: b.turn, units: b.units, armed: b.armed }).toEqual(held);
  expect(await stored(page)).toEqual(['weak']);
  // The turn is the player's again: the armed skill hits.
  b = await battle(page);
  const foe = b.units.find(u => u.side === 'enemy')!;
  await tap(page, b.targets.enemies[foe.uid]);
  await expect.poll(async () => (await battle(page)).units.find(u => u.uid === foe.uid)!.hp).toBeLessThan(foe.hp);
  // Back in a new battle: the weakness guide is not shown again.
  await page.reload();
  await arrive(page, 'Battle');
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);
  await page.waitForTimeout(500);
  expect((await battle(page)).guide).toBeNull();
  expect(errors).toEqual([]);
});

test('@guide 안내 끄기 turns every guide off on this device', async ({ page }) => {
  await seed(page, fresh());
  const errors = await open(page, 'scene=Battle&seed=1', 1920, 1080, { guides: true });
  await arrive(page, 'Battle');
  await expect.poll(async () => (await battle(page)).guide?.id, { timeout: 15_000 }).toBe('weak');
  await page.waitForTimeout(400);
  await tap(page, (await battle(page)).guide!.off);
  await expect.poll(async () => (await battle(page)).guide).toBeNull();
  expect([...await stored(page)].sort()).toEqual([...ALL].sort());
  expect((await battle(page)).awaiting).toBe(true);
  expect(errors).toEqual([]);
});

test('@guide the first big attack opens the 막기 guide, then a slow practice ring that closes once more on a miss', async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, fresh());
  await seen(page, ['weak', 'rally', 'ult', 'heat', 'auto']);
  // The first hunt's second battle: the treadmill gathers for a big attack.
  const errors = await open(page, 'scene=Battle&seed=1&battle=2', 1920, 1080, { guides: true });
  let b = (await arrive<Screens>(page, 'Battle')).battle!;
  await tap(page, b.targets.auto.rect);
  await tap(page, b.targets.fast.rect);
  await expect.poll(async () => (await battle(page)).guide?.id, { timeout: 60_000 }).toBe('block');
  b = await battle(page);
  expect(b.block.ring).toBeNull(); // the ring waits for the card
  expect(b.guide!.lit.length).toBeGreaterThanOrEqual(1);
  await page.waitForTimeout(400);
  await tap(page, FIELD);
  // The practice: slower, with its line, and one more close after a miss.
  await expect.poll(async () => (await battle(page)).practice).toEqual({ pace: config.blockPracticeSlow.value, left: config.blockPracticeRetries.value });
  await page.screenshot({ path: `${EVIDENCE}/battle-block-practice.png` });
  await expect.poll(async () => (await battle(page)).practice?.left, { timeout: 15_000 }).toBe(0);
  // Untapped twice: missed, and the fight goes on.
  await expect.poll(async () => (await battle(page)).block.met, { timeout: 15_000 }).toEqual(['miss']);
  expect((await battle(page)).practice).toBeNull();
  expect(await stored(page)).toContain('block');
  expect(errors).toEqual([]);
});

test('@guide under AUTO the 막기 ring still closes, and with 막기 판정 자동 an untapped one is good', async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, fresh());
  await page.evaluate(() => localStorage.setItem('funch.settings', JSON.stringify({ textSpeed: 'normal', autoSpeed: 'normal', block: 'auto' })));
  await seen(page, ALL);
  const errors = await open(page, 'scene=Battle&seed=1&battle=2', 1920, 1080, { guides: true });
  const b = (await arrive<Screens>(page, 'Battle')).battle!;
  await tap(page, b.targets.auto.rect);
  await tap(page, b.targets.fast.rect);
  await expect.poll(async () => (await battle(page)).block.ring, { timeout: 60_000 }).not.toBeNull();
  await page.screenshot({ path: `${EVIDENCE}/battle-auto-block.png` });
  expect((await battle(page)).practice).toBeNull(); // 자동 needs no practice
  await expect.poll(async () => (await battle(page)).block.met, { timeout: 15_000 }).toEqual(['good']);
  expect(errors).toEqual([]);
});

test('@guide AUTO turned on the first time shows its note once', async ({ page }) => {
  await seed(page, fresh());
  await seen(page, ['weak', 'rally', 'ult', 'heat', 'block']);
  const errors = await open(page, 'scene=Battle&seed=1', 1920, 1080, { guides: true });
  const b = (await arrive<Screens>(page, 'Battle')).battle!;
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);
  await tap(page, b.targets.auto.rect);
  await expect.poll(async () => (await state<Screens>(page)).bounds!.some(x => x.name.startsWith('text:AUTO는 행동만'))).toBe(true);
  expect(await stored(page)).toContain('auto');
  expect((await battle(page)).guide).toBeNull(); // a note: the fight does not hold
  expect(errors).toEqual([]);
});

test('@guide the pause panel sets 막기 판정, opens the battle help, and its 토벌 포기 ends the run lost', async ({ page }) => {
  test.setTimeout(90_000);
  await seed(page, fresh());
  const errors = await open(page, 'scene=Battle&seed=1');
  let b = (await arrive<Screens>(page, 'Battle')).battle!;
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);
  await tap(page, b.targets.pause.rect);
  await expect.poll(async () => (await battle(page)).pausePanel).not.toBeNull();
  b = await battle(page);
  expect(b.pausePanel!['block-tap'].selected).toBe(true);
  await tap(page, b.pausePanel!['block-easy'].rect);
  await expect.poll(async () => (await battle(page)).pausePanel?.['block-easy'].selected).toBe(true);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('funch.settings') ?? '{}').block)).toBe('easy');
  await page.screenshot({ path: `${EVIDENCE}/battle-pause-panel.png` });
  await tap(page, b.pausePanel!.help.rect);
  await expect.poll(async () => (await battle(page)).popup).toBe(true);
  await expect.poll(async () => (await state<Screens>(page)).bounds!.some(x => x.name.startsWith('text:적이 힘을 모은'))).toBe(true);
  await page.screenshot({ path: `${EVIDENCE}/battle-pause-help.png` });
  const close = (await state<Screens>(page)).bounds!.find(x => x.name === 'button:help-close')!;
  await tap(page, close.rect);
  await expect.poll(async () => (await battle(page)).popup).toBe(false);
  expect((await battle(page)).paused).toBe(true);
  // 계속 resumes, as the pause plate does.
  await tap(page, (await battle(page)).pausePanel!.resume.rect);
  await expect.poll(async () => (await battle(page)).paused).toBe(false);
  await tap(page, (await battle(page)).targets.pause.rect);
  await expect.poll(async () => (await battle(page)).pausePanel).not.toBeNull();
  const forfeit = (await battle(page)).pausePanel!.forfeit.rect;
  await hold(page, forfeit, () => expect.poll(async () => (await state(page)).scene, { timeout: 15_000 }).toBe('Result'));
  expect((await arrive<Screens>(page, 'Result')).result!.outcome).toBe('lost');
  expect(errors).toEqual([]);
});
