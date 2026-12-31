// Playwright: the result screen's effects (통합 할 일 13 PR 3; spec
// docs/superpowers/specs/2026-12-30-sound-design.md "### PR 3" and rule 12; src/scenes/ResultScene.ts
// reveal, src/scenes/resultSound.ts levelUpLatch). The band sounds once, result.win for a won run or a
// 소탕 and result.lose for a lost one (a forfeit too); result.levelup once for each member whose level
// passes the one he came with, however many levels; result.medal for each lit medal only; result.unlock
// as the unlock card comes in. A skip early in the reveal's first part sounds no level-up (the end
// state it draws is silent), and the second part still plays its own. Each part ends by the tweens'
// clock its steps run on, so with the scene clock running ahead (as a stalling phone's does) every
// step still sounds before the result says ready.
// What is checked is what the screen asks for (state.sound.cues, counted whether or not a sound
// started) and, where the gap and the voice limit cannot drop it, what started (state.sound.plays).
// The result's effects are installed as bytes made in the check (contentServer.ts mp3) with the
// stand-in audio device (audio.ts fakeAudio): no sound file is in the repository. Test-only pack and
// dummy text: nothing of it is in data/.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { arrive as arriveAt, hold, open, seed, seedPack, seedSave, state as stateOf, tap, type Rect } from './game';
import { mp3 } from './contentServer';
import { fakeAudio, voices } from './audio';
import { autoToEnd } from './play';
import type { Screen, Screens } from './screens';
import { SOUND_TABLE, cueNames } from '../../src/core/sound';
import { SOUND_CUE } from '../../src/ui/soundCue';

const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<'levelExpBase' | 'levelExpStep', { value: number }>;
const runs = JSON.parse(readFileSync(resolve('data/base/runs.json'), 'utf8')) as Record<string, { intro?: { scene: string }; next?: { scene: string }; completesQuest?: string }>;
const scenes = JSON.parse(readFileSync(resolve('data/base/scenes.json'), 'utf8')) as Record<string, { requires: { kind: string; char?: string; gte?: number }[] }>;

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);

/** The exp level `n` starts at (config levelExpBase, levelExpStep; core/growth.ts levelView). */
const expAt = (n: number): number =>
  Array.from({ length: n - 1 }, (_, i) => config.levelExpBase.value + i * config.levelExpStep.value).reduce((x, y) => x + y, 0);

/** The result's effects and the button tap (cueNames(['result'])), installed as mp3(n), each with its own n. */
const NAMES = cueNames(['result']);
const IDS = NAMES.map((_, i) => 31 + i);
const SOUNDS = Object.fromEntries(NAMES.map((name, i) => [`${name}.mp3`, mp3(IDS[i])]));

const SWEEP = 'test_sfx_sweep';
const QUICK = 'test_sfx_quick';
/** What a sweep of SWEEP pays each member, and what QUICK's win does. */
const EXP = 200;
const QUICK_EXP = 90;
const MEDALS = ['safe', 'swift', 'rally'];
/**
 * A test-only pack (seedPack): a dummy any party beats at once, a one-battle hunt to sweep (and to give
 * up), and a one-battle hunt to win on AUTO. Both have a par, so all three medals are on the board.
 */
const sfxPack = {
  id: 'test_sfx_result', version: '0.1.8',
  characters: {}, skills: {}, augments: {}, scenes: {}, scripts: {}, chapters: {}, upgrades: [],
  enemies: { test_dummy: { id: 'test_dummy', name: '[시험 인형]', base: { hp: 1, atk: 1, def: 0, spd: 1, crit: 0, reflect: 0 }, pattern: ['e_bite'] } },
  runs: {
    [SWEEP]: { id: SWEEP, name: '[시험 소탕 소리]', battles: [['test_dummy']], augmentChoices: 0, par: 4, rewards: { exp: EXP, currency: 30 } },
    [QUICK]: { id: QUICK, name: '[시험 결과 소리]', battles: [['test_dummy']], augmentChoices: 0, par: 4, rewards: { exp: QUICK_EXP, currency: 10 } },
  },
};
const PARTY = ['taeho', 'ijun'];
/** A spot on the result with nothing that takes taps (the party art): a tap there only skips. */
const EMPTY: Rect = { x: 300, y: 500, w: 2, h: 2 };

