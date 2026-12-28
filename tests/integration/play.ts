// Drivers that play a screen through for the Playwright specs, in real time (polling
// window.game.state, tapping world rects; helpers in game.ts): the story screen line by line,
// through its choices or out from its menu (story.spec.ts, loop.spec.ts, bridges.spec.ts), and a
// hunt from the lobby's 출격 to its result — AUTO battles at 2x, the first augment card of every
// pick (run.spec.ts, loop.spec.ts).
import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, state as stateOf, tap } from './game';
import { mdScript } from './mdScripts';
import type { BattleView, Screen, Screens, StoryView } from './screens';

const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<'battleFastScale' | 'medalBonus', { value: number }>;
/** The battle's 2x speed (config battleFastScale). */
const FAST = config.battleFastScale.value;

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);

/** Lets entrance and fade tweens settle before a screenshot. */
export const settle = (page: Page): Promise<void> => page.waitForTimeout(500);

// --- the story screen --------------------------------------------------------------------------

/** The story screen's summary (the Story scene must be up). */
export const story = async (page: Page): Promise<StoryView> => (await state(page)).story!;

/**
 * Waits until the current line is all out. It types itself out within a second or two; a tap
 * to hurry it would race the typewriter (a line that finished meanwhile takes the tap as "next").
 * The tap that completes a typing line is checked frame by frame in ui-kit.spec.ts.
 */
export async function complete(page: Page): Promise<StoryView> {
  await expect.poll(async () => (await story(page)).complete).toBe(true);
  return story(page);
}

/** Completes the current line, then taps once more: the next line (or the end of the scene). */
export async function next(page: Page): Promise<StoryView> {
  const s = await complete(page);
  await tap(page, s.targets.dialogue);
  await expect.poll(async () => {
    const now = (await state(page)).story;
    return now === undefined || now.done || now.line !== s.line;
  }).toBe(true);
  return story(page);
}

/** Waits until the shown choices take taps. */
export async function choicesUp(page: Page): Promise<StoryView> {
  await expect.poll(async () => (await story(page)).choicesReady, { timeout: 5_000 }).toBe(true);
  return story(page);
}

/** Moves on until line `target`, taking the first choice on the way. */
export async function advanceTo(page: Page, target: number): Promise<StoryView> {
  let s = await story(page);
  while (s.line !== target) {
    s = await complete(page);
    if (s.waitingChoice) {
      s = await choicesUp(page);
      const from = s.line;
      await tap(page, s.choices![0].rect);
      await expect.poll(async () => (await story(page)).line).not.toBe(from);
      s = await story(page);
    } else {
      s = await next(page);
    }
  }
  return s;
}

// --- the hunt ----------------------------------------------------------------------------------

/** What a hunt is made of, as data/base/runs.json defines it (`openingPick`: an augment before the first battle too). */
export type HuntDef = { battles: string[][]; augmentChoices: number; openingPick?: boolean };

/** How many augment picks a won hunt goes through. */
export const picksOf = (hunt: HuntDef): number => hunt.battles.length - 1 + (hunt.openingPick ? 1 : 0);

/** The currency a won hunt pays: its reward, and config medalBonus of it for every medal earned. */
export const paid = (hunt: { rewards: { currency: number } }, r: NonNullable<Screens['result']>): number =>
  hunt.rewards.currency + Math.floor(hunt.rewards.currency * config.medalBonus.value * r.medals.filter(m => m.earned).length);

/**
 * The augment screen is drawn over the battle it follows (§3.9: the scrim over the battle), which
 * waits paused and won underneath; every card's stat rows end inside the card.
 */
export function expectAugmentOverBattle(s: Screens): void {
  expect(s.augment!.over).toBe('Battle');
  expect(s.battle?.result).toBe('win');
  expectCardsWhole(s);
}

/** Every augment card's stat rows end inside the card. */
export function expectCardsWhole(s: Screens): void {
  const a = s.augment!;
  expect(a.statRows).toHaveLength(a.cards.length);
  a.statRows.forEach((r, i) => {
    const c = a.cards[i];
    expect(r.y, `card ${i} rows top`).toBeGreaterThan(c.y);
    expect(r.y + r.h, `card ${i} rows bottom`).toBeLessThanOrEqual(c.y + c.h);
  });
}

/** The battle screen's summary (the Battle scene must be up). */
export const battle = async (page: Page): Promise<BattleView> => (await state(page)).battle!;

