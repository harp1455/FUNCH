// Playwright @loop (Task 15): one turn of the core loop, from a fresh save, through the screens
// alone — the title's first-run name entry (R24), the chapter's opening story ch1_intro, the hunt
// ch1_hunt1 won with the party the save starts with, 상담 in the care room until taeho's affection meets
// taeho_adult_1's condition (R25: 케어 waits on the hunt), the gallery showing taeho_adult_1 unlocked,
// the scene played (dummy text only), and taeho's stat raised by its bonus on the party screen.
// Then a reload: everything the loop earned is still there. ?seed=1 makes the run the same every
// time (R30). Every number the checks expect comes from data/. Real time (helpers in game.ts, the
// story and hunt drivers in play.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, state as stateOf, tap } from './game';
import { advanceTo, anyReady, careAction, complete, leave, next, paid, passGreeting, playToResult, settle, story, type HuntDef } from './play';
import { mdScript } from './mdScripts';
import type { Screen, Screens, Stat } from './screens';

const read = <T>(path: string): T => JSON.parse(readFileSync(resolve(path), 'utf8')) as T;
const config = read<Record<'careMax' | 'levelGrowth' | 'levelGrowthMin', { value: number }>>('data/config.json');
/** 상담 (data/care_actions.json): the care action the loop uses. */
const TALK = read<{ actions: { id: string; affection: number }[] }>('data/care_actions.json').actions.find(a => a.id === 'talk')!;
const characters = read<Record<string, { name: string; base: Record<Stat, number> }>>('data/base/characters.json');
const runs = read<Record<string, HuntDef & { rewards: { exp: number; currency: number }; completesQuest: string }>>('data/base/runs.json');
type Requirement = { kind: string; id?: string; char?: string; gte?: number };
const scenes = read<Record<string, {
  requires: Requirement[];
  onComplete: { statBonus?: { char: string; mods: Partial<Record<Stat, number>> } };
}>>('data/base/scenes.json');
const scripts = read<Record<string, { text: string }[]>>('data/base/scripts.json');
const INTRO_LINES = mdScript('ch1_intro');

/** The name the new player types on the title. */
const NAME = '서윤';
const INTRO = 'ch1_intro';
const PROLOGUE = 'prologue_world';
const HUNT_ID = 'ch1_hunt1';
const HUNT = runs[HUNT_ID];
const ADULT = 'taeho_adult_1';
const TAEHO = 'taeho';
/** A new game's party: the characters with no `joins` (taeho and ijun). */
const PARTY = ['taeho', 'ijun'];
/** taeho_adult_1 waits on the hunt's quest and on taeho's affection (data/base/scenes.json). */
const QUEST = scenes[ADULT].requires.find(r => r.kind === 'quest')!.id!;
const AFFECTION_NEEDED = scenes[ADULT].requires.find(r => r.kind === 'affection' && r.char === TAEHO)!.gte!;
/** What playing taeho_adult_1 adds to taeho's stats: one stat, one amount. */
const BONUS = scenes[ADULT].onComplete.statBonus!;
const [BONUS_STAT, BONUS_GAIN] = Object.entries(BONUS.mods)[0] as [Stat, number];
/** That stat at level 2, which the hunt takes him to (each level adds config levelGrowth of the base, at least levelGrowthMin). */
const BASE_STAT = characters[TAEHO].base[BONUS_STAT]
  + Math.max(config.levelGrowthMin.value, Math.round(characters[TAEHO].base[BONUS_STAT] * config.levelGrowth.value));
