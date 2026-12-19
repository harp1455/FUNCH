// Playwright: the story / visual-novel screen (Task 13, docs/ui/ui-direction.md §3.11). Story
// and adult scenes play through it: the player's name in the text (R24), choices that change
// progress, the backlog pausing auto, skip stopping at choices and at the end, and completion
// saving the scene as seen — a scene's bonus counting once — and quick page turns leaving no
// stale picture on stage. Real time (helpers in game.ts), except where a test says it steps the
// game by hand (?manual=1).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  EVIDENCE, arrive as arriveAt, build, expectInsideSafe, open, seed, seedPack, seedSave, state as stateOf, tap,
  type BaseState, type Btn, type Rect,
} from './game';

type Knob = { value: number };
/** One game step with ?manual=1 (src/main.ts STEP), in ms. */
const STEP_MS = 1000 / 60;
const motion = (JSON.parse(readFileSync(resolve('data/theme.json'), 'utf8')) as { motion: { panelIn: { ms: number } } }).motion;
const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<
  'textSpeed' | 'autoWaitBaseMs' | 'autoWaitPerCharMs' | 'skipIntervalMs', Knob> & { meta: { playerTitle: string } };
const scripts = JSON.parse(readFileSync(resolve('data/base/scripts.json'), 'utf8')) as Record<string, { text: string; choice?: { text: string; set?: string[]; affection?: { char: string; delta: number } }[] }[]>;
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

type Portrait = { char: string; pose: string | null; pos: 'left' | 'center' | 'right'; lit: boolean };
type StoryState = {
  ready: boolean;
  sceneId: string;
  kind: 'story' | 'adult';
  from: 'Lobby' | 'Gallery';
  replay: boolean;
  line: number;
  speaker: string | null;
  title: string | null;
  text: string;
  complete: boolean;
  waitingChoice: boolean;
  nextMark: boolean;
  auto: boolean;
  skip: boolean;
  hidden: boolean;
  paused: boolean;
  choices: { text: string; rect: Rect }[] | null;
  choicesReady: boolean;
  backlog: { open: boolean; visible: boolean; lines: number; close: Rect };
  stage: { bg: string | null; cg: string | null; portraits: Portrait[]; layers: { bg: number; standings: number; cg: number } };
  targets: { dialogue: Rect; log: Rect; auto: Rect; skip: Rect; hide: Rect; menu: Btn };
  done: boolean;
};
type State = BaseState & {
  story?: StoryState;
  lobby?: { ready: boolean; nodes: { id: string; ref: string; state: string }[] };
  gallery?: {
    ready: boolean;
    entries: { id: string; state: 'seen' | 'new' | 'locked'; missing: string[] }[];
    targets: { cards: Record<string, Rect> };
  };
};

const state = (page: Page): Promise<State> => stateOf<State>(page);
const arrive = (page: Page, scene: 'Story' | 'Lobby' | 'Gallery'): Promise<State> => arriveAt<State>(page, scene);
const story = async (page: Page): Promise<StoryState> => (await state(page)).story!;

/**
 * Waits until the current line is all out. It types itself out within a second or two; a tap
 * to hurry it would race the typewriter (a line that finished meanwhile takes the tap as "next").
 * The tap that completes a typing line is checked frame by frame in ui-kit.spec.ts.
 */
async function complete(page: Page): Promise<StoryState> {
  await expect.poll(async () => (await story(page)).complete).toBe(true);
  return story(page);
}

/** Completes the current line, then taps once more: the next line (or the end of the scene). */
async function next(page: Page): Promise<StoryState> {
  const s = await complete(page);
  await tap(page, s.targets.dialogue);
  await expect.poll(async () => {
    const now = (await state(page)).story;
    return now === undefined || now.done || now.line !== s.line;
  }).toBe(true);
  return story(page);
}

/** Waits until the shown choices take taps. */
async function choicesUp(page: Page): Promise<StoryState> {
  await expect.poll(async () => (await story(page)).choicesReady, { timeout: 5_000 }).toBe(true);
  return story(page);
}