/** Waits until whichever screen is up is ready; returns the state. */
export async function anyReady(page: Page): Promise<Screens & { scene: Screen }> {
  await expect.poll(async () => {
    const s = await state(page) as Screens & Record<string, { ready?: boolean } | undefined>;
    return s[s.scene.toLowerCase()]?.ready === true;
  }, { timeout: 90_000 }).toBe(true);
  return state(page) as Promise<Screens & { scene: Screen }>;
}

/** Waits until the screen is no longer `from`. */
export async function leave(page: Page, from: Screen, timeout = 15_000): Promise<void> {
  await expect.poll(async () => (await state(page)).scene, { timeout }).not.toBe(from);
}

/** AUTO on and 2x speed on the battle screen (each only if not on yet). */
export async function autoFast(page: Page): Promise<void> {
  let b = await battle(page);
  if (!b.auto) {
    await tap(page, b.targets.auto.rect);
    await expect.poll(async () => (await battle(page)).auto).toBe(true);
  }
  b = await battle(page);
  if (b.speed !== FAST) {
    await tap(page, b.targets.fast.rect);
    await expect.poll(async () => (await battle(page)).speed).toBe(FAST);
  }
}

/**
 * AUTO at 2x, then waits (up to 90 s) for the battle to end. The screen after it then has
 * arrive()'s own 10 s to get ready: that limit is for a screen, not for a whole battle (review T-01).
 */
export async function autoToEnd(page: Page): Promise<void> {
  await autoFast(page);
  await leave(page, 'Battle', 90_000);
}

/** Takes the first card of the augment pick that is up, and waits for the next screen. */
export async function takeFirst(page: Page): Promise<void> {
  const a = (await arrive(page, 'Augment')).augment!;
  await tap(page, a.cards[0]);
  await expect.poll(async () => (await state(page)).augment!.selected).toBe(a.candidates[0]);
  await tap(page, (await state(page)).augment!.cta.rect);
  await leave(page, 'Augment');
}

/**
 * From the lobby: 출격 → the party screen (sortie) → 출격 → the hunt's first screen: its intro story
 * while the save has not seen it (RunDef `intro`: seed it seen to skip it), else its opening pick,
 * else the hub.
 * @example await seed(page, seedSave({ seenScenes: ['ch1_intro', 'ch1_amp'] })); // ... then depart(page) opens on the pick
 */
export async function depart(page: Page): Promise<Screens> {
  let s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.sortie.rect);
  s = await arrive(page, 'Party');
  expect(s.party!.cta.label).toBe('출격');
  await tap(page, s.party!.cta.rect);
  await leave(page, 'Party');
  return anyReady(page);
}

/**
 * Plays the run `hunt` from its first screen to the result: 다음 전투, every battle on AUTO at 2x, the
 * first card of every pick. Checks each screen's safe area; with `shots` (a file name prefix), keeps the
 * hub after the first pick (`<shots>-hub.png`) and the first augment screen with its card picked
 * (`<shots>-augment.png`) as evidence. Returns the screens in the order seen.
 * @example await playToResult(page, runs.ch1_hunt1, 't14-run');
 */
export async function playToResult(page: Page, hunt: HuntDef, shots?: string): Promise<Screen[]> {
  const seen: Screen[] = [];
  for (let step = 0; step < 4 * hunt.battles.length + 3; step++) {
    const s = await anyReady(page);
    seen.push(s.scene);
    expectInsideSafe(s);
    if (s.scene === 'Result') return seen;
    if (s.scene === 'Run') {
      expect(s.battle).toBeUndefined(); // the battle under the augment pick was stopped, not left paused
      if (shots && s.run!.index === 1) await page.screenshot({ path: `${EVIDENCE}/${shots}-hub.png` });
      await tap(page, s.run!.cta.rect);
      await leave(page, 'Run');
    } else if (s.scene === 'Battle') {
      expect(s.battle!.intents.length).toBeGreaterThan(0);
      await autoFast(page);
      await leave(page, 'Battle', 90_000);
    } else if (s.scene === 'Augment') {
      const a = s.augment!;
      // The opening pick stands alone; the others lie over the battle just won.
      if (s.battle) expectAugmentOverBattle(s);
      else {
        expect(a.over).toBeNull();
        expect(seen.length).toBe(1);
        expectCardsWhole(s);
      }
      expect(a.candidates).toHaveLength(hunt.augmentChoices);
      expect(a.cta.enabled).toBe(false); // nothing picked yet
      await tap(page, a.cards[0]);
      await expect.poll(async () => (await state(page)).augment!.selected).toBe(a.candidates[0]);
      expect((await state(page)).augment!.cta.enabled).toBe(true);
      if (shots && seen.filter(x => x === 'Augment').length === 1) {
        await page.waitForTimeout(400); // the lift has settled
        await page.screenshot({ path: `${EVIDENCE}/${shots}-augment.png` });
      }
      await tap(page, (await state(page)).augment!.cta.rect);
      await leave(page, 'Augment');
    } else {
      throw new Error(`unexpected screen ${s.scene}`);
    }
  }
  throw new Error(`the run did not reach the result: ${seen.join(' > ')}`);
}