/** The result's cues so far (state.sound.cues, `result.*` only). */
async function resultCues(page: Page): Promise<Record<string, number>> {
  const cues = (await state(page)).sound!.cues;
  return Object.fromEntries(Object.entries(cues).filter(([key]) => key.startsWith('result.')));
}

/** How many times the effect of moment `key` started (state.sound.plays by its name). */
const played = async (page: Page, key: keyof typeof SOUND_TABLE.sfx): Promise<number | undefined> => (await state(page)).sound!.plays[SOUND_TABLE.sfx[key]];

/** Installs the pack with the result's effects and the save, before the game loads. */
async function prepare(page: Page, save: string): Promise<void> {
  await fakeAudio(page);
  await seedPack(page, sfxPack, {}, SOUNDS);
  await seed(page, save);
}

/** The save for a sweep of SWEEP with `exp` (its record holds every medal: it can be swept). */
const sweepSave = (exp: Record<string, number>): string => seedSave({ party: PARTY, exp, hunts: { [SWEEP]: { lost: 0, clears: 1, best: 3, medals: MEDALS } } });

/** How long a screen may take to come up when the machine is busy (several checks at once). */
const SLOW = { timeout: 20_000 };

/** Waits until Boot has decoded every effect installed (it keeps every moment's: SoundPlayer.keep). */
async function decoded(page: Page): Promise<void> {
  await expect.poll(async () => (await voices(page)).decoded, SLOW).toEqual(expect.arrayContaining(IDS));
}

/**
 * Opens the party screen for SWEEP, waits for the effects, and taps 소탕 and its confirm (the taps also
 * start the audio device); returns once the result has come up, and the page's errors.
 */
async function sweep(page: Page): Promise<string[]> {
  const errors = await open(page, `scene=Party&run=${SWEEP}`);
  await expect.poll(async () => (await state(page)).party?.ready ?? false, SLOW).toBe(true);
  await decoded(page);
  await tap(page, (await state(page)).party!.sweep!.rect);
  await expect.poll(async () => (await state(page)).party?.modal, SLOW).toBe('sweep');
  await page.waitForTimeout(400);
  await tap(page, (await state(page)).party!.confirm!.rect);
  await expect.poll(async () => (await state(page)).scene, { ...SLOW, intervals: [20] }).toBe('Result');
  return errors;
}

/** Waits for the reveal (and any LearnCall) to end: the result takes taps. */
async function revealed(page: Page): Promise<Screens> {
  await expect.poll(async () => (await state(page)).result?.ready ?? false, { timeout: 30_000 }).toBe(true);
  return state(page);
}

test.describe.configure({ timeout: 120_000 });

test('@sound a sweep\'s result sounds its band once, one level-up for the member who levels (two levels in one count), and each lit medal', async ({ page }) => {
  // Arrange: 강태호 one exp short of level 4, so the sweep takes him past 4 and 5 in one count;
  // 이준 at level 7's start, which the sweep leaves short of 8. Levels 4, 5 and 7 teach nothing (no LearnCall).
  await prepare(page, sweepSave({ taeho: expAt(4) - 1, ijun: expAt(7) }));

  // Act: the sweep, and the reveal played through.
  const errors = await sweep(page);
  const s = await revealed(page);

  // Assert
  expect(s.result).toMatchObject({ outcome: 'won', sweep: true, levels: { taeho: [3, 5], ijun: [7, 7] }, learned: { taeho: [], ijun: [] }, unlocked: [] });
  expect(s.result!.medals.map(m => m.earned)).toEqual([true, true, true]);
  expect(await resultCues(page)).toEqual({ 'result.win': 1, 'result.levelup': 1, 'result.medal': 3 });
  // The band (decoded at boot, on the reveal's first frame) and the level-up sounded, once each.
  expect(await played(page, 'result.win')).toBe(1);
  expect(await played(page, 'result.levelup')).toBe(1);
  expect(errors).toEqual([]);
});