/** Moves on until line `target`, taking the first choice on the way. */
async function advanceTo(page: Page, target: number): Promise<StoryState> {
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

/**
 * Taps several world rects within one page task: synthetic mouse events on the canvas, which
 * Phaser handles as they arrive, so no frame (and no tween time) passes between the taps.
 * (page.mouse waits on the renderer for each event, about a frame each in headless Chromium.)
 * With ?manual=1 and `steps` > 0, that many game steps run right after the taps in the same task,
 * after one step just before them: Phaser 4 times tweens by the wall clock, and that step restarts
 * it, so a tween a tap starts sees only the wall time the taps and steps take. Returns that time (ms).
 */
async function tapsAtOnce(page: Page, rects: Rect[], steps = 0): Promise<number> {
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

/** Lets entrance and fade tweens settle before a screenshot. */
const settle = (page: Page): Promise<void> => page.waitForTimeout(500);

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
  expect(s).toMatchObject({ line: 1, speaker: '카이' });
  s = await complete(page);
  expect(s.text).toBe('왔구나, 한결. 오늘은 근처 숲을 둘러볼 생각이야.');
  expect(s.stage).toMatchObject({ bg: 'bg_village', cg: null, portraits: [{ char: 'kai', pose: 'default_smile', pos: 'left', lit: true }] });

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

  // 렌 speaks: he is lit, 카이 is dimmed.
  s = await next(page);
  expect(s.speaker).toBe('렌');
  s = await complete(page);
  expect(s.stage.portraits.map(p => [p.char, p.pos, p.lit])).toEqual([['kai', 'left', false], ['ren', 'right', true]]);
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
  expect(after.progress!.affection.kai).toBe(pick.affection!.delta);
  expect(after.lobby!.nodes.find(n => n.ref === 'ch1_intro')!.state).toBe('done');

  // Saved: a fresh load reads it back. (Reloaded until the save shows: a reload in the very next
  // moment can still read the old save, see flow.spec.ts.)
  await expect.poll(async () => {
    await page.goto(build('scene=Lobby'));
    const p = (await arrive(page, 'Lobby')).progress!;
    return [p.seenScenes.includes('ch1_intro'), p.flags, p.affection.kai];
  }, { timeout: 20_000 }).toEqual([true, pick.set, pick.affection!.delta]);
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
  expect(after.progress!.affection.kai).toBe(INTRO[CHOICE_LINE].choice![0].affection!.delta);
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
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: ['ch1_intro'], affection: { kai: 10 } }));
  const errors = await open(page, 'scene=Gallery');
  let g = await arrive(page, 'Gallery');
  expect(g.gallery!.entries.find(e => e.id === 'kai_adult_1')!.state).toBe('new');

  const play = async (): Promise<State> => {
    const gs = await arrive(page, 'Gallery');
    await tap(page, gs.gallery!.targets.cards.kai_adult_1);
    let s = (await arrive(page, 'Story')).story!;
    expect(s).toMatchObject({ sceneId: 'kai_adult_1', kind: 'adult', from: 'Gallery' });
    expect(s.stage).toMatchObject({ bg: null, cg: 'cg_dummy_1', portraits: [] });
    s = await complete(page);
    expect(s.text).toBe(scripts.kai_adult_1[0].text);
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
  expect(g.progress!.sceneBonuses).toEqual({ kai: { atk: 3 } });
  expect(g.progress!.seenScenes).toEqual(['ch1_intro', 'kai_adult_1']);
  expect(g.gallery!.entries.find(e => e.id === 'kai_adult_1')!.state).toBe('seen');
  // The bonus reaches the stats: kai_adult_2 asks for attack 25, kai now has 18 + 3.
  expect(g.gallery!.entries.find(e => e.id === 'kai_adult_2')!.missing).toEqual(['카이 공격력 25 이상 (현재 21)']);

  // Replay: plays the same, changes nothing.
  await play();
  expect((await story(page)).replay).toBe(true);
  await next(page);
  s = await next(page);
  expect(s.done).toBe(true);
  g = await arrive(page, 'Gallery');
  expect(g.progress!.sceneBonuses).toEqual({ kai: { atk: 3 } });
  expect(g.progress!.seenScenes).toEqual(['ch1_intro', 'kai_adult_1']);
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
  await seedPack(page, flipPack);
  await seed(page, seedSave());
  const errors = await open(page, `scene=Story&script=${FLIP}`);
  let s = (await arrive(page, 'Story')).story!;
  expect(s.stage).toMatchObject({ bg: 'bg_test_1', cg: null, layers: { bg: 1, standings: 0, cg: 0 } });

  // Three new backgrounds in one frame: each tap pair completes a line and turns the page.
  s = await complete(page);
  await tapsAtOnce(page, Array<Rect>(5).fill(s.targets.dialogue));
  await expect.poll(async () => (await story(page)).line).toBe(3);
  await settle(page);
  expect((await story(page)).stage).toMatchObject({ bg: 'bg_test_4', cg: null, layers: { bg: 1, cg: 0 } });

  // Three CGs in one frame, then the CG closes: no earlier CG is left over the background.
  s = await complete(page);
  await tapsAtOnce(page, Array<Rect>(5).fill(s.targets.dialogue));
  await expect.poll(async () => (await story(page)).line).toBe(6);
  await settle(page);
  expect((await story(page)).stage).toMatchObject({ bg: 'bg_test_4', cg: 'cg_test_3', layers: { bg: 1, cg: 1 } });
  s = await next(page);
  expect(s.line).toBe(7);
  await settle(page);
  expect((await story(page)).stage).toMatchObject({ bg: 'bg_test_4', cg: null, layers: { bg: 1, cg: 0 } });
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
