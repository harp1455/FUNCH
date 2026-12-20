// Playwright: the story / visual-novel screen (Task 13, docs/ui/ui-direction.md §3.11). Story
// and adult scenes play through it: the player's name in the text (R24), choices that change
// progress, the backlog pausing auto, skip stopping at choices and at the end, and completion
// saving the scene as seen — a scene's bonus counting once — and quick page turns leaving no
// stale picture on stage. Real time (helpers in game.ts, the story drivers in play.ts), except
// where a test says it steps the game by hand (?manual=1).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  EVIDENCE, arrive as arriveAt, build, expectInsideSafe, open, seed, seedPack, seedSave, state as stateOf, tap, tapsAtOnce,
  type Rect,
} from './game';
import { advanceTo, choicesUp, complete, next, settle, story } from './play';
import type { Screens } from './screens';

type Knob = { value: number };
/** One game step with ?manual=1 (src/main.ts STEP), in ms. */
const STEP_MS = 1000 / 60;
const motion = (JSON.parse(readFileSync(resolve('data/theme.json'), 'utf8')) as { motion: { panelIn: { ms: number } } }).motion;
const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<
  'textSpeed' | 'autoWaitBaseMs' | 'autoWaitPerCharMs' | 'skipIntervalMs', Knob> & { meta: { playerTitle: string } };
const scripts = JSON.parse(readFileSync(resolve('data/base/scripts.json'), 'utf8')) as Record<string, {
  text: string; speaker?: string; portrait?: { char: string }[];
  choice?: { text: string; set?: string[]; affection?: { char: string; delta: number } }[];
}[]>;
const INTRO = scripts.ch1_intro;
const CHOICE_LINE = INTRO.findIndex(l => l.choice);

/**
 * A test-only scene for quick picture changes, installed with seedPack() as if the content
 * update had downloaded it: it is in no data/ pack. Plain dummy text. Lines 1-3 change the
 * background, 4-6 show three CGs in a row, 7 closes the CG, 8-9 change the background again.
 */
const FLIP = 'test_stage_flip';
const FLIP_LINES = [
  { text: '[무대 시험 0]', bg: 'bg_test_1' },
  { text: '[무대 시험 1]', bg: 'bg_test_2' },
  { text: '[무대 시험 2]', bg: 'bg_test_3' },
  { text: '[무대 시험 3]', bg: 'bg_test_4' },
  { text: '[무대 시험 4]', cg: 'cg_test_1' },
  { text: '[무대 시험 5]', cg: 'cg_test_2' },
  { text: '[무대 시험 6]', cg: 'cg_test_3' },
  { text: '[무대 시험 7]', cg: '' },
  { text: '[무대 시험 8]', bg: 'bg_test_5' },
  { text: '[무대 시험 9]', bg: 'bg_test_6' },
  { text: '[무대 시험 끝]' },
];
const flipPack = {
  id: 'test_stage', version: '0.1.1',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [],
  scenes: { [FLIP]: { id: FLIP, kind: 'story', requires: [], script: FLIP, onComplete: {} } },
  scripts: { [FLIP]: FLIP_LINES },
};

type State = Screens;

const state = (page: Page): Promise<State> => stateOf<State>(page);
const arrive = (page: Page, scene: 'Story' | 'Lobby' | 'Gallery'): Promise<State> => arriveAt<State>(page, scene);

/**
 * With ?manual=1 only window.game.step() moves the game: steps it, in short real-time waits so
 * the wall-clock tweens move too, until `ok` holds for the state.
 */