test('@sound a skip early in the result\'s first part sounds no level-up; the band had sounded, and the medals still come in after it', async ({ page }) => {
  // Arrange: 강태호 reaches level 7 with the sweep's last exp point (the count's last frames), so a
  // skip before that leaves only the end state to draw; 이준 does not level.
  await prepare(page, sweepSave({ taeho: expAt(7) - EXP, ijun: expAt(7) }));
  const errors = await sweep(page);

  // Act: a tap on nothing, again until the skip takes (taps within skipGuard are let pass): until the
  // second part's first medal comes in, or (a miss) a level-up sounds or the reveal ends.
  await expect.poll(async () => {
    const s = await state(page), cues = s.sound!.cues;
    if ((cues['result.medal'] ?? 0) > 0 || (cues['result.levelup'] ?? 0) > 0 || s.result?.ready) return true;
    await tap(page, EMPTY);
    return false;
  }, { timeout: 15_000, intervals: [150] }).toBe(true);
  const s = await revealed(page);

  // Assert: he did level, silently; the band once; the second part's lit medals all came in.
  expect(s.result).toMatchObject({ outcome: 'won', levels: { taeho: [6, 7], ijun: [7, 7] }, learned: { taeho: [], ijun: [] } });
  expect(await resultCues(page)).toEqual({ 'result.win': 1, 'result.medal': 3 });
  expect(await played(page, 'result.levelup')).toBeUndefined();
  expect(errors).toEqual([]);
});

test('@sound a hunt given up before its first battle sounds the 토벌 실패 band once, and no medal or level-up', async ({ page }) => {
  // Arrange
  await prepare(page, seedSave({ party: PARTY }));
  const errors = await open(page, `scene=Run&run=${SWEEP}&seed=1`);
  const run = await arrive(page, 'Run');
  await decoded(page);

  // Act: 토벌 포기 held, and the reveal played through.
  await hold(page, run.run!.abandon.rect, () => expect.poll(async () => (await state(page)).scene, { timeout: 15_000 }).toBe('Result'));
  const s = await revealed(page);

  // Assert: a lost run draws no medal plates (its medals are all unearned).
  expect(s.result).toMatchObject({ outcome: 'lost', forfeit: true });
  expect(s.result!.medals.some(m => m.earned)).toBe(false);
  expect(await resultCues(page)).toEqual({ 'result.lose': 1 });
  expect(await played(page, 'result.lose')).toBe(1);
  expect(errors).toEqual([]);
});

test('@sound a won hunt\'s result sounds its lit medals only, and the unlock card as it comes in', async ({ page }) => {
  test.setTimeout(150_000);
  // Arrange: 이준 alone, one exp short of level 3, whose attack there opens ijun_adult_1 (its affection
  // and 「첫 과열」 met), past the first hunt; the hunt wins on AUTO with nobody down and in par, but
  // with no 전원 협공 (총공세 stays unlit).
  const hunt = runs.ch1_hunt1, adultScene = 'ijun_adult_1';
  const affection = scenes[adultScene].requires.find(r => r.kind === 'affection' && r.char === 'ijun')!.gte!;
  await prepare(page, seedSave({
    party: ['ijun'], exp: { ijun: expAt(3) - 1 }, affection: { ijun: affection },
    seenScenes: ['ch1_intro', hunt.intro!.scene, hunt.next!.scene], questsDone: [hunt.completesQuest!],
  }));
  const errors = await open(page, `scene=Run&run=${QUICK}&seed=1`);
  const run = await arrive(page, 'Run');
  await decoded(page);

  // Act: the battle on AUTO to its end, and the reveal (with 이준's LearnCall) played through.
  await tap(page, run.run!.cta.rect);
  await arrive(page, 'Battle');
  await autoToEnd(page);
  const s = await revealed(page);

  // Assert
  expect(s.result).toMatchObject({ outcome: 'won', sweep: false, levels: { ijun: [2, 3] }, unlocked: [adultScene] });
  const lit = s.result!.medals.filter(m => m.earned).length;
  expect(lit).toBeGreaterThan(0);
  expect(lit).toBeLessThan(s.result!.medals.length);
  expect(await resultCues(page)).toEqual({ 'result.win': 1, 'result.levelup': 1, 'result.medal': lit, 'result.unlock': 1 });
  expect(await played(page, 'result.unlock')).toBe(1);
  expect(errors).toEqual([]);
});

