// Playwright: chapter 1's bridge scenes around the first hunt (data/base/runs.json ch1_hunt1).
// 「첫 출동」 is the hunt's intro (RunDef `intro`): the party screen's 출격 plays it while the save has
// not seen it, its end opens the hunt on its pick, and 이야기 나가기 goes back to the party screen
// with nothing recorded. 「첫 과열」 is where the hunt's first win goes on (RunDef `next`): the
// result's 이야기 계속 opens it, and its first full play goes on into 강태호 · 1단계 (SceneDef `next`,
// core/story.ts chainTarget) when that scene may open — on this build its dummy script plays; on a
// boot that only stands in for it, the chain stops at the lobby. Every check reads its ids and
// numbers from data/ and the md scripts. The screenshots are for a person to look at: a 960x540
// page at deviceScaleFactor 2 holds the game's own 1920x1080 frame pixel for pixel. Real time
// (helpers in game.ts, the story and hunt drivers in play.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, bootCard, expectInsideSafe, hold, open, seed, seedSave, state as stateOf, tap, tapCard } from './game';
import { mdScript } from './mdScripts';
import {
  advanceTo, anyReady, choicesUp, complete, depart, leave, next, playToResult, quitStory, settle, skipOn, skipToEnd, takeFirst, type HuntDef,
} from './play';
import type { Screen, Screens } from './screens';

const read = <T>(path: string): T => JSON.parse(readFileSync(resolve(path), 'utf8')) as T;
const runs = read<Record<string, HuntDef & { completesQuest: string; intro?: { scene: string }; next?: { scene: string } }>>('data/base/runs.json');
const scenes = read<Record<string, {
  kind: string; char?: string; next?: { scene: string };
  onComplete: { statBonus?: { char: string; mods: Record<string, number> }; heat?: { char: string; delta: number } | { char: string; delta: number }[] };
}>>('data/base/scenes.json');
const scripts = read<Record<string, { text: string }[]>>('data/base/scripts.json');
/** 과열's mark (data/config.json overheatAt): 「첫 과열」 brings 태호's 히트 there (onComplete.heat). */
const OVERHEAT = read<{ overheatAt: { value: number } }>('data/config.json').overheatAt.value;

const HUNT_ID = 'ch1_hunt1';
const HUNT = runs[HUNT_ID];
/** 「첫 출동」, the hunt's intro story. */
const AMP = HUNT.intro!.scene;
/** 「첫 과열」, the story its first win goes on to, and the bond scene that story goes on into. */
const FIRSTHEAT = HUNT.next!.scene;
const BOND = scenes[FIRSTHEAT].next!.scene;
/**
 * 「첫 과열」's 히트 changes (onComplete.heat, a list): the one it raises (태호, to 과열) and the one it
 * releases (이준, whom 태호 takes off-screen).
 */
const FIRSTHEAT_HEAT = [scenes[FIRSTHEAT].onComplete.heat ?? []].flat();
const HEATED = FIRSTHEAT_HEAT.find(h => h.delta > 0)!.char;
const RELEASED = FIRSTHEAT_HEAT.find(h => h.delta < 0)!.char;
const PAST_INTRO = ['prologue_world', 'ch1_intro'];
const PARTY = ['taeho', 'ijun'];
/** The page size the screenshots are taken at (with deviceScaleFactor 2: 1920x1080 pixels). */
const W = 960, H = 540;

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);

/** Waits until the story screen plays `sceneId` and is ready (a chained scene restarts the same screen). */
async function storyOf(page: Page, sceneId: string): Promise<NonNullable<Screens['story']>> {
  await expect.poll(async () => (await state(page)).story?.sceneId, { timeout: 10_000 }).toBe(sceneId);
  return (await arrive(page, 'Story')).story!;
}

