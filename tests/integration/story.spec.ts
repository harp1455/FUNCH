// Playwright: the story / visual-novel screen (Task 13, docs/ui/ui-direction.md §3.11). Story
// and adult scenes play through it: the player's name in the text (R24), choices that change
// progress, the backlog pausing auto, skip stopping at choices and at the end, and completion
// saving the scene as seen — a scene's bonus counting once — and quick page turns leaving no
// stale picture on stage. Real time (helpers in game.ts, the story drivers in play.ts), except
// where a test says it steps the game by hand (?manual=1).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import {
  EVIDENCE, arrive as arriveAt, build, expectInsideSafe, open, seed, seedPack, seedSave, state as stateOf, tap, tapsAtOnce,
  type Rect,
} from './game';
import { mdScript } from './mdScripts';
import { advanceTo, choicesUp, complete, next, settle, skipOn, story } from './play';
import type { Screens, StoryView } from './screens';

type Knob = { value: number };
/** One game step with ?manual=1 (src/main.ts STEP), in ms. */
const STEP_MS = 1000 / 60;
const theme = JSON.parse(readFileSync(resolve('data/theme.json'), 'utf8')) as {
  motion: Record<'panelIn' | 'rewardReveal' | 'bondReward', { ms: number }>; shape: Record<'dialogueAlpha' | 'cgVeilAlpha', number>;
};
const motion = theme.motion;
const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<
  'textSpeed' | 'autoWaitBaseMs' | 'autoWaitPerCharMs' | 'skipIntervalMs', Knob> & { meta: { playerTitle: string } };
const scripts = JSON.parse(readFileSync(resolve('data/base/scripts.json'), 'utf8')) as Record<string, { text: string }[]>;
const scenes = JSON.parse(readFileSync(resolve('data/base/scenes.json'), 'utf8')) as Record<string, {
  requires: unknown[]; onComplete: { statBonus?: { char: string; mods: Record<string, number> } };
}>;
/** The story scripts, parsed from their md as the game does. */
const INTRO = mdScript('ch1_intro');
const WORLD = mdScript('prologue_world');
const CHOICE_LINE = INTRO.findIndex(l => l.choice);
const CHOICE2 = INTRO.findIndex((l, i) => l.choice && i > CHOICE_LINE);
// Nothing below hard-codes a sentence of the shipped md (the writer revises it): lines are found by
// what they are (a direction, a speaker, a choice) and expected text is the md's own, names filled.
const NAME = '한결'; // seedSave()'s player name
const fill = (t: string): string => t.replaceAll('{{user}}', NAME);
/** The background in force at line `i`: the last `bg` set on or before it. */
const bgAt = (lines: { bg?: string }[], i: number): string | null => lines.slice(0, i + 1).reduceRight<string | null>((a, l) => a ?? l.bg ?? null, null);
/** The first line with a direction: the caption's line. */
const DIRECTION_LINE = INTRO.findIndex(l => l.direction !== undefined);
/** The first line spoken by a named non-protagonist with the player's name in the text. */
const NPC_NAME_LINE = INTRO.findIndex(l => l.speaker !== undefined && l.speaker !== '{{user}}' && l.text.includes('{{user}}'));
/** The first line the protagonist speaks with his own name in it. */
const PLAYER_LINE = INTRO.findIndex(l => l.speaker === '{{user}}' && l.text.includes('{{user}}'));
/** The first line whose speaker is 태호 with his portrait up. */
const TAEHO_LINE = INTRO.findIndex(l => l.speaker === '태호' && l.portrait?.some(p => p.char === 'taeho'));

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
  // adult: its CGs have no picture, and only an adult scene shows a placeholder for one
  scenes: { [FLIP]: { id: FLIP, kind: 'adult', requires: [], script: FLIP, onComplete: {} } },
  scripts: { [FLIP]: FLIP_LINES },
};

/**
 * A plain `w` x `h` PNG of soft colour bands (no figure in it): a test CG whose shape is the point.
 * @example png(32, 18) // 16:9
 */