test('@sound with the result\'s scene clock running ahead every step still sounds (level-ups, lit medals, the unlock) before it says ready', async ({ page }) => {
  // Arrange: a sweep (every medal of the record lit) that takes 강태호 past level 4 and 이준 past 3,
  // whose attack there opens ijun_adult_1 (its affection and 「첫 과열」 met): the unlock card. The
  // result's scene clock runs eight times as fast as its tweens from its create on, as a stalling
  // phone's runs ahead of the lag-smoothed tweens (config fxTweenMaxLagMs): a part timed by the scene
  // clock would end before its later steps started, and they would never sound. The page notes each
  // result cue and whether the result said ready by then.
  const hunt = runs.ch1_hunt1, adultScene = 'ijun_adult_1';
  const affection = scenes[adultScene].requires.find(r => r.kind === 'affection' && r.char === 'ijun')!.gte!;
  await prepare(page, seedSave({
    party: PARTY, exp: { taeho: expAt(4) - 1, ijun: expAt(3) - 1 }, affection: { ijun: affection },
    seenScenes: ['ch1_intro', hunt.intro!.scene, hunt.next!.scene], questsDone: [hunt.completesQuest!],
    hunts: { [SWEEP]: { lost: 0, clears: 1, best: 3, medals: MEDALS } },
  }));
  await page.addInitScript((cue) => {
    const seen = { log: [] as string[], late: [] as string[], scale: 0 };
    (window as unknown as { __resultCues: typeof seen }).__resultCues = seen;
    // Once the game has its scenes (long before the result comes up).
    const hook = (): void => {
      const game = window.__phaserGame;
      const sc = game?.scene.getScene('Result') as unknown as { events: { once(e: string, f: () => void): void }; time: { timeScale: number } } | null | undefined;
      if (!game || !sc) { window.setTimeout(hook, 10); return; }
      // (the cue listener from then on too: Boot takes every earlier one off as it starts the player)
      sc.events.once('create', () => {
        sc.time.timeScale = 8;
        seen.scale = sc.time.timeScale;
        game.events.on(cue, (key: string) => {
          if (!key.startsWith('result.')) return;
          seen.log.push(key);
          if ((window.game!.state as { result?: { ready: boolean } }).result?.ready) seen.late.push(key);
        });
      });
    };
    hook();
  }, SOUND_CUE);

  // Act: the sweep, and the reveal (with 이준's LearnCall) played through.
  const errors = await sweep(page);
  const s = await revealed(page);
  const seen = await page.evaluate(() => (window as unknown as { __resultCues: { log: string[]; late: string[]; scale: number } }).__resultCues);

  // Assert: the clock did run ahead; one level-up each, the three lit medals and the unlock were all
  // asked, none of them once the result said ready.
  expect(seen.scale).toBe(8);
  expect(s.result).toMatchObject({ outcome: 'won', sweep: true, levels: { taeho: [3, 5], ijun: [2, 4] }, unlocked: [adultScene] });
  expect(s.result!.medals.map(m => m.earned)).toEqual([true, true, true]);
  expect(await resultCues(page)).toEqual({ 'result.win': 1, 'result.levelup': 2, 'result.medal': 3, 'result.unlock': 1 });
  expect([...seen.log].sort()).toEqual(['result.levelup', 'result.levelup', 'result.medal', 'result.medal', 'result.medal', 'result.unlock', 'result.win']);
  expect(seen.late).toEqual([]);
  expect(errors).toEqual([]);
});