async function stepUntil(page: Page, ok: (s: State) => boolean): Promise<State> {
  await expect.poll(async () => {
    await page.evaluate(() => window.game!.step(4));
    return ok(await state(page));
  }, { timeout: 15_000, intervals: [50] }).toBe(true);
  return state(page);
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@story ch1_intro from the address shows the player name, takes the second choice, saves it as seen and returns to the lobby', async ({ page }) => {
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Story&script=ch1_intro');
  let s = (await arrive(page, 'Story')).story!;
  expect(s).toMatchObject({ sceneId: 'ch1_intro', kind: 'story', from: 'Lobby', replay: false, line: 0, speaker: null, choices: null, done: false });
  expect(s.stage).toMatchObject({ bg: 'bg_village', cg: null, portraits: [] });
  expect(s.targets.menu.enabled).toBe(false);

  // Line 1: {{user}} in the text becomes the saved name; the background carries over.
  s = await next(page);
  expect(s).toMatchObject({ line: 1, speaker: '강태호' });
  s = await complete(page);
  expect(s.text).toBe('왔구나, 한결. 오늘은 근처 숲을 둘러볼 생각이야.');
  expect(s.stage).toMatchObject({ bg: 'bg_village', cg: null, portraits: [{ char: 'taeho', pose: 'default_smile', pos: 'left', lit: true }] });

  // The choice line: once it is out the choices show and the next mark does not.
  s = await next(page);
  expect(s.line).toBe(CHOICE_LINE);
  await complete(page);
  s = await choicesUp(page);
  expect(s.choices!.map(c => c.text)).toEqual(INTRO[CHOICE_LINE].choice!.map(c => c.text));
  expect(s).toMatchObject({ waitingChoice: true, nextMark: false });
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/t13-choice.png` });

  await tap(page, s.choices![1].rect);
  await expect.poll(async () => (await story(page)).line).toBe(CHOICE_LINE + 1);
  expect((await story(page)).choices).toBeNull();

  // 백이준 speaks: he is lit, 강태호 is dimmed.
  s = await next(page);
  expect(s.speaker).toBe('백이준');
  s = await complete(page);
  expect(s.stage.portraits.map(p => [p.char, p.pos, p.lit])).toEqual([['taeho', 'left', false], ['ijun', 'right', true]]);
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/t13-story.png` });

  // The protagonist speaks: {{user}} as the speaker, the honorific as the name plate's title,
  // {{title}} in the text. Nobody on stage is speaking, so nobody is dimmed.
  s = await next(page);
  expect(s).toMatchObject({ speaker: '한결', title: config.meta.playerTitle });
  s = await complete(page);
  expect(s.text).toBe(`그럼 셋이서 가자. ${config.meta.playerTitle} 일지에는 내가 적어 둘게.`);
  expect(s.stage.portraits.every(p => p.lit)).toBe(true);

  s = await next(page); // the end line
  expect(s.speaker).toBeNull();
  s = await next(page);
  expect(s.done).toBe(true);
  const after = await arrive(page, 'Lobby');
  const pick = INTRO[CHOICE_LINE].choice![1];
  expect(after.progress!.seenScenes).toContain('ch1_intro');
  expect(after.progress!.flags).toEqual(pick.set);
  expect(after.progress!.affection.taeho).toBe(pick.affection!.delta);
  expect(after.lobby!.nodes.find(n => n.ref === 'ch1_intro')!.state).toBe('done');

  // Saved: a fresh load reads it back. (Reloaded until the save shows: a reload in the very next
  // moment can still read the old save, see flow.spec.ts.)
  await expect.poll(async () => {
    await page.goto(build('scene=Lobby'));
    const p = (await arrive(page, 'Lobby')).progress!;
    return [p.seenScenes.includes('ch1_intro'), p.flags, p.affection.taeho];
  }, { timeout: 20_000 }).toEqual([true, pick.set, pick.affection!.delta]);
  expect(errors).toEqual([]);
});

test('@story a player named like a character on stage lights nobody when the protagonist speaks', async ({ page }) => {
  const characters = JSON.parse(readFileSync(resolve('data/base/characters.json'), 'utf8')) as Record<string, { name: string }>;
  const own = INTRO.findIndex(l => l.speaker === '{{user}}');
  const name = characters[INTRO[own].portrait![0].char].name; // someone standing on stage then
  await seed(page, seedSave({ playerName: name }));
  const errors = await open(page, 'scene=Story&script=ch1_intro');
  await arrive(page, 'Story');
  await advanceTo(page, own);
  const s = await complete(page);
  expect(s.speaker).toBe(name);
  expect(s.stage.portraits.length).toBeGreaterThan(1);
  expect(s.stage.portraits.every(p => p.lit)).toBe(true); // the protagonist is not on stage
  expect(errors).toEqual([]);
});