/**
 * From the title's tap to the lobby: the greeting (spec 2026-12-21-lobby-care-overheat §1) shows one
 * roster member's line; a tap finishes it, the next tap goes on to the lobby. Returns the greeting
 * as it showed (null when the title went straight to the lobby: nobody with a greeting pool).
 */
export async function passGreeting(page: Page): Promise<Screens['greet'] | null> {
  let shown: Screens['greet'] | null = null;
  await expect.poll(async () => {
    const s = await state(page);
    if (s.scene === 'Lobby' && s.lobby?.ready) return true;
    if (s.scene === 'Greet' && s.greet?.ready) {
      shown ??= s.greet;
      await tap(page, s.greet.dialogue ?? { x: 0, y: 0, w: 1920, h: 1080 });
    }
    return false;
  }, { timeout: 20_000, intervals: [300] }).toBe(true);
  return shown;
}

/** On the care room: taps action `id` for the selected member and reads his reaction away (two taps at most). */
export async function careAction(page: Page, id: string): Promise<Screens> {
  const before = (await state(page)).care!;
  await tap(page, before.actions[id].rect);
  await expect.poll(async () => (await state(page)).care?.answer).not.toBeNull();
  await expect.poll(async () => {
    const c = (await state(page)).care!;
    if (c.answer === null) return true;
    await tap(page, c.answer.dialogue);
    return false;
  }, { timeout: 10_000, intervals: [300] }).toBe(true);
  return state(page);
}

/** Leaves the story that is up from its menu (이야기 나가기, which records nothing) and waits until the screen is not Story. */
export async function quitStory(page: Page): Promise<void> {
  await tap(page, (await story(page)).targets.menu.rect);
  await expect.poll(async () => (await state(page)).story?.gameMenu?.action?.enabled).toBe(true);
  await tap(page, (await state(page)).story!.gameMenu!.action.rect);
  await leave(page, 'Story');
}

/**
 * Taps the window's 스킵. On a scene not seen yet it asks once a play first (src/scenes/skipPopup.ts,
 * 통합 할 일 9): this answers 스킵 there, so skip goes on as a tap did before.
 */
export async function skipOn(page: Page): Promise<void> {
  const before = await story(page);
  await tap(page, before.targets.skip);
  if (!before.asksSkip) return;
  await expect.poll(async () => (await story(page)).skipAsk).not.toBeNull();
  await settle(page);
  await tap(page, (await story(page)).skipAsk!.go.rect);
  await expect.poll(async () => (await story(page)).skipAsk).toBeNull();
}

/** Skips the story that is up to its last page (skip stops there), then taps past the end. */
export async function skipToEnd(page: Page, script: string): Promise<void> {
  await skipOn(page);
  await expect.poll(async () => (await story(page)).line, { timeout: 30_000 }).toBe(mdScript(script).length - 1);
  expect((await next(page)).done).toBe(true);
}

/** Like skipToEnd for a script with choices: skip stops at each choice, which takes its first option. */
export async function skipThroughChoices(page: Page, script: string): Promise<void> {
  const last = mdScript(script).length - 1;
  for (;;) {
    await skipOn(page);
    await expect.poll(async () => {
      const v = (await state(page)).story;
      return v === undefined || v.waitingChoice || v.line === last;
    }, { timeout: 30_000 }).toBe(true);
    const v = (await state(page)).story!;
    if (v.line === last && !v.waitingChoice) break;
    const picked = v.line;
    await expect.poll(async () => (await story(page)).choicesReady).toBe(true);
    await tap(page, (await story(page)).choices![0].rect);
    await expect.poll(async () => (await story(page)).line).not.toBe(picked);
  }
  expect((await next(page)).done).toBe(true);
}