function png(w: number, h: number): Buffer {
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
    for (let x = 0; x < w; x++) rows.set([90 + Math.round(140 * x / w), 120 + Math.round(100 * y / h), 200], y * (1 + 3 * w) + 1 + 3 * x);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** A test-only story with a 16:9 CG, a tall one, and the CG closed again. Plain dummy text. */
const WHOLE = 'test_cg_whole';
const wholePack = {
  id: 'test_cg', version: '0.1.2',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [],
  scenes: { [WHOLE]: { id: WHOLE, kind: 'story', requires: [], script: WHOLE, onComplete: {} } },
  scripts: { [WHOLE]: [
    { text: '[CG 시험 0]', bg: '지부 1층 사무실, 아침' },
    { text: '[CG 시험 1]', cg: 'cg_test_wide' },
    { text: '[CG 시험 2]', cg: 'cg_test_tall' },
    { text: '[CG 시험 3]', cg: '' },
    { text: '[CG 시험 끝]' },
  ] },
};
const wholeArt = { 'cg_test_wide.png': { data: png(64, 36) }, 'cg_test_tall.png': { data: png(18, 32) } };

type State = Screens;

const state = (page: Page): Promise<State> => stateOf<State>(page);
const arrive = (page: Page, scene: 'Story' | 'Lobby' | 'Gallery' | 'Party'): Promise<State> => arriveAt<State>(page, scene);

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

test('@story the 발령 script shows the player name, takes the second choice, saves it as seen and returns to the lobby', async ({ page }) => {
  test.setTimeout(150_000); // the script is long: every line types itself out in real time
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Story&script=ch1_intro');
  let s = (await arrive(page, 'Story')).story!;
  expect(s).toMatchObject({ sceneId: 'ch1_intro', kind: 'story', from: 'Lobby', replay: false, line: 0, speaker: null, choices: null, done: false });
  expect(s.stage).toMatchObject({ bg: fill(INTRO[0].bg!), cg: null, direction: INTRO[0].direction === undefined ? null : fill(INTRO[0].direction), portraits: [] });
  expect(s.targets.menu.enabled).toBe(true); // the menu popup (settings, help, 이야기 나가기)

  // A line with a direction: the caption shows it, and it goes with the page.
  s = await advanceTo(page, DIRECTION_LINE);
  await complete(page);
  expect((await story(page)).stage.direction).toBe(fill(INTRO[DIRECTION_LINE].direction!));
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/t13-direction.png` });

  // 오 지부장 speaks: {{user}} in the text becomes the saved name; the new background carries over.
  s = await advanceTo(page, NPC_NAME_LINE);
  expect(s).toMatchObject({ speaker: INTRO[NPC_NAME_LINE].speaker });
  s = await complete(page);
  expect(s.text).toBe(fill(INTRO[NPC_NAME_LINE].text));
  expect(s.stage).toMatchObject({ bg: fill(bgAt(INTRO, NPC_NAME_LINE)!), cg: null });

  // The choice line: once it is out the choices show and the next mark does not.
  s = await advanceTo(page, CHOICE_LINE);
  await complete(page);
  s = await choicesUp(page);
  expect(s.choices!.map(c => c.text)).toEqual(INTRO[CHOICE_LINE].choice!.map(c => c.text));
  expect(s).toMatchObject({ waitingChoice: true, nextMark: false });
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/t13-choice.png` });

  const pick = INTRO[CHOICE_LINE].choice![1];
  await tap(page, s.choices![1].rect);
  await expect.poll(async () => (await story(page)).line).toBe(pick.goto);
  expect((await story(page)).choices).toBeNull();
  s = await complete(page);
  expect(s.text).toBe(fill(INTRO[pick.goto].text));

  // The protagonist speaks (a quoted line): {{user}} as the speaker, the honorific as the plate's title.
  s = await advanceTo(page, PLAYER_LINE);
  expect(s).toMatchObject({ speaker: NAME, title: config.meta.playerTitle });
  s = await complete(page);
  expect(s.text).toBe(fill(INTRO[PLAYER_LINE].text));

  // 태호 speaks (the short md name): his portrait is on stage, lit.
  s = await advanceTo(page, TAEHO_LINE);
  expect(s.speaker).toBe('태호');
  s = await complete(page);
  expect(s.stage.portraits.map(p => [p.char, p.pos, p.lit])).toEqual(INTRO[TAEHO_LINE].portrait!.map(p => [p.char, p.pos, true]));
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/t13-story.png` });

  // The second block: its second option raises 태호's affection.
  s = await advanceTo(page, CHOICE2);
  await complete(page);
  s = await choicesUp(page);
  const pick2 = INTRO[CHOICE2].choice![1];
  await tap(page, s.choices![1].rect);
  await expect.poll(async () => (await story(page)).line).toBe(pick2.goto);
  s = await advanceTo(page, INTRO.length - 1);
  s = await next(page);
  expect(s.done).toBe(true);
  // A first play of 발령 goes on to the first hunt's party screen (its `next`).
  const after = await arrive(page, 'Party');
  expect(after.party!.runId).toBe('ch1_hunt1');
  expect(after.progress!.seenScenes).toContain('ch1_intro');
  expect(after.progress!.flags).toEqual([]);
  expect(after.progress!.affection.taeho).toBe(pick2.affection!.delta);

  // Saved: a fresh load reads it back. (Reloaded until the save shows: a reload in the very next
  // moment can still read the old save, see flow.spec.ts.)
  await expect.poll(async () => {
    await page.goto(build('scene=Lobby'));
    const l = await arrive(page, 'Lobby');
    const p = l.progress!;
    return [p.seenScenes.includes('ch1_intro'), p.affection.taeho, l.lobby!.nodes.find(n => n.ref === 'ch1_intro')!.state];
  }, { timeout: 20_000 }).toEqual([true, pick2.affection!.delta, 'done']);
  expect(errors).toEqual([]);
});

test('@story the 발령 script plays its choice branches and rejoins', async ({ page }) => {
  test.setTimeout(150_000); // the script is long: every line types itself out in real time
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Story&script=ch1_intro');
  await arrive(page, 'Story');
  await advanceTo(page, CHOICE_LINE);
  await complete(page);
  let s = await choicesUp(page);
  await tap(page, s.choices![0].rect);
  // the first branch runs line by line up to the line that carries the goto to the rejoin
  const first = INTRO[CHOICE_LINE].choice![0].goto;
  let last = first;
  while (INTRO[last].goto === undefined) last++;
  const join = INTRO[last].goto!;
  await expect.poll(async () => (await story(page)).line).toBe(first);
  for (let i = first + 1; i <= last; i++) {
    s = await next(page);
    expect(s.line).toBe(i);
  }
  s = await next(page); // the other branch is skipped: on to the rejoin
  expect(s.line).toBe(join);
  s = await complete(page);
  expect(s.text).toBe(fill(INTRO[join].text));
  expect(s.speaker).toBe(INTRO[join].speaker ?? null);
  expect(errors).toEqual([]);
});

/** A test-only scene (seedPack): two on stage with the speaker named by the md's short name, a choice with {{user}}. */
const LIT = 'test_stage_lit';
const litPack = {
  id: 'test_lit', version: '0.1.1',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [],
  scenes: { [LIT]: { id: LIT, kind: 'story', requires: [], script: LIT, onComplete: {} } },
  scripts: {
    [LIT]: [
      { speaker: '이준', text: '내가 말한다.', bg: '{{user}}의 방', portrait: [{ char: 'taeho', pos: 'left' }, { char: 'ijun', pos: 'right' }] },
      { speaker: '{{user}}', text: '나다.', portrait: [{ char: 'taeho', pos: 'left' }, { char: 'ijun', pos: 'right' }], choice: [{ text: '{{user}}, 가자', goto: 2 }] },
      { text: '끝', end: true },
    ],
  },
};

test('@story the speaker is lit by character id (a short name), the player is no one on stage, a choice shows the player name', async ({ page }) => {
  await seedPack(page, litPack);
  await seed(page, seedSave());
  const errors = await open(page, `scene=Story&script=${LIT}`);
  await arrive(page, 'Story');
  let s = await complete(page);
  expect(s.speaker).toBe('이준');
  expect(s.stage.portraits.map(p => [p.char, p.lit])).toEqual([['taeho', false], ['ijun', true]]);
  expect(s.stage.bg).toBe('한결의 방'); // the placeholder's label takes the player name too (F6)
  s = await next(page);
  expect(s.stage.portraits.every(p => p.lit)).toBe(true);
  s = await complete(page);
  s = await choicesUp(page);
  expect(s.choices!.map(c => c.text)).toEqual(['한결, 가자']);
  expect(errors).toEqual([]);
});

test('@story a player named like a character on stage lights nobody when the protagonist speaks', async ({ page }) => {
  await seedPack(page, litPack);
  await seed(page, seedSave({ playerName: '강태호' }));
  const errors2 = await open(page, `scene=Story&script=${LIT}`);
  await arrive(page, 'Story');
  await advanceTo(page, 1);
  const s = await complete(page);
  expect(s.speaker).toBe('강태호');
  expect(s.stage.portraits.every(p => p.lit)).toBe(true);
  expect(errors2).toEqual([]);
});

test('@story the prologue plays from its md: black screen, its notes kept off the screen, and on to 발령', async ({ page }) => {
  test.setTimeout(150_000); // the script is long: every line types itself out in real time
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Story&script=prologue_world');
  let s = (await arrive(page, 'Story')).story!;
  expect(s).toMatchObject({ sceneId: 'prologue_world', line: 0 });
  expect(s.stage).toMatchObject({ bg: fill(WORLD[0].bg!), direction: WORLD[0].direction === undefined ? null : fill(WORLD[0].direction) });
  // Its picture notes are [메모: …] (critique 6): a line shows a caption only when its md gives one.
  const mid = Math.floor(WORLD.length / 2);
  s = await advanceTo(page, mid);
  await complete(page);
  expect((await story(page)).stage.direction).toBe(WORLD[mid].direction === undefined ? null : fill(WORLD[mid].direction));
  await page.screenshot({ path: `${EVIDENCE}/t13-prologue.png` });
  s = await advanceTo(page, WORLD.length - 1);
  s = await complete(page);
  const wl = WORLD[WORLD.length - 1];
  expect(s.text).toBe(fill(wl.text));
  expect(s.stage.direction).toBe(wl.direction === undefined ? null : fill(wl.direction));
  expect(`${s.text}${s.stage.direction ?? ''}`).not.toContain('{{');
  expect((await next(page)).done).toBe(true);
  // A first play of the prologue goes on to 발령 (its `next`), which keeps the same `from`.
  s = (await arrive(page, 'Story')).story!;
  expect(s).toMatchObject({ sceneId: 'ch1_intro', from: 'Lobby', replay: false, line: 0 });
  expect(errors).toEqual([]);
});

test('@story while choices wait, taps and skip do nothing; skip also stops on the last line', async ({ page }) => {
  test.setTimeout(90_000);
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Story&script=ch1_intro');
  let s = (await arrive(page, 'Story')).story!;

  // Skip runs through the lines before the choice and stops on it (on this first play it asks first).
  await skipOn(page);
  s = await choicesUp(page);
  expect(s).toMatchObject({ line: CHOICE_LINE, skip: false, waitingChoice: true, nextMark: false, complete: true });

  // Taps on the window are ignored, skip will not start, auto does not pick.
  await tap(page, s.targets.dialogue);
  await tap(page, s.targets.skip);
  await page.waitForTimeout(600);
  s = await story(page);
  expect(s).toMatchObject({ line: CHOICE_LINE, skip: false, waitingChoice: true, nextMark: false });
  expect(s.choices).toHaveLength(2);

  // Pick the first; skip from there follows the rejoin and stops on the second choice.
  await tap(page, s.choices![0].rect);
  await expect.poll(async () => (await story(page)).line).toBe(INTRO[CHOICE_LINE].choice![0].goto);
  await tap(page, (await story(page)).targets.skip);
  s = await choicesUp(page);
  expect(s).toMatchObject({ line: CHOICE2, skip: false, waitingChoice: true });
  await tap(page, s.choices![0].rect);
  await expect.poll(async () => (await story(page)).line).toBe(INTRO[CHOICE2].choice![0].goto);
  await tap(page, (await story(page)).targets.skip);
  await expect.poll(async () => (await story(page)).line, { timeout: 5_000 }).toBe(INTRO.length - 1);
  await page.waitForTimeout(600);
  s = await story(page);
  expect(s).toMatchObject({ line: INTRO.length - 1, skip: false, done: false, complete: true, nextMark: true });

  s = await next(page);
  expect(s.done).toBe(true);
  const after = await arrive(page, 'Party');
  expect(after.progress!.affection.ijun).toBe(INTRO[CHOICE2].choice![0].affection!.delta);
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
  // taeho_adult_1 waits on the first hunt and 「첫 과열」 (data/base/scenes.json).
  const stories = ['ch1_intro', 'ch1_amp', 'ch1_firstheat'];
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: stories }));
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
  expect(g.progress!.seenScenes).toEqual([...stories, 'taeho_adult_1']);
  expect(g.gallery!.entries.find(e => e.id === 'taeho_adult_1')!.state).toBe('seen');
  // The bonus reaches the stats: taeho_adult_2 asks for attack 25, taeho now has 14 + 3.
  expect(g.gallery!.entries.find(e => e.id === 'taeho_adult_2')!.missing).toEqual([
    '퀘스트: 재개발 구역 토벌 완료', '강태호 공격력 25 이상 (현재 17)', '강태호 호감도 30 이상 (현재 0)',
  ]);

  // Replay: plays the same, changes nothing.
  await play();
  expect((await story(page)).replay).toBe(true);
  await next(page);
  s = await next(page);
  expect(s.done).toBe(true);
  g = await arrive(page, 'Gallery');
  expect(g.progress!.sceneBonuses).toEqual({ taeho: { atk: 3 } });
  expect(g.progress!.seenScenes).toEqual([...stories, 'taeho_adult_1']);
  expect(errors).toEqual([]);
});

test('@story a 20:9 screen keeps text and controls inside the safe area while the stage bleeds', async ({ page }) => {
  test.setTimeout(150_000); // the script is long: every line types itself out in real time
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Story&script=ch1_intro', 2400, 1080);
  await arrive(page, 'Story');
  await advanceTo(page, DIRECTION_LINE);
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
  // The scene counts as seen, so 스킵 goes on at once (a scene not seen yet asks first, skipPopup.ts).
  await seedPack(page, flipPack);
  await seed(page, seedSave({ seenScenes: [FLIP] }));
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

for (const [w, h] of [[2340, 1080], [1920, 1440]]) {
  test(`@story a CG is shown whole and the window goes sheer over it, then back (${w}x${h})`, async ({ page }) => {
    // ui-direction §3.11: the man in a CG is seen from head to foot on every screen shape, and the
    // window's night thins so the picture shows through the lines.
    await seedPack(page, wholePack, wholeArt);
    await seed(page, seedSave());
    const errors = await open(page, `scene=Story&script=${WHOLE}`, w, h);
    let s = (await arrive(page, 'Story')).story!;
    expect(s.stage.cgArea).toBeNull();
    expect(s.veil).toBe(theme.shape.dialogueAlpha);

    await complete(page);
    await next(page);
    await expect.poll(async () => (await story(page)).veil).toBe(theme.shape.cgVeilAlpha);
    s = await story(page);
    // 16:9 on a wider or taller view: the whole picture on the safe area, the view round it its soft copy.
    expect(s.stage).toMatchObject({ cg: 'cg_test_wide', cgArea: { x: 0, y: 0, w: 1920, h: 1080 }, layers: { cg: 1 } });
    expect(await page.evaluate(() => window.__phaserGame!.textures.exists('cg_test_wide~soft'))).toBe(true);
    await complete(page);
    await settle(page);
    expectInsideSafe(await state(page));
    await page.screenshot({ path: `${EVIDENCE}/story-cg-whole-${w}x${h}.png` });

    // A tall picture is not cut either: the view's whole height, centred.
    await next(page);
    await expect.poll(async () => (await story(page)).stage.cg).toBe('cg_test_tall');
    const { view, story: { stage: { cgArea: tall } } } = await state(page) as State & { story: NonNullable<State['story']> };
    expect(tall!.h).toBeCloseTo(view.h, 6);
    expect(tall!.y).toBeCloseTo(view.y, 6);
    expect(tall!.w).toBeCloseTo(view.h * 18 / 32, 6);
    expect(tall!.x + tall!.w / 2).toBeCloseTo(960, 6);

    // The CG closes: the usual window again.
    await complete(page);
    await next(page);
    await expect.poll(async () => (await story(page)).veil).toBe(theme.shape.dialogueAlpha);
    expect((await story(page)).stage).toMatchObject({ cg: null, cgArea: null });

    // Leaving the story lets the CGs and their soft copies go.
    await page.evaluate(() => { window.__phaserGame!.scene.getScene('Story').scene.start('Lobby'); });
    await arrive(page, 'Lobby');
    for (const key of ['cg_test_wide', 'cg_test_wide~soft', 'cg_test_tall~soft']) {
      expect(await page.evaluate(k => window.__phaserGame!.textures.exists(k), key), key).toBe(false);
    }
    expect(errors).toEqual([]);
  });
}

test('@story a 결속 장면\'s first view ends on a reward panel with its gain, the 히트 it released and his next goal, which goes on by itself; a plain replay has none', async ({ page }) => {
  // Arrange: taeho_adult_1 open and unseen (the hunt done, 「첫 과열」 seen), and 태호 carrying some 히트.
  const stories = ['ch1_intro', 'ch1_amp', 'ch1_firstheat'];
  const bonus = scenes.taeho_adult_1.onComplete.statBonus!;
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: stories, fatigue: { taeho: 40 } }));
  const errors = await open(page, 'scene=Gallery');
  const play = async (): Promise<StoryView> => {
    await tap(page, (await arrive(page, 'Gallery')).gallery!.targets.cards.taeho_adult_1);
    await arrive(page, 'Story');
    await complete(page);
    let v = await story(page);
    while (!v.done) v = await next(page);
    return v;
  };

  // Act: the first view to its end.
  const first = await play();

  // Assert: the panel names the gain and the next goal on the progress just made…
  expect(first.replay).toBe(false);
  expect(first.reward).toMatchObject({
    title: '강태호 · 1단계', gains: [`강태호 공격력 +${bonus.mods.atk}`, '강태호 히트 0'], calm: null,
    next: `다음 결속: 강태호 · 2단계, 조건 1/${scenes.taeho_adult_2.requires.length}`,
  });
  await page.waitForTimeout(theme.motion.rewardReveal.ms + 100);
  const held = await state(page);
  expect(held.scene).toBe('Story');
  expect(held.story!.reward).not.toBeNull();
  expectInsideSafe(held);
  await page.screenshot({ path: `${EVIDENCE}/story-bond-reward.png` });
  // …and the story goes back by itself, with no tap.
  let g = await arrive(page, 'Gallery');
  expect(g.progress!.sceneBonuses).toEqual({ [bonus.char]: bonus.mods });
  expect(g.progress!.fatigue.taeho).toBe(0); // the first full view released it, from 회상 too

  // A plain replay gives nothing, so it shows no panel.
  const again = await play();
  expect(again).toMatchObject({ replay: true, reward: null });
  g = await arrive(page, 'Gallery');
  expect(g.progress!.seenScenes).toEqual([...stories, 'taeho_adult_1']);
  expect(errors).toEqual([]);
});