test('@story while choices wait, taps and skip do nothing; skip also stops on the last line', async ({ page }) => {
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Story&script=ch1_intro');
  let s = (await arrive(page, 'Story')).story!;

  // Skip runs through the lines before the choice and stops on it.
  await tap(page, s.targets.skip);
  s = await choicesUp(page);
  expect(s).toMatchObject({ line: CHOICE_LINE, skip: false, waitingChoice: true, nextMark: false, complete: true });

  // Taps on the window are ignored, skip will not start, auto does not pick.
  await tap(page, s.targets.dialogue);
  await tap(page, s.targets.skip);
  await page.waitForTimeout(600);
  s = await story(page);
  expect(s).toMatchObject({ line: CHOICE_LINE, skip: false, waitingChoice: true, nextMark: false });
  expect(s.choices).toHaveLength(2);

  // Pick the first; skip from there stops on the end line rather than leaving the scene.
  await tap(page, s.choices![0].rect);
  await expect.poll(async () => (await story(page)).line).toBe(CHOICE_LINE + 1);
  await tap(page, (await story(page)).targets.skip);
  await expect.poll(async () => (await story(page)).line, { timeout: 5_000 }).toBe(INTRO.length - 1);
  await page.waitForTimeout(600);
  s = await story(page);
  expect(s).toMatchObject({ line: INTRO.length - 1, skip: false, done: false, complete: true, nextMark: true });

  s = await next(page);
  expect(s.done).toBe(true);
  const after = await arrive(page, 'Lobby');
  expect(after.progress!.affection.taeho).toBe(INTRO[CHOICE_LINE].choice![0].affection!.delta);
  expect(after.progress!.flags).toEqual([]);
  expect(errors).toEqual([]);
});

test('@story the backlog pauses auto while open, and a quick close and reopen keeps it open', async ({ page }) => {
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Story&script=ch1_intro');
  let s = (await arrive(page, 'Story')).story!;
  s = await next(page); // line 1: two lines read so far
  await complete(page);

  await tap(page, s.targets.auto);
  await tap(page, s.targets.log);
  await expect.poll(async () => (await story(page)).backlog.open).toBe(true);
  s = await story(page);
  expect(s).toMatchObject({ auto: true, paused: true, line: 1 });
  expect(s.backlog.lines).toBe(2);
  // Longer than auto would wait on this line: still line 1.
  const waitMs = config.autoWaitBaseMs.value + INTRO[1].text.length * config.autoWaitPerCharMs.value;
  await page.waitForTimeout(waitMs + 800);
  expect((await story(page)).line).toBe(1);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/t13-backlog.png` });

  // Close and reopen before the close motion ends: the reopened backlog stays up and paused.
  await tapsAtOnce(page, [s.backlog.close, s.targets.log]);
  await page.waitForTimeout(600);
  s = await story(page);
  expect(s.backlog).toMatchObject({ open: true, visible: true, lines: 2 });
  expect(s.paused).toBe(true);
  expect(s.line).toBe(1);

  // Closed for good: auto carries on.
  await tap(page, s.backlog.close);
  await expect.poll(async () => (await story(page)).paused).toBe(false);
  await expect.poll(async () => (await story(page)).line, { timeout: waitMs + 3_000 }).toBe(2);
  expect(errors).toEqual([]);
});

test('@story an adult scene plays from the gallery, its bonus applies once and a replay adds nothing', async ({ page }) => {
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: ['ch1_intro'], affection: { taeho: 10 } }));
  const errors = await open(page, 'scene=Gallery');
  let g = await arrive(page, 'Gallery');
  expect(g.gallery!.entries.find(e => e.id === 'taeho_adult_1')!.state).toBe('new');

  const play = async (): Promise<State> => {
    const gs = await arrive(page, 'Gallery');
    await tap(page, gs.gallery!.targets.cards.taeho_adult_1);
    let s = (await arrive(page, 'Story')).story!;
    expect(s).toMatchObject({ sceneId: 'taeho_adult_1', kind: 'adult', from: 'Gallery' });
    expect(s.stage).toMatchObject({ bg: null, cg: 'cg_dummy_1', portraits: [] });
    s = await complete(page);
    expect(s.text).toBe(scripts.taeho_adult_1[0].text);
    return state(page);
  };

  await play();
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/t13-adult-cg.png` });
  expect((await story(page)).replay).toBe(false);
  let s = await next(page);
  expect(s.stage.cg).toBe('cg_dummy_1'); // the CG stays up on the next line
  s = await next(page);
  expect(s.done).toBe(true);
  g = await arrive(page, 'Gallery');
  expect(g.progress!.sceneBonuses).toEqual({ taeho: { atk: 3 } });
  expect(g.progress!.seenScenes).toEqual(['ch1_intro', 'taeho_adult_1']);
  expect(g.gallery!.entries.find(e => e.id === 'taeho_adult_1')!.state).toBe('seen');
  // The bonus reaches the stats: taeho_adult_2 asks for attack 25, taeho now has 14 + 3.
  expect(g.gallery!.entries.find(e => e.id === 'taeho_adult_2')!.missing).toEqual(['강태호 공격력 25 이상 (현재 17)']);

  // Replay: plays the same, changes nothing.
  await play();
  expect((await story(page)).replay).toBe(true);
  await next(page);
  s = await next(page);
  expect(s.done).toBe(true);
  g = await arrive(page, 'Gallery');
  expect(g.progress!.sceneBonuses).toEqual({ taeho: { atk: 3 } });
  expect(g.progress!.seenScenes).toEqual(['ch1_intro', 'taeho_adult_1']);
  expect(errors).toEqual([]);
});