/** What the first option of each ch1_intro choice (the story driver's pick) gives: only the second block has an effect. */
const INTRO_EFFECT = INTRO_LINES.flatMap(l => l.choice?.[0].affection ?? [])[0];
const INTRO_AFFECTION = INTRO_EFFECT.char === TAEHO ? INTRO_EFFECT.delta : 0;

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
/** Keeps a step of the loop as evidence, once the screen's entrance has settled. */
async function shot(page: Page, name: string): Promise<void> {
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/t15-loop-${name}.png` });
}

/** Plays the story scene that is up to its end (taking the first choice on the way). */
async function playStoryToEnd(page: Page, script: string): Promise<void> {
  await advanceTo(page, (script === INTRO ? INTRO_LINES : scripts[script]).length - 1);
  expect((await next(page)).done).toBe(true);
}

/** Skips the story scene that is up (skip stops on the last page), then taps through its end. */
async function skipToEnd(page: Page, script: string): Promise<void> {
  await tap(page, (await story(page)).targets.skip);
  await expect.poll(async () => (await story(page)).line, { timeout: 20_000 }).toBe(mdScript(script).length - 1);
  expect((await next(page)).done).toBe(true);
}

/** From the lobby, opens the party screen with 편성 and returns taeho's shown stat; then back to the lobby. */
async function shownKaiStat(page: Page): Promise<{ value: number; text: string }> {
  const s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.party.rect);
  const p = (await arrive(page, 'Party')).party!;
  expect(p).toMatchObject({ mode: 'edit', selected: TAEHO });
  const { value, text } = p.stats[BONUS_STAT];
  await tap(page, p.targets.back);
  await arrive(page, 'Lobby');
  return { value, text };
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@loop a fresh save plays one turn of the loop: name, story, hunt, care, unlocked scene, stat bonus, and it all persists after a reload', async ({ page }) => {
  test.setTimeout(300_000);
  expect(AFFECTION_NEEDED).toBeGreaterThan(INTRO_AFFECTION); // 케어 is needed to get there
  const errors = await open(page, 'seed=1');

  // 1. Title, first run: the name entry, then the prologue and 발령 (the first-run chain), which
  //    ends on the first hunt's party screen.
  let s = await arrive(page, 'Title');
  expect(s.progress).toMatchObject({ playerName: '', questsDone: [], seenScenes: [], party: PARTY, affection: { [TAEHO]: 0 } });
  expect((await page.evaluate(() => window.game!.state as { seed: number })).seed).toBe(1);
  await tap(page, s.title!.targets.start);
  await expect.poll(async () => (await state(page)).title?.modal).toBe('name');
  await page.locator('#player-name').fill(NAME);
  await expect.poll(async () => (await state(page)).title?.confirm?.enabled).toBe(true);
  await settle(page); // the popup's entrance: 결정 is where it stays
  await tap(page, (await state(page)).title!.confirm!.rect);
  let st = (await arrive(page, 'Story')).story!;
  expect(st).toMatchObject({ sceneId: PROLOGUE, from: 'Lobby', replay: false });
  await skipToEnd(page, PROLOGUE);

  // 2. 발령: the typed name in the text; played to the end, it opens the first hunt's party screen.
  st = (await arrive(page, 'Story')).story!;
  expect(st).toMatchObject({ sceneId: INTRO, kind: 'story', from: 'Lobby', replay: false });
  st = await advanceTo(page, INTRO_LINES.findIndex(l => l.text.includes('{{user}}')));
  st = await complete(page);
  expect(st.text).toContain(NAME);
  await shot(page, '2-story');
  await playStoryToEnd(page, INTRO);
  s = await arrive(page, 'Party');
  expect(s.party).toMatchObject({ mode: 'sortie', runId: HUNT_ID });
  expect(s.progress!.playerName).toBe(NAME);
  expect(s.progress!.seenScenes).toEqual([PROLOGUE, INTRO]);
  expect(s.progress!.affection[TAEHO]).toBe(INTRO_AFFECTION);
  expect(s.progress!.affection[INTRO_EFFECT.char] ?? 0).toBe(INTRO_EFFECT.char === TAEHO ? INTRO_AFFECTION : INTRO_EFFECT.delta);

  // 3. 출격 → the hunt, won with the party the save starts with.
  expect(s.party!.cta.label).toBe('출격');
  await tap(page, s.party!.cta.rect);
  await leave(page, 'Party');
  expect((await anyReady(page)).scene).toBe('Augment'); // the hunt opens on a pick
  const seen = await playToResult(page, HUNT);
  expect(seen.filter(x => x === 'Battle')).toHaveLength(HUNT.battles.length);
  s = await state(page);
  expect(s.result).toMatchObject({
    outcome: 'won', title: '토벌 완료', exp: Object.fromEntries(PARTY.map(id => [id, HUNT.rewards.exp])), currency: paid(HUNT, s.result!),
    unlocked: [], // taeho_adult_1 still waits on affection
  });
  // The hunt's exp is enough for a level, and the level teaches each of them something.
  for (const id of PARTY) {
    expect(s.result!.levels[id], id).toEqual([1, 2]);
    expect(s.result!.learned[id].length, id).toBeGreaterThan(0);
  }
  const purse = paid(HUNT, s.result!);
  await shot(page, '3-result');
  await tap(page, s.result!.cta.rect);
  s = await arrive(page, 'Lobby');
  expect(s.progress).toMatchObject({ questsDone: [QUEST], currency: purse });
  expect(s.lobby!.nodes.find(n => n.ref === INTRO)!.state).toBe('done');
  expect(s.lobby!.buttons.gallery.isNew).toBe(false);

  // 4. 케어 is open now (R25): in the care room each 상담 adds its affection and spends a care
  //    chance (the hunt refilled them), until taeho_adult_1's affection is met.
  expect(s.lobby!.buttons.care).toMatchObject({ enabled: true, caption: `케어 기회 ${config.careMax.value} / ${config.careMax.value}` });
  const before = await shownKaiStat(page);
  expect(before).toEqual({ value: BASE_STAT, text: String(BASE_STAT) });
  s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.care.rect);
  s = await arrive(page, 'Care');
  expect(s.care!.selected).toBe(TAEHO);
  let affection = s.care!.members.find(m => m.id === TAEHO)!.affection;
  while (affection < AFFECTION_NEEDED) {
    s = await careAction(page, 'talk');
    affection += TALK.affection;
    expect(s.care!.members.find(m => m.id === TAEHO)!.affection).toBe(affection);
  }
  expect(s.progress!.affection[TAEHO]).toBe(affection);
  await shot(page, '4-care');
  await tap(page, s.care!.back.rect);
  s = await arrive(page, 'Lobby');
  expect(s.lobby!.buttons.gallery.isNew).toBe(true);

  // 5. 회상: taeho_adult_1 is NEW with nothing missing; played, it is seen and its bonus is applied.
  await tap(page, s.lobby!.buttons.gallery.rect);
  s = await arrive(page, 'Gallery');
  expect(s.gallery!.entries.find(e => e.id === ADULT)).toMatchObject({ state: 'new', missing: [] });
  await shot(page, '5-gallery');
  await tap(page, s.gallery!.targets.cards[ADULT]);
  st = (await arrive(page, 'Story')).story!;
  expect(st).toMatchObject({ sceneId: ADULT, kind: 'adult', from: 'Gallery', replay: false });
  st = await complete(page);
  expect(st.text).toBe(scripts[ADULT][0].text); // the dummy line, nothing else
  await shot(page, '6-scene');
  await playStoryToEnd(page, ADULT);
  s = await arrive(page, 'Gallery');
  expect(s.gallery!.entries.find(e => e.id === ADULT)!.state).toBe('seen');
  expect(s.progress!.seenScenes).toEqual([PROLOGUE, INTRO, ADULT]);
  expect(s.progress!.sceneBonuses).toEqual({ [BONUS.char]: BONUS.mods });

  // 6. Kai's stat, as the party screen shows it, has risen by the bonus.
  await tap(page, s.gallery!.targets.back);
  const raised = BASE_STAT + BONUS_GAIN;
  s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.party.rect);
  const p = (await arrive(page, 'Party')).party!;
  expect(p.selected).toBe(TAEHO);
  expect(p.stats[BONUS_STAT]).toMatchObject({ value: raised, text: String(raised) });
  await shot(page, '7-stat');

  // 7. Reload: the save carries the whole loop. (Reloaded until the save shows: a reload in the
  //    very next moment can still read the old save, see flow.spec.ts.) The title goes straight
  //    to the lobby (the name is kept), the scene stays seen and the bonus stays applied.
  const earned = {
    playerName: NAME, questsDone: [QUEST], seenScenes: [PROLOGUE, INTRO, ADULT], currency: purse,
    affection, sceneBonuses: { [BONUS.char]: BONUS.mods },
  };
  await expect.poll(async () => {
    await page.reload();
    const q = (await arrive(page, 'Title')).progress!;
    return { ...q, affection: q.affection[TAEHO] };
  }, { timeout: 20_000 }).toMatchObject(earned);
  s = await state(page);
  expect(s.title!.modal).toBeNull();
  await tap(page, s.title!.targets.start);
  await passGreeting(page); // the opening was seen: a roster member's greeting, then the lobby
  s = await arrive(page, 'Lobby');
  expect(s.progress!.affection[TAEHO]).toBe(affection);
  expect(s.lobby!.buttons.care.enabled).toBe(true);
  expect(await shownKaiStat(page)).toEqual({ value: raised, text: String(raised) });
  s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.gallery.rect);
  s = await arrive(page, 'Gallery');
  expect(s.gallery!.entries.find(e => e.id === ADULT)!.state).toBe('seen');
  await shot(page, '8-reload-gallery');
  expect(errors).toEqual([]);
});