test.use({ deviceScaleFactor: 2 });
test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@run 출격 plays 「첫 출동」 first while it is unseen, its end opens the hunt on its pick, and the next 출격 goes straight to the pick', async ({ page }) => {
  test.setTimeout(120_000);
  // Arrange: a new game just after 발령.
  await seed(page, seedSave({ seenScenes: PAST_INTRO, party: PARTY }));
  const errors = await open(page, 'scene=Lobby&seed=1', W, H);

  // Act: the lobby's 출격, then the party screen's.
  let s = await depart(page);

  // Assert: the intro story, the second story of chapter 1, played for the run; the party is saved.
  expect(s.scene).toBe('Story');
  expect(s.story).toMatchObject({ sceneId: AMP, kind: 'story', heading: '제1장 2화 「첫 출동」', run: HUNT_ID, from: 'Lobby', replay: false, standIn: null });
  expect(s.progress!.party).toEqual(PARTY);
  expect(s.progress!.seenScenes).toEqual(PAST_INTRO);
  // A spoken page, kept as evidence.
  const lines = mdScript(AMP);
  const spoken = lines.findIndex(l => l.speaker);
  let st = await advanceTo(page, spoken);
  st = await complete(page);
  expect(st.speaker).not.toBeNull();
  expect(st.stage.portraits.map(p => p.char).sort()).toEqual([...PARTY].sort());
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/bridge-first-dispatch.png` });

  // Its end: the hunt's opening pick, with the story recorded.
  await skipToEnd(page, AMP);
  s = await anyReady(page);
  expect(s.scene).toBe('Augment');
  expect(s.augment!.over).toBeNull(); // the pick before the first battle
  expect(s.progress!.seenScenes).toEqual([...PAST_INTRO, AMP]);

  // The next 출격 (after giving this hunt up before its first battle): straight to the pick.
  await takeFirst(page);
  s = await arrive(page, 'Run');
  expect(s.run!.runId).toBe(HUNT_ID);
  await hold(page, s.run!.abandon.rect, () => expect.poll(async () => (await state(page)).scene, { timeout: 15_000 }).toBe('Result'));
  s = await arrive(page, 'Result');
  expect(s.result).toMatchObject({ outcome: 'lost', forfeit: true, story: null, cta: { label: '로비로' } });
  await tap(page, s.result!.cta.rect);
  s = await depart(page);
  expect(s.scene).toBe('Augment');
  expect(s.augment!.over).toBeNull();
  expect(s.progress!.seenScenes).toEqual([...PAST_INTRO, AMP]);
  expect(errors).toEqual([]);
});

test('@story 이야기 나가기 during 「첫 출동」 goes back to the party screen and records nothing; 출격 plays it again', async ({ page }) => {
  test.setTimeout(90_000);
  // Arrange: the intro story is up after 출격.
  await seed(page, seedSave({ seenScenes: PAST_INTRO, party: PARTY }));
  const errors = await open(page, 'scene=Lobby&seed=1', W, H);
  let s = await depart(page);
  expect(s.story).toMatchObject({ sceneId: AMP, run: HUNT_ID });
  await complete(page);

  // Act: leave it from the menu.
  await quitStory(page);

  // Assert: the party screen for the same hunt, the story unseen; 출격 plays it again from its first page.
  s = await arrive(page, 'Party');
  expect(s.party).toMatchObject({ mode: 'sortie', runId: HUNT_ID });
  expect(s.party!.cta.label).toBe('출격');
  expect(s.progress!.seenScenes).toEqual(PAST_INTRO);
  await tap(page, s.party!.cta.rect);
  await leave(page, 'Party');
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: AMP, run: HUNT_ID, replay: false, line: 0 });
  expect(errors).toEqual([]);
});

test('@story the first win of the hunt goes on into 「첫 과열」, and its end into 강태호 · 1단계: both recorded, with his bonus', async ({ page }) => {
  test.setTimeout(240_000);
  // Arrange: 「첫 출동」 seen; the party at level 3, so AUTO is sure to win the hunt.
  await seed(page, seedSave({ seenScenes: [...PAST_INTRO, AMP], party: PARTY, exp: Object.fromEntries(PARTY.map(id => [id, 150])) }));
  const errors = await open(page, `scene=Run&run=${HUNT_ID}&seed=1`, W, H);

  // Act: win the hunt, then 이야기 계속.
  await playToResult(page, HUNT);
  let s = await state(page);
  expect(s.result).toMatchObject({ outcome: 'won', story: FIRSTHEAT, unlocked: [], cta: { label: '이야기 계속', enabled: true } });
  // the hunt left 이준 some 히트, which 「첫 과열」 will release
  expect(s.result!.fatigue[RELEASED].now).toBeGreaterThan(0);
  // the win brought each member closer (통합 15: config winAffection, more with every medal)
  const won = s.result!.affection;
  expect(Object.values(won).every(n => n > 0)).toBe(true);
  await tap(page, s.result!.cta.rect);

  // Assert: 「첫 과열」, the third story of chapter 1, with its choice.
  let st = await storyOf(page, FIRSTHEAT);
  expect(st).toMatchObject({ kind: 'story', heading: '제1장 3화 「첫 과열」', from: 'Lobby', run: null, replay: false, standIn: null });
  const lines = mdScript(FIRSTHEAT);
  const at = lines.findIndex(l => l.choice);
  const pick = lines[at].choice![0];
  await skipOn(page); // skip stops at the choice
  await expect.poll(async () => (await state(page)).story!.waitingChoice, { timeout: 30_000 }).toBe(true);
  st = await choicesUp(page);
  expect(st.line).toBe(at);
  expect(st.choices!.map(c => c.text)).toEqual(lines[at].choice!.map(c => c.text));
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/bridge-first-overheat-choice.png` });
  await tap(page, st.choices![0].rect);
  await expect.poll(async () => (await state(page)).story!.line).not.toBe(at);
  await skipToEnd(page, FIRSTHEAT);

  // …then at once the bond scene, its dummy script on this build. 「첫 과열」 has brought 태호 to 과열
  // and released 이준 to 0 (onComplete.heat).
  st = await storyOf(page, BOND);
  expect(st).toMatchObject({ kind: 'adult', from: 'Lobby', replay: false, standIn: null });
  expect([HEATED, RELEASED]).toEqual(PARTY);
  expect(HEATED).toBe(scenes[BOND].char);
  const heated = (await state(page)).progress!.fatigue;
  expect(heated[HEATED]).toBe(OVERHEAT);
  expect(heated[RELEASED]).toBe(0);
  st = await complete(page);
  expect(st.text).toBe(scripts[BOND][0].text);
  while (!(await next(page)).done) { /* the dummy lines */ }

  // …and the lobby, with both scenes seen, the choice's affection and the bond scene's bonus.
  s = await arrive(page, 'Lobby');
  const bonus = scenes[BOND].onComplete.statBonus!;
  expect(s.progress!.seenScenes).toEqual([...PAST_INTRO, AMP, FIRSTHEAT, BOND]);
  expect(s.progress!.sceneBonuses).toEqual({ [bonus.char]: bonus.mods });
  expect(s.progress!.affection[pick.affection!.char]).toBe(pick.affection!.delta + (won[pick.affection!.char] ?? 0));
  expect(s.progress!.questsDone).toEqual([HUNT.completesQuest]);
  // the bond scene, seen to its end the first time, released his 히트; 이준's stays at 0
  expect(s.progress!.fatigue[HEATED]).toBe(0);
  expect(s.progress!.fatigue[RELEASED]).toBe(0);
  const node = (ref: string): string => s.lobby!.nodes.find(n => n.ref === ref)!.state;
  expect([node(FIRSTHEAT), node(BOND), node('ch1_mujin')]).toEqual(['done', 'done', 'open']);
  expect(errors).toEqual([]);
});