test('@story a 20:9 screen keeps text and controls inside the safe area while the stage bleeds', async ({ page }) => {
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Story&script=ch1_intro', 2400, 1080);
  await arrive(page, 'Story');
  await advanceTo(page, INTRO.findIndex(l => l.text.startsWith('둘이서만')));
  await complete(page);
  await settle(page);
  const st = await state(page);
  expect(st.view.w).toBe(2400);
  expectInsideSafe(st);
  await page.screenshot({ path: `${EVIDENCE}/t13-story-2400x1080.png` });
  expect(errors).toEqual([]);
});

test('@story pictures changed faster than they fade leave one background, and a closed CG leaves none', async ({ page }) => {
  // The fades run on the tween clock, which a slow frame holds back (src/main.ts lag smoothing), so
  // each check waits for the fades to finish rather than for a fixed time.
  await seedPack(page, flipPack);
  await seed(page, seedSave());
  const errors = await open(page, `scene=Story&script=${FLIP}`);
  let s = (await arrive(page, 'Story')).story!;
  expect(s.stage).toMatchObject({ bg: 'bg_test_1', cg: null, layers: { bg: 1, standings: 0, cg: 0 } });

  // Three new backgrounds in one frame: each tap pair completes a line and turns the page.
  s = await complete(page);
  await tapsAtOnce(page, Array<Rect>(5).fill(s.targets.dialogue));
  await expect.poll(async () => (await story(page)).line).toBe(3);
  await expect.poll(async () => (await story(page)).stage).toMatchObject({ bg: 'bg_test_4', cg: null, layers: { bg: 1, cg: 0 } });

  // Three CGs in one frame, then the CG closes: no earlier CG is left over the background.
  s = await complete(page);
  await tapsAtOnce(page, Array<Rect>(5).fill(s.targets.dialogue));
  await expect.poll(async () => (await story(page)).line).toBe(6);
  await expect.poll(async () => (await story(page)).stage).toMatchObject({ bg: 'bg_test_4', cg: 'cg_test_3', layers: { bg: 1, cg: 1 } });
  s = await next(page);
  expect(s.line).toBe(7);
  await expect.poll(async () => (await story(page)).stage).toMatchObject({ bg: 'bg_test_4', cg: null, layers: { bg: 1, cg: 0 } });
  await page.screenshot({ path: `${EVIDENCE}/t13-stage-cg-closed.png` });
  expect(errors).toEqual([]);
});

test('@story skip turned on while a new background fades in leaves only the last background', async ({ page }) => {
  // Manual mode: skip's interval runs on game steps, the fade on the wall clock, so the test
  // decides that skip's first page comes inside the fade (in real time it comes too late).
  await seedPack(page, flipPack);
  await seed(page, seedSave());
  const errors = await open(page, `manual=1&scene=Story&script=${FLIP}`);
  const s = (await stepUntil(page, st => st.scene === 'Story' && st.story?.ready === true && st.story.complete)).story!;
  expect(s.stage).toMatchObject({ bg: 'bg_test_1', layers: { bg: 1 } });

  // The page turns (bg_test_2 starts fading in) and skip starts; then a little more game time than
  // skip's interval brings skip's first page (bg_test_3, at once) in a few ms of wall time.
  const steps = Math.ceil(config.skipIntervalMs.value / STEP_MS) + 1;
  const wallMs = await tapsAtOnce(page, [s.targets.dialogue, s.targets.skip], steps);
  expect(wallMs).toBeLessThan(motion.panelIn.ms);
  expect((await story(page)).stage.bg).toBe('bg_test_3');

  // Skip runs on to the last line; once every tween has had its time, one background is left.
  await stepUntil(page, st => st.story!.line === FLIP_LINES.length - 1 && !st.story!.skip);
  await page.waitForTimeout(500);
  const end = (await stepUntil(page, () => true)).story!;
  expect(end.stage).toMatchObject({ bg: 'bg_test_6', cg: null, layers: { bg: 1, cg: 0 } });
  expect(errors).toEqual([]);
});

test('@story an unknown scene id goes back to the lobby without an error', async ({ page }) => {
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Story&script=no_such_scene');
  await arrive(page, 'Lobby');
  expect(errors).toEqual([]);
});
