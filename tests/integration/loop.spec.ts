// Playwright @loop (Task 15): one turn of the core loop, from a fresh save, through the screens
// alone — the title's first-run name entry (R24), the chapter's opening story ch1_intro, the first
// hunt's intro 「첫 출동」 (RunDef intro) and the hunt ch1_hunt1 won with the party the save starts
// with, the result's 이야기 계속 into 「첫 과열」 (RunDef next), whose end goes on into taeho_adult_1
// (dummy text only) and its stat bonus. Then 이준's first scene, which neither story opens: one 강화
// on the party screen for its attack and 상담 in the care room for its affection (R25: 케어 waits on
// the hunt), the gallery showing it unlocked, the scene played, and both bonuses on the party
// screen. Then a reload: everything the loop earned is still there. ?seed=1 makes the run the same
// every time (R30). Every number the checks expect comes from data/. Real time (helpers in
// game.ts, the story and hunt drivers in play.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, state as stateOf, tap } from './game';
import {
  advanceTo, anyReady, careAction, complete, next, paid, passGreeting, playToResult, settle, skipThroughChoices, skipToEnd, type HuntDef,
} from './play';
import { mdScript } from './mdScripts';
import type { Screen, Screens, Stat } from './screens';

const read = <T>(path: string): T => JSON.parse(readFileSync(resolve(path), 'utf8')) as T;
const config = read<Record<'careMax' | 'levelGrowth' | 'levelGrowthMin', { value: number }>>('data/config.json');
/** 상담 (data/care_actions.json): the care action the loop uses. */
const TALK = read<{ actions: { id: string; affection: number }[] }>('data/care_actions.json').actions.find(a => a.id === 'talk')!;
const characters = read<Record<string, { name: string; base: Record<Stat, number> }>>('data/base/characters.json');
const upgrades = read<{ stat: Stat; perLevel: number; costBase: number }[]>('data/base/upgrades.json');
const runs = read<Record<string, HuntDef & {
  rewards: { exp: number; currency: number }; completesQuest: string; intro?: { scene: string }; next?: { scene: string };
}>>('data/base/runs.json');
type Requirement = { kind: string; id?: string; char?: string; stat?: Stat; gte?: number };
const scenes = read<Record<string, {
  requires: Requirement[];
  next?: { scene: string };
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
/** The hunt's intro story (「첫 출동」) and the story its first win goes on to (「첫 과열」). */
const AMP = HUNT.intro!.scene;
const FIRSTHEAT = HUNT.next!.scene;
/** The bond scene 「첫 과열」 goes on into (taeho_adult_1), and 이준's first one. */
const ADULT = scenes[FIRSTHEAT].next!.scene;
const IJUN_ADULT = 'ijun_adult_1';
const TAEHO = 'taeho';
const IJUN = 'ijun';
/** A new game's party: the characters with no `joins` (taeho and ijun). */
const PARTY = [TAEHO, IJUN];
/** taeho_adult_1 waits on the hunt's quest. */
const QUEST = scenes[ADULT].requires.find(r => r.kind === 'quest')!.id!;
/** What a bond scene adds to its character's stats: one stat, one amount. */
const bonusOf = (scene: string): { char: string; stat: Stat; gain: number; mods: Partial<Record<Stat, number>> } => {
  const b = scenes[scene].onComplete.statBonus!;
  const [stat, gain] = Object.entries(b.mods)[0] as [Stat, number];
  return { char: b.char, stat, gain, mods: b.mods };
};
const BONUS = bonusOf(ADULT);
const IJUN_BONUS = bonusOf(IJUN_ADULT);
/** A stat at level 2, which the hunt takes them to (each level adds config levelGrowth of the base, at least levelGrowthMin). */
const atLevel2 = (char: string, stat: Stat): number =>
  characters[char].base[stat] + Math.max(config.levelGrowthMin.value, Math.round(characters[char].base[stat] * config.levelGrowth.value));
const BASE_STAT = atLevel2(TAEHO, BONUS.stat);
/** ijun_adult_1's attack and affection conditions, and the attack 강화 the loop buys for it. */
const IJUN_ATK = scenes[IJUN_ADULT].requires.find(r => r.kind === 'stat' && r.char === IJUN)!;
const IJUN_AFFECTION_NEEDED = scenes[IJUN_ADULT].requires.find(r => r.kind === 'affection' && r.char === IJUN)!.gte!;
const ATK_UP = upgrades.find(u => u.stat === IJUN_ATK.stat)!;
/** What the first option of every choice (the story drivers' pick) gives 이준: in 발령, then in 「첫 과열」. */
const firstPicks = (id: string): number => mdScript(id).flatMap(l => l.choice?.[0].affection ?? []).filter(a => a.char === IJUN).reduce((n, a) => n + a.delta, 0);
const IJUN_FROM_STORIES = firstPicks(INTRO) + firstPicks(FIRSTHEAT);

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

/** Waits until the story screen plays `sceneId` and is ready (a chained scene restarts the same screen). */
async function storyOf(page: Page, sceneId: string): Promise<NonNullable<Screens['story']>> {
  await expect.poll(async () => (await state(page)).story?.sceneId, { timeout: 10_000 }).toBe(sceneId);
  return (await arrive(page, 'Story')).story!;
}

/** From the lobby, opens the party screen with 편성, shows member `slot`, returns his `stat` as shown; then back to the lobby. */
async function shownStat(page: Page, slot: number, stat: Stat): Promise<{ value: number; text: string }> {
  const s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.party.rect);
  let p = (await arrive(page, 'Party')).party!;
  expect(p.mode).toBe('edit');
  if (p.selected !== p.slots[slot]) {
    await tap(page, p.targets.slots[slot]);
    await expect.poll(async () => (await state(page)).party!.selected).toBe(p.slots[slot]);
    p = (await state(page)).party!;
  }
  const { value, text } = p.stats[stat];
  await tap(page, p.targets.back);
  await arrive(page, 'Lobby');
  return { value, text };
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@loop a fresh save plays one turn of the loop: name, stories, hunt, bond scene, 강화, care, unlocked scene, stat bonuses, and it all persists after a reload', async ({ page }) => {
  test.setTimeout(360_000);
  // The loop needs both levers for 이준's scene: one 강화 for its attack, 케어 for its affection.
  expect(atLevel2(IJUN, IJUN_ATK.stat!)).toBeLessThan(IJUN_ATK.gte!);
  expect(atLevel2(IJUN, IJUN_ATK.stat!) + ATK_UP.perLevel).toBeGreaterThanOrEqual(IJUN_ATK.gte!);
  expect(IJUN_AFFECTION_NEEDED).toBeGreaterThan(IJUN_FROM_STORIES);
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
  st = await storyOf(page, INTRO);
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
  expect(s.progress!.affection[IJUN]).toBe(firstPicks(INTRO));

  // 3. 출격 → the hunt's intro story first (「첫 출동」), whose end opens the hunt on its pick; the
  //    hunt is won with the party the save starts with.
  expect(s.party!.cta.label).toBe('출격');
  await tap(page, s.party!.cta.rect);
  st = await storyOf(page, AMP);
  expect(st).toMatchObject({ kind: 'story', run: HUNT_ID, replay: false });
  await skipToEnd(page, AMP);
  s = await anyReady(page);
  expect(s.scene).toBe('Augment'); // the hunt opens on a pick
  expect(s.progress!.seenScenes).toEqual([PROLOGUE, INTRO, AMP]);
  const seen = await playToResult(page, HUNT);
  expect(seen.filter(x => x === 'Battle')).toHaveLength(HUNT.battles.length);
  s = await state(page);
  expect(s.result).toMatchObject({
    outcome: 'won', title: '토벌 완료', exp: Object.fromEntries(PARTY.map(id => [id, HUNT.rewards.exp])), currency: paid(HUNT, s.result!),
    unlocked: [], // taeho_adult_1 waits on 「첫 과열」, which the result goes on to
    story: FIRSTHEAT,
  });
  expect(s.result!.cta.label).toBe('이야기 계속');
  // The hunt's exp is enough for a level, and the level teaches each of them something.
  for (const id of PARTY) {
    expect(s.result!.levels[id], id).toEqual([1, 2]);
    expect(s.result!.learned[id].length, id).toBeGreaterThan(0);
  }
  const purse = paid(HUNT, s.result!);
  // The win brings each member closer (통합 15: config winAffection, more with every medal); 이준 still
  // needs the care room for his scene.
  const fromWin = s.result!.affection[IJUN];
  expect(fromWin).toBeGreaterThan(0);
  const ijunAfterHunt = IJUN_FROM_STORIES + fromWin;
  expect(IJUN_AFFECTION_NEEDED).toBeGreaterThan(ijunAfterHunt);
  await shot(page, '3-result');

  // 4. 이야기 계속: 「첫 과열」 (its choice gives 이준 affection), then at its end taeho_adult_1 at
  //    once (the dummy line only), then the lobby with both seen and his bonus applied.
  await tap(page, s.result!.cta.rect);
  st = await storyOf(page, FIRSTHEAT);
  expect(st).toMatchObject({ kind: 'story', from: 'Lobby', run: null, replay: false });
  await skipThroughChoices(page, FIRSTHEAT);
  st = await storyOf(page, ADULT);
  expect(st).toMatchObject({ kind: 'adult', from: 'Lobby', replay: false, standIn: null });
  st = await complete(page);
  expect(st.text).toBe(scripts[ADULT][0].text);
  await playStoryToEnd(page, ADULT);
  s = await arrive(page, 'Lobby');
  expect(s.progress).toMatchObject({ questsDone: [QUEST], currency: purse, sceneBonuses: { [BONUS.char]: BONUS.mods } });
  expect(s.progress!.seenScenes).toEqual([PROLOGUE, INTRO, AMP, FIRSTHEAT, ADULT]);
  expect(s.progress!.affection[IJUN]).toBe(ijunAfterHunt);
  expect(s.lobby!.nodes.find(n => n.ref === FIRSTHEAT)!.state).toBe('done');
  expect(s.lobby!.nodes.find(n => n.ref === ADULT)!.state).toBe('done');
  expect(s.lobby!.buttons.gallery.isNew).toBe(false);

  // 5. 편성: one attack 강화 for 이준 (the hunt's pay covers it), saved at once.
  await tap(page, s.lobby!.buttons.party.rect);
  let p = (await arrive(page, 'Party')).party!;
  expect(p).toMatchObject({ mode: 'edit', selected: TAEHO });
  expect(p.stats[BONUS.stat].value).toBe(BASE_STAT + BONUS.gain); // the bonus is on already
  await tap(page, p.targets.slots[PARTY.indexOf(IJUN)]);
  await expect.poll(async () => (await state(page)).party!.selected).toBe(IJUN);
  p = (await state(page)).party!;
  expect(p.stats[IJUN_ATK.stat!]).toMatchObject({ value: atLevel2(IJUN, IJUN_ATK.stat!), level: 0, cost: ATK_UP.costBase });
  await tap(page, p.stats[IJUN_ATK.stat!].buy!.rect);
  await expect.poll(async () => (await state(page)).party!.confirm?.enabled).toBe(true);
  // The popup says the 강화 meets the scene's attack condition; the affection still keeps it shut.
  expect((await state(page)).party!.upgradeBond).toMatchObject({ kind: 'meets', sceneId: IJUN_ADULT });
  await settle(page);
  await tap(page, (await state(page)).party!.confirm!.rect);
  await expect.poll(async () => (await state(page)).party!.stats[IJUN_ATK.stat!].value).toBe(atLevel2(IJUN, IJUN_ATK.stat!) + ATK_UP.perLevel);
  await expect.poll(async () => (await state(page)).party!.modal).toBeNull();
  expect((await state(page)).party!.bondCall).toBeNull(); // it opened nothing: no "새 결속 장면"
  const wallet = purse - ATK_UP.costBase;
  expect((await state(page)).progress!.currency).toBe(wallet);
  await tap(page, (await state(page)).party!.targets.back);

  // 6. 케어 is open now (R25): in the care room each 상담 adds its affection and spends a care
  //    chance (the hunt refilled them), until ijun_adult_1's affection is met.
  s = await arrive(page, 'Lobby');
  expect(s.lobby!.buttons.care).toMatchObject({ enabled: true, caption: `케어 기회 ${config.careMax.value} / ${config.careMax.value}` });
  await tap(page, s.lobby!.buttons.care.rect);
  s = await arrive(page, 'Care');
  await tap(page, s.care!.members.find(m => m.id === IJUN)!.rect);
  await expect.poll(async () => (await state(page)).care!.selected).toBe(IJUN);
  let affection = (await state(page)).care!.members.find(m => m.id === IJUN)!.affection;
  expect(affection).toBe(ijunAfterHunt);
  while (affection < IJUN_AFFECTION_NEEDED) {
    s = await careAction(page, 'talk');
    affection += TALK.affection;
    expect(s.care!.members.find(m => m.id === IJUN)!.affection).toBe(affection);
  }
  expect(s.progress!.affection[IJUN]).toBe(affection);
  await shot(page, '4-care');
  await tap(page, s.care!.back.rect);
  s = await arrive(page, 'Lobby');
  expect(s.lobby!.buttons.gallery.isNew).toBe(true);

  // 7. 회상: ijun_adult_1 is NEW with nothing missing; played, it is seen and its bonus is applied.
  await tap(page, s.lobby!.buttons.gallery.rect);
  s = await arrive(page, 'Gallery');
  expect(s.gallery!.entries.find(e => e.id === IJUN_ADULT)).toMatchObject({ state: 'new', missing: [] });
  expect(s.gallery!.entries.find(e => e.id === ADULT)!.state).toBe('seen');
  await shot(page, '5-gallery');
  await tap(page, s.gallery!.targets.cards[IJUN_ADULT]);
  st = (await arrive(page, 'Story')).story!;
  expect(st).toMatchObject({ sceneId: IJUN_ADULT, kind: 'adult', from: 'Gallery', replay: false });
  st = await complete(page);
  expect(st.text).toBe(scripts[IJUN_ADULT][0].text); // the dummy line, nothing else
  await shot(page, '6-scene');
  await playStoryToEnd(page, IJUN_ADULT);
  s = await arrive(page, 'Gallery');
  expect(s.gallery!.entries.find(e => e.id === IJUN_ADULT)!.state).toBe('seen');
  const seenAll = [PROLOGUE, INTRO, AMP, FIRSTHEAT, ADULT, IJUN_ADULT];
  const bonuses = { [BONUS.char]: BONUS.mods, [IJUN_BONUS.char]: IJUN_BONUS.mods };
  expect(s.progress!.seenScenes).toEqual(seenAll);
  expect(s.progress!.sceneBonuses).toEqual(bonuses);

  // 8. Both bonuses as the party screen shows them.
  await tap(page, s.gallery!.targets.back);
  const raised = BASE_STAT + BONUS.gain, ijunRaised = atLevel2(IJUN, IJUN_BONUS.stat) + IJUN_BONUS.gain;
  s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.party.rect);
  p = (await arrive(page, 'Party')).party!;
  expect(p.selected).toBe(TAEHO);
  expect(p.stats[BONUS.stat]).toMatchObject({ value: raised, text: String(raised) });
  await tap(page, p.targets.slots[PARTY.indexOf(IJUN)]);
  await expect.poll(async () => (await state(page)).party!.selected).toBe(IJUN);
  expect((await state(page)).party!.stats[IJUN_BONUS.stat]).toMatchObject({ value: ijunRaised, text: String(ijunRaised) });
  await shot(page, '7-stat');
  await tap(page, (await state(page)).party!.targets.back);
  await arrive(page, 'Lobby');

  // 9. Reload: the save carries the whole loop. (Reloaded until the save shows: a reload in the
  //    very next moment can still read the old save, see flow.spec.ts.) The title goes straight
  //    to the lobby (the name is kept), the scenes stay seen and the bonuses stay applied.
  const earned = { playerName: NAME, questsDone: [QUEST], seenScenes: seenAll, currency: wallet, affection, sceneBonuses: bonuses };
  await expect.poll(async () => {
    await page.reload();
    const q = (await arrive(page, 'Title')).progress!;
    return { ...q, affection: q.affection[IJUN] };
  }, { timeout: 20_000 }).toMatchObject(earned);
  s = await state(page);
  expect(s.title!.modal).toBeNull();
  await tap(page, s.title!.targets.start);
  await passGreeting(page); // the opening was seen: a roster member's greeting, then the lobby
  s = await arrive(page, 'Lobby');
  expect(s.progress!.affection[IJUN]).toBe(affection);
  expect(s.lobby!.buttons.care.enabled).toBe(true);
  expect(await shownStat(page, PARTY.indexOf(TAEHO), BONUS.stat)).toEqual({ value: raised, text: String(raised) });
  expect(await shownStat(page, PARTY.indexOf(IJUN), IJUN_BONUS.stat)).toEqual({ value: ijunRaised, text: String(ijunRaised) });
  s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.gallery.rect);
  s = await arrive(page, 'Gallery');
  for (const id of [ADULT, IJUN_ADULT]) expect(s.gallery!.entries.find(e => e.id === id)!.state, id).toBe('seen');
  await shot(page, '8-reload-gallery');
  expect(errors).toEqual([]);
});