test('@story on a boot that only stands in for 강태호 · 1단계, 「첫 과열」 ends at the lobby and records only itself (critique 새1)', async ({ page }) => {
  test.setTimeout(90_000);
  // Arrange: a content server the game cannot reach yet, so it boots with the base pack, whose adult
  // scripts are dummies it only stands in for; the hunt won and 「첫 과열」 unseen.
  await page.addInitScript(() => {
    window.__funchContent = { baseUrl: 'https://content.test/live', fetchBytes: async () => { throw new Error('offline'); } };
  });
  await seed(page, seedSave({ seenScenes: [...PAST_INTRO, AMP], questsDone: [HUNT.completesQuest], party: PARTY }));
  const errors = await open(page, `scene=Story&script=${FIRSTHEAT}`, W, H);
  // Nothing is installed and the server does not answer: the first-run screen says so, and 나중에 goes on.
  await bootCard(page, 'content', 'offline');
  await tapCard(page, 'first-later');
  let s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: FIRSTHEAT, replay: false, standIn: null });

  // Act: play it through, taking the first option.
  for (;;) {
    await skipOn(page);
    await expect.poll(async () => {
      const v = (await state(page)).story!;
      return v.waitingChoice || v.line === mdScript(FIRSTHEAT).length - 1;
    }, { timeout: 30_000 }).toBe(true);
    const v = (await state(page)).story!;
    if (!v.waitingChoice) break;
    await tap(page, (await choicesUp(page)).choices![0].rect);
    await expect.poll(async () => (await state(page)).story!.line).not.toBe(v.line);
  }
  expect((await next(page)).done).toBe(true);

  // Assert: the lobby, not the stand-in; only 「첫 과열」 is recorded.
  s = await arrive(page, 'Lobby');
  expect(s.progress!.seenScenes).toEqual([...PAST_INTRO, AMP, FIRSTHEAT]);
  expect(s.progress!.sceneBonuses).toEqual({});
  // 「첫 과열」 brought 태호 to 과열 and nothing released it: he stays overheated until 과열 진정
  expect(s.progress!.fatigue[HEATED]).toBe(OVERHEAT);
  expect(s.lobby!.nodes.find(n => n.ref === BOND)).toMatchObject({ state: 'locked', missing: ['콘텐츠를 받으면 열립니다'] });
  expect(errors).toEqual([]);
});
