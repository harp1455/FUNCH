// Playwright: the hunt loop's screens (Task 14). @party — the 편성 screen (docs/ui/ui-direction.md
// §3.6, R13, R26): picking 1..partyMax allies and saving them as progress.party, the detail
// panel's upgrades (cost in currency, the stat rises and it persists), the empty party that
// cannot be completed, and 출격 from the lobby on to the run (a save that has seen the hunt's intro
// story 「첫 출동」: bridges.spec.ts plays it).
// @run — the run itself (§3.7-3.10, Task 14b), with ?seed=1 so every run plays the same: the run
// hub between battles, the battle (enemy intent badges, AUTO, 1x/2x, number popups), the augment
// pick over the paused battle (3 cards, fewer when the run offers fewer, skipped at 0) and the
// result (exp per member, currency, the scene a level-up unlocks, the story a first win goes on to)
// and the lobby with the rewards saved; a lost run
// and 토벌 포기 end in 토벌 실패 with the reduced exp; the turn band and the order chip when the
// turn changes side; a won battle that leaves nobody standing never soft-locks the run (R31).
// Losing, short offers and the wipe use a test-only pack (seedPack): nothing of it is in data/.
// Real time, polling window.game.state (helpers in game.ts, the hunt drivers in play.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  EVIDENCE, SAFE, arrive as arriveAt, expectInsideSafe, freePartyPack, hold, open, seed, seedPack, seedSave, shippedArt, state as stateOf, tap, tapsAtOnce,
} from './game';
import {
  advanceTo, anyReady, autoFast, autoToEnd, battle, depart, expectAugmentOverBattle, leave, next, paid, picksOf, playToResult, quitStory, takeFirst,
} from './play';
import type { BattleView, Screen, Screens, Stat } from './screens';
import type { Rect } from './game';

const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<
  'partyMax' | 'loseExpRatio' | 'dangerHoldMs' | 'battleFastScale' | 'careMax' | 'overheatAt' | 'levelExpBase' | 'levelExpStep'
  | 'levelGrowth' | 'levelGrowthMin' | 'heatWarm', { value: number }>;
const runs = JSON.parse(readFileSync(resolve('data/base/runs.json'), 'utf8')) as Record<string, {
  battles: string[][]; augmentChoices: number; openingPick?: boolean; rewards: { exp: number; currency: number }; completesQuest?: string;
  intro?: { scene: string }; next?: { scene: string };
}>;
const scenes = JSON.parse(readFileSync(resolve('data/base/scenes.json'), 'utf8')) as Record<string, {
  requires: { kind: string; char?: string; stat?: string; gte?: number }[];
  onComplete: { statBonus?: { char: string; mods: Record<string, number> } };
}>;
const characters = JSON.parse(readFileSync(resolve('data/base/characters.json'), 'utf8')) as Record<string, { name: string; base: Record<string, number>; skills: string[]; ultimate: string; joins?: unknown[] }>;
const skills = JSON.parse(readFileSync(resolve('data/base/skills.json'), 'utf8')) as Record<string, { target: string; power: number }>;
const scripts = JSON.parse(readFileSync(resolve('data/base/scripts.json'), 'utf8')) as Record<string, { text: string }[]>;
const upgrades = JSON.parse(readFileSync(resolve('data/base/upgrades.json'), 'utf8')) as { stat: string; perLevel: number; costBase: number }[];
const augmentDefs = JSON.parse(readFileSync(resolve('data/base/augments.json'), 'utf8')) as Record<string, { name: string; tags: string[]; mods: Record<string, number>; perks?: Record<string, number> }>;
/** The roster a new game starts with: characters with no `joins` condition. */
const roster = Object.keys(characters).filter(id => !characters[id].joins?.length);
const MAX = config.partyMax.value;

type State = Screens;

const state = (page: Page): Promise<State> => stateOf<State>(page);
const arrive = (page: Page, scene: Screen): Promise<State> => arriveAt<State>(page, scene);
const party = async (page: Page): Promise<NonNullable<State['party']>> => (await state(page)).party!;

/** Taps a character's chip in the owned row and waits for the draft party to change. */
async function tapChip(page: Page, id: string): Promise<void> {
  const before = (await party(page)).slots;
  await tap(page, (await party(page)).targets.chips[id]);
  await expect.poll(async () => (await party(page)).slots).not.toEqual(before);
}

/**
 * Reloads (the address still says ?scene=Party) until the party screen shows `want` read from the
 * saved progress: a reload in the very next moment can still read the old save.
 */
async function expectSavedAfterReload(page: Page, read: (s: State) => unknown, want: unknown): Promise<void> {
  await expect.poll(async () => {
    await page.reload();
    return read(await arrive(page, 'Party'));
  }, { timeout: 20_000 }).toEqual(want);
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@party the screen shows partyMax slots with the saved party and the first member in the detail panel', async ({ page }) => {
  await seedPack(page, freePartyPack()); // chapter 1 fixes no one here: the party is picked freely
  await seed(page, seedSave({ currency: 1200 }));
  const errors = await open(page, 'scene=Party');
  const s = await arrive(page, 'Party');
  const p = s.party!;
  expect(p.mode).toBe('edit');
  expect(p.max).toBe(MAX);
  expect(p.slots).toEqual([roster[0], ...Array(MAX - 1).fill(null)]);
  expect(p.targets.slots).toHaveLength(MAX);
  expect(Object.keys(p.targets.chips)).toEqual(roster);
  expect(p.selected).toBe(roster[0]);
  expect(p.stats.hp.value).toBe(characters[roster[0]].base.hp);
  expect(p.stats.crit.text).toBe(`${Math.round(characters[roster[0]].base.crit * 100)}%`);
  expect(p.count).toBe(`1 / ${MAX}`);
  expect(p.currency).toBe(1200);
  expect(p.cta).toMatchObject({ label: '편성 완료', enabled: true });
  expect(p.targets.menu.enabled).toBe(true); // the menu popup (settings, help)
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t14-party.png` });
  expect(errors).toEqual([]);
});

test('@party picking one ally and completing saves a party of one', async ({ page }) => {
  await seedPack(page, freePartyPack()); // chapter 1 fixes no one here: the party is picked freely
  await seed(page, seedSave({ party: [roster[0]] }));
  const errors = await open(page, 'scene=Party');
  await arrive(page, 'Party');
  await tapChip(page, roster[0]); // out
  await tapChip(page, roster[1]); // in, into the first empty slot
  let p = await party(page);
  expect(p.slots).toEqual([roster[1], ...Array(MAX - 1).fill(null)]);
  expect(p.selected).toBe(roster[1]);
  expect(p.count).toBe(`1 / ${MAX}`);
  expect((await state(page)).progress?.party).toEqual([roster[0]]); // nothing saved before 편성 완료

  await tap(page, p.cta.rect);
  const s = await arrive(page, 'Lobby');
  expect(s.progress?.party).toEqual([roster[1]]);
  await expectSavedAfterReload(page, x => x.progress?.party, [roster[1]]);
  expect(errors).toEqual([]);
});

test('@party picking five allies and completing saves all of them in slot order', async ({ page }) => {
  const everyone = Object.keys(characters); // five have joined in this save
  await seedPack(page, freePartyPack()); // chapter 1 fixes no one here: the party is picked freely
  await seed(page, seedSave({ party: [everyone[0]], roster: everyone }));
  const errors = await open(page, 'scene=Party');
  await arrive(page, 'Party');
  const five = everyone.slice(0, MAX);
  for (const id of five.slice(1)) await tapChip(page, id);
  let p = await party(page);
  expect(p.slots).toEqual(five);
  expect(p.count).toBe(`${MAX} / ${MAX}`);

  // A slot tap shows that member in the detail panel.
  await tap(page, p.targets.slots[1]);
  await expect.poll(async () => (await party(page)).selected).toBe(five[1]);
  p = await party(page);
  expect(p.stats.hp.value).toBe(characters[five[1]].base.hp);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/t14-party-full.png` });

  await tap(page, p.cta.rect);
  const s = await arrive(page, 'Lobby');
  expect(s.progress?.party).toEqual(five);
  await expectSavedAfterReload(page, x => x.progress?.party, five);
  expect(errors).toEqual([]);
});

test('@party buying an upgrade raises the shown stat, spends its cost and persists after a reload', async ({ page }) => {
  const hp = upgrades.find(u => u.stat === 'hp')!;
  const id = roster[0], base = characters[id].base.hp;
  await seed(page, seedSave({ currency: 1000 }));
  const errors = await open(page, 'scene=Party');
  await arrive(page, 'Party');
  let p = await party(page);
  expect(p.stats.hp).toMatchObject({ value: base, level: 0, cost: hp.costBase, gain: hp.perLevel });
  expect(p.stats.hp.buy?.enabled).toBe(true);
  // From 통합 할 일 15의 3 the base pack sells every stat, 반사율 too; the six 강화 targets do not overlap.
  const buys = (['hp', 'atk', 'def', 'spd', 'crit', 'reflect'] as const).map(k => p.stats[k].buy!.rect);
  for (let i = 1; i < buys.length; i++) expect(buys[i].y, `row ${i}`).toBeGreaterThanOrEqual(buys[i - 1].y + buys[i - 1].h - 0.5);

  await tap(page, p.stats.hp.buy!.rect);
  await expect.poll(async () => (await party(page)).confirm?.enabled).toBe(true);
  await page.waitForTimeout(400); // the popup's entrance has settled
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/t14-party-upgrade.png` });
  expect((await party(page)).currency).toBe(1000); // nothing spent before the confirm

  await tap(page, (await party(page)).confirm!.rect);
  await expect.poll(async () => (await party(page)).stats.hp.value).toBe(base + hp.perLevel);
  await expect.poll(async () => (await party(page)).modal).toBeNull(); // after the popup's exit
  p = await party(page);
  expect(p.stats.hp.level).toBe(1);
  expect(p.currency).toBe(1000 - hp.costBase);
  expect((await state(page)).progress?.currency).toBe(1000 - hp.costBase);

  await expectSavedAfterReload(page, x => {
    const q = x.party!;
    return { value: q.stats.hp.value, level: q.stats.hp.level, currency: q.currency };
  }, { value: base + hp.perLevel, level: 1, currency: 1000 - hp.costBase });
  expect(errors).toEqual([]);
});

test('@party an empty party cannot be completed and says why', async ({ page }) => {
  await seedPack(page, freePartyPack()); // chapter 1 fixes no one here: the party is picked freely
  await seed(page, seedSave({ party: [roster[0]] }));
  const errors = await open(page, 'scene=Party');
  await arrive(page, 'Party');
  await tapChip(page, roster[0]);
  const p = await party(page);
  expect(p.slots).toEqual(Array(MAX).fill(null));
  expect(p.count).toBe(`0 / ${MAX}`);
  expect(p.cta.enabled).toBe(false);
  expect(p.note).not.toBe('');
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/t14-party-empty.png` });
  await tap(page, p.cta.rect);
  await page.waitForTimeout(500);
  const s = await state(page);
  expect(s.scene).toBe('Party');
  expect(s.progress?.party).toEqual([roster[0]]);
  expect(errors).toEqual([]);
});

test('@party the lobby 출격 opens the screen for its run, and 출격 saves the party and starts the run', async ({ page }) => {
  await seedPack(page, freePartyPack()); // chapter 1 fixes no one here: the party is picked freely
  await seed(page, seedSave({ seenScenes: ['ch1_intro', 'ch1_amp'] })); // 「첫 출동」 seen: 출격 goes straight to the run
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.buttons.party.enabled).toBe(true);
  expect(s.lobby!.buttons.sortie.enabled).toBe(true);
  await tap(page, s.lobby!.buttons.sortie.rect);
  s = await arrive(page, 'Party');
  expect(s.party).toMatchObject({ mode: 'sortie', runId: 'ch1_hunt1' });
  expect(s.party!.cta).toMatchObject({ label: '출격', sub: '', enabled: true });
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t14-party-sortie.png` });
  await tapChip(page, roster[1]); // a second member, saved by 출격
  expect((await party(page)).foes).toEqual([...new Set(runs.ch1_hunt1.battles.flat())]); // whom he goes to meet
  await tap(page, (await party(page)).cta.rect);
  await takeFirst(page); // the hunt opens on an augment pick
  s = await arrive(page, 'Run');
  expect(s.run).toMatchObject({ runId: 'ch1_hunt1', index: 0, status: 'battle' });
  expect(s.run!.party.map(m => m.id)).toEqual([roster[0], roster[1]]);
  expect(s.progress?.party).toEqual([roster[0], roster[1]]);
  expect(errors).toEqual([]);
});

test('@party keeps everything inside the safe area on a 20:9 screen', async ({ page }) => {
  await seed(page, seedSave({ party: roster.slice(0, 3), currency: 12480 }));
  const errors = await open(page, 'scene=Party', 2400, 1080);
  const s = await arrive(page, 'Party');
  expect(s.view.w).toBe(2400);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t14-party-2400x1080.png` });
  expect(errors).toEqual([]);
});

// --- @run --------------------------------------------------------------------------------------

const RUN = 'ch1_hunt1';
const HUNT = runs[RUN];
/** The hunt's intro story 「첫 출동」 (seen in the saves that depart, so 출격 goes straight to the run) and 「첫 과열」, where its first win goes on. */
const AMP = HUNT.intro!.scene;
const FIRSTHEAT = HUNT.next!.scene;
const FAST = config.battleFastScale.value;
const loseExp = (exp: number): number => Math.floor(exp * config.loseExpRatio.value);
/** A level-grown stat (hp, atk, def) at level `n`: config levelGrowth of the base a level, at least levelGrowthMin (core/stats.ts). */
const grownAt = (char: string, stat: string, n: number): number =>
  characters[char].base[stat] + Math.max((n - 1) * config.levelGrowthMin.value, Math.round(characters[char].base[stat] * (n - 1) * config.levelGrowth.value));
/** The exp that is one hunt short of level `n` (config levelExpBase, levelExpStep). */
const expShortOf = (n: number): number =>
  Array.from({ length: n - 1 }, (_, i) => config.levelExpBase.value + i * config.levelExpStep.value).reduce((x, y) => x + y, 0) - HUNT.rewards.exp;

/**
 * A test-only pack (seedPack): a wall no party beats, a dummy any party beats in one hit, and runs
 * made of them — one to lose, one that offers two augments, one that offers none. And the R31
 * wipe: a one-hp ally that reflects every hit, against a one-hp enemy that strikes first and kills
 * it — under the old rules the reflect killed the enemy too and the battle was "won" with nobody
 * left for the next one. And a slow, harmless post that outlasts a few rounds, so a gauge fills
 * (the ultimate checks). Dummy text only.
 */
const testPack = {
  id: 'test_run', version: '0.1.5',
  skills: {}, augments: {}, scenes: {}, scripts: {}, chapters: {}, upgrades: [],
  characters: {
    test_mirror: {
      id: 'test_mirror', name: '[시험 거울]', base: { hp: 1, atk: 1, def: 0, spd: 1, crit: 0, reflect: 1 },
      skills: ['taeho_strike'], outfits: [], portrait: 'test_portrait',
    },
  },
  enemies: {
    test_wall: { id: 'test_wall', name: '[시험 벽]', base: { hp: 9999, atk: 999, def: 999, spd: 99, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
    test_dummy: { id: 'test_dummy', name: '[시험 인형]', base: { hp: 1, atk: 1, def: 0, spd: 1, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
    test_glass: { id: 'test_glass', name: '[시험 유리]', base: { hp: 1, atk: 99, def: 0, spd: 99, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
    // taeho's gauge fills in two strikes and the bites between them (config ultGainAct 12, ultGainHit 38: 2 x 50).
    // The post stands through two strikes and the ultimate after them (2 x 14 + 36 = 64), then falls to
    // strikes before the gauge is full again (64 + 2 x 14 = 92), so the won battle leaves a gauge to carry.
    test_post: { id: 'test_post', name: '[시험 기둥]', base: { hp: 90, atk: 1, def: 0, spd: 1, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
    // Outlives those two strikes even if both crit (2 x 21), and falls to the ultimate after them (2 x 14 + 36).
    test_stake: { id: 'test_stake', name: '[시험 말뚝]', base: { hp: 60, atk: 1, def: 0, spd: 1, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
  },
  runs: {
    test_lose: { id: 'test_lose', battles: [['test_wall']], augmentChoices: 3, rewards: { exp: 60, currency: 100 } },
    test_two: { id: 'test_two', battles: [['test_dummy'], ['test_dummy']], augmentChoices: 2, rewards: { exp: 10, currency: 10 } },
    test_none: { id: 'test_none', battles: [['test_dummy'], ['test_dummy']], augmentChoices: 0, rewards: { exp: 10, currency: 10 } },
    test_wipe: { id: 'test_wipe', battles: [['test_glass'], ['test_dummy']], augmentChoices: 3, rewards: { exp: 10, currency: 10 } },
    test_ult: { id: 'test_ult', battles: [['test_post'], ['test_post']], augmentChoices: 0, rewards: { exp: 10, currency: 10 } },
    test_ult_last: { id: 'test_ult_last', battles: [['test_stake']], augmentChoices: 0, rewards: { exp: 10, currency: 10 } },
    // Two posts: their bites fill most of taeho's gauge, and his own strike fills it before their turn (12 + 2 x 38 + 12).
    test_ult_pair: { id: 'test_ult_pair', battles: [['test_post', 'test_post']], augmentChoices: 0, rewards: { exp: 10, currency: 10 } },
    // One quick win for the result's 결속 checks: its 90 exp take level 1 to 2, and level 2's start to 3 (config levelExpBase, levelExpStep).
    test_quick: { id: 'test_quick', battles: [['test_dummy']], augmentChoices: 0, rewards: { exp: 90, currency: 10 } },
    // test_quick with a story after it (RunDef next): 「재개발 구역」's opening, unseen past the first hunt.
    test_quick_next: { id: 'test_quick_next', battles: [['test_dummy']], augmentChoices: 0, rewards: { exp: 90, currency: 10 }, next: { scene: 'ch1_mujin' } },
  },
};

/** Starts recording, in the page, every screen the game shows (checked every 10 ms). */
async function watchScenes(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { seenScenes: string[] }).seenScenes = seen;
    setInterval(() => {
      const s = window.game?.scene;
      if (s && seen[seen.length - 1] !== s) seen.push(s);
    }, 10);
  });
}

/** The screens recorded since watchScenes(), in order. */
const scenesSeen = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { seenScenes: string[] }).seenScenes);

/** Starts recording, in the page, every battle summary the game publishes (checked every 10 ms; each one once). */
async function watchBattle(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen: unknown[] = [];
    (window as unknown as { battleSeen: unknown[] }).battleSeen = seen;
    setInterval(() => {
      const b = (window.game?.state as { battle?: unknown } | undefined)?.battle;
      if (b && seen[seen.length - 1] !== b) seen.push(b);
    }, 10);
  });
}

/** The battle summaries recorded since watchBattle(), in order. */
const battleSeen = (page: Page): Promise<BattleView[]> => page.evaluate(() => (window as unknown as { battleSeen: BattleView[] }).battleSeen);

/**
 * Taps AUTO from inside the page the moment the battle opens (ready, its 전투 개시 band up):
 * synthetic mouse events on the canvas, as tapsAtOnce sends them, so the tap waits on no round
 * trip and lands while the band plays (a tap from the test itself can come after it has gone).
 */
async function tapAutoAsBattleOpens(page: Page): Promise<void> {
  await page.evaluate(() => {
    const timer = setInterval(() => {
      const s = window.game?.state as { view: Rect; battle?: BattleView } | undefined;
      const b = s?.battle;
      if (!s || !b?.ready || b.band !== '전투 개시') return;
      clearInterval(timer);
      const canvas = document.querySelector('#game')!, box = canvas.getBoundingClientRect();
      const k = box.width / s.view.w, r = b.targets.auto.rect;
      const x = box.x + (r.x + r.w / 2 - s.view.x) * k, y = box.y + (r.y + r.h / 2 - s.view.y) * k;
      for (const type of ['mousemove', 'mousedown', 'mouseup']) {
        canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'mousedown' ? 1 : 0, bubbles: true }));
      }
    }, 5);
  });
}

/**
 * Polls the battle every 16 ms until one published summary meets `pick`, and returns that one: the
 * checks on it all read the same published frame.
 */
async function battleWhen(page: Page, pick: (b: BattleView) => boolean, timeout = 10_000): Promise<BattleView> {
  const got: { b: BattleView | null } = { b: null };
  await expect.poll(async () => {
    const b = await battle(page);
    if (pick(b)) got.b = b;
    return got.b !== null;
  }, { intervals: [16], timeout }).toBe(true);
  return got.b!;
}

test('@run a one-ally run: depart, AUTO battles, an augment after each win, the result, and the lobby with the rewards', async ({ page }) => {
  test.setTimeout(240_000);
  const id = roster[0];
  // The hunt is made for two, so the one who goes alone is a trained one: level 8, the hunt short of 9.
  // Chapter 1 fixes 태호 and 이준 (통합 8); a pack whose chapter fixes no one lets him go alone.
  await seedPack(page, freePartyPack());
  await seed(page, seedSave({ seenScenes: ['ch1_intro', AMP], party: [id], exp: { [id]: expShortOf(9) }, currency: 0 }));
  const errors = await open(page, 'scene=Lobby&seed=1');
  let s: State = await depart(page);
  // The hunt opens on an augment pick, and the hub follows it.
  const first = s.augment!.candidates[0];
  await takeFirst(page);
  s = await arrive(page, 'Run');
  expect(s.run).toMatchObject({ runId: RUN, index: 0, battles: HUNT.battles.length, status: 'battle', augments: [first] });
  expect(s.run!.party.map(m => m.id)).toEqual([id]);
  expect(s.run!.party[0].hp).toBe(s.run!.party[0].max);
  expect(s.run!.cta).toMatchObject({ label: '전투 시작', enabled: true });
  expect(s.run!.goals.map(g => g.state)).toEqual(['open', 'open', 'open']);
  expect(s.run!.abandon.enabled).toBe(true);
  expect(s.run!.targets.nodes).toHaveLength(HUNT.battles.length);

  const seen = await playToResult(page, { ...HUNT, openingPick: false }, 't14-run');
  expect(seen.filter(x => x === 'Battle')).toHaveLength(HUNT.battles.length);
  expect(seen.filter(x => x === 'Augment')).toHaveLength(picksOf(HUNT) - 1);

  s = await state(page);
  expect(s.result).toMatchObject({
    outcome: 'won', title: '토벌 완료', exp: { [id]: HUNT.rewards.exp }, currency: paid(HUNT, s.result!),
  });
  expect(s.result!.levels[id]).toEqual([8, 9]);
  const purse = s.result!.currency;
  // The first win unlocks no scene by itself (taeho_adult_1 also waits on 「첫 과열」): the primary goes on to that story.
  expect(s.result!).toMatchObject({ unlocked: [], story: FIRSTHEAT, cta: { label: '이야기 계속', enabled: true } });
  expect(s.result!.retry.enabled).toBe(true);
  expect(s.progress?.currency).toBe(purse); // saved on arrival
  await page.screenshot({ path: `${EVIDENCE}/t14-run-result-win.png` });

  // 이야기 계속, then 이야기 나가기: the lobby, with the rewards and nothing of the story saved.
  await tap(page, s.result!.cta.rect);
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: FIRSTHEAT, from: 'Lobby', replay: false });
  await quitStory(page);
  s = await arrive(page, 'Lobby');
  expect(s.progress?.currency).toBe(purse);
  expect(s.progress?.questsDone).toEqual([HUNT.completesQuest]);
  expect(s.progress?.seenScenes).toEqual(['ch1_intro', AMP]);
  expect(errors).toEqual([]);
});

test('@run a won hunt that takes a member to a bond scene\'s attack announces the scene on the result, and goes back to the lobby', async ({ page }) => {
  test.setTimeout(240_000);
  // ijun_adult_1 waits on 「첫 과열」 (seen), affection (met) and an attack that level 3 gives him:
  // a replay of the first hunt (its quest done, its stories seen) at level 2, the hunt short of 3.
  const scene = 'ijun_adult_1', ijun = 'ijun', team = [roster[0], ijun];
  const atk = scenes[scene].requires.find(r => r.kind === 'stat' && r.char === ijun)!;
  const affection = scenes[scene].requires.find(r => r.kind === 'affection' && r.char === ijun)!.gte!;
  expect(grownAt(ijun, atk.stat!, 2)).toBeLessThan(atk.gte!); // level 2 is short of it…
  expect(grownAt(ijun, atk.stat!, 3)).toBeGreaterThanOrEqual(atk.gte!); // …and level 3 meets it
  await seed(page, seedSave({
    // 태호's place event at the gym (통합 8) seen already, so the result offers no 이벤트 보기
    seenScenes: ['ch1_intro', AMP, FIRSTHEAT, 'ch1_ep_gym_place'], questsDone: [HUNT.completesQuest!], party: team,
    affection: { [ijun]: affection }, exp: Object.fromEntries(team.map(c => [c, expShortOf(3)])), currency: 0,
  }));
  const errors = await open(page, `scene=Run&run=${RUN}&seed=1`);
  await playToResult(page, HUNT);
  let s = await state(page);
  expect(s.result).toMatchObject({ outcome: 'won', unlocked: [scene], story: null, cta: { label: '로비로' } });
  expect(s.result!.levels[ijun]).toEqual([2, 3]);
  await page.waitForTimeout(500); // the unlock card's entrance
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/run-result-unlock.png` });
  // The card has 지금 보기; 다음 결속 does not repeat the scene the card names (taeho's is open already).
  s = await state(page);
  expect(s.result!.unlockPlay?.enabled).toBe(true);
  expect(s.result!.bond).toBeNull();

  await tap(page, s.result!.cta.rect);
  s = await arrive(page, 'Lobby');
  expect(s.lobby!.buttons.gallery.isNew).toBe(true);
  expect(s.progress?.questsDone).toEqual([HUNT.completesQuest]);
  expect(errors).toEqual([]);
});

// --- 통합 할 일 5: the result's 지금 보기 and 다음 결속, the 강화 window's 결속 line and call -----------

const IJUN = 'ijun';
const IJUN_ADULT = 'ijun_adult_1';
/** ijun_adult_1's attack and affection conditions (「첫 과열」 seen is its third). */
const IJUN_ATK = scenes[IJUN_ADULT].requires.find(r => r.kind === 'stat' && r.char === IJUN)!;
const IJUN_AFFECTION = scenes[IJUN_ADULT].requires.find(r => r.kind === 'affection' && r.char === IJUN)!.gte!;
const ATK_UP = upgrades.find(u => u.stat === IJUN_ATK.stat)!;
/** The exp of level 2 (config levelExpBase). */
const LEVEL2 = config.levelExpBase.value;
/** A save past the first hunt and 「첫 과열」, with `over` on top. */
const pastFirstHeat = (over: Parameters<typeof seedSave>[0]): string => seedSave({
  seenScenes: ['ch1_intro', AMP, FIRSTHEAT], questsDone: [HUNT.completesQuest!], ...over,
});

/** Plays test_quick (one dummy, AUTO) from its hub and waits for the result to take taps (its reveal and LearnCall included). */
async function quickResult(page: Page): Promise<State> {
  const s = await arrive(page, 'Run');
  await tap(page, s.run!.cta.rect);
  await arrive(page, 'Battle');
  await autoToEnd(page);
  await expect.poll(async () => (await state(page)).result?.ready, { timeout: 30_000 }).toBe(true);
  return state(page);
}

test('@run a won hunt that opens a bond scene offers 지금 보기 on the unlock card, which plays it from the lobby', async ({ page }) => {
  test.setTimeout(120_000);
  // 이준 at level 2 (attack one level short of the scene's), his affection met: the hunt's level opens it.
  expect(grownAt(IJUN, IJUN_ATK.stat!, 2)).toBeLessThan(IJUN_ATK.gte!);
  expect(grownAt(IJUN, IJUN_ATK.stat!, 3)).toBeGreaterThanOrEqual(IJUN_ATK.gte!);
  await seedPack(page, testPack);
  await seed(page, pastFirstHeat({ party: [IJUN], affection: { [IJUN]: IJUN_AFFECTION }, exp: { [IJUN]: LEVEL2 } }));
  const errors = await open(page, 'scene=Run&run=test_quick&seed=1');
  let s = await quickResult(page);
  expect(s.result).toMatchObject({ outcome: 'won', unlocked: [IJUN_ADULT], story: null, bond: null, cta: { label: '로비로', enabled: true } });
  expect(s.result!.unlockPlay?.enabled).toBe(true);
  expectInsideSafe(s);

  await tap(page, s.result!.unlockPlay!.rect);
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: IJUN_ADULT, kind: 'adult', from: 'Lobby', replay: false });
  await quitStory(page);
  await arrive(page, 'Lobby');
  expect(errors).toEqual([]);
});

test('@run a won hunt whose story goes on announces the scene it opened without 지금 보기: 이야기 계속 comes first', async ({ page }) => {
  test.setTimeout(120_000);
  await seedPack(page, testPack);
  await seed(page, pastFirstHeat({ party: [IJUN], affection: { [IJUN]: IJUN_AFFECTION }, exp: { [IJUN]: LEVEL2 } }));
  const errors = await open(page, 'scene=Run&run=test_quick_next&seed=1');
  const s = await quickResult(page);
  expect(s.result).toMatchObject({ outcome: 'won', unlocked: [IJUN_ADULT], story: 'ch1_mujin', unlockPlay: null, cta: { label: '이야기 계속', enabled: true } });
  expectInsideSafe(s);
  expect(errors).toEqual([]);
});

test('@run a won hunt that takes a member closer to his next bond scene shows 다음 결속 with his bar rising', async ({ page }) => {
  test.setTimeout(120_000);
  // The hunt takes both to level 2: 이준's attack rises toward ijun_adult_1's (his affection is short);
  // 태호's first scene is open already, so it does not move.
  const team = [roster[0], IJUN];
  await seedPack(page, testPack);
  await seed(page, pastFirstHeat({ party: team, exp: Object.fromEntries(team.map(c => [c, 0])) }));
  const errors = await open(page, 'scene=Run&run=test_quick&seed=1');
  const s = await quickResult(page);
  expect(s.result).toMatchObject({ outcome: 'won', unlocked: [], unlockPlay: null });
  expect(s.result!.levels[IJUN]).toEqual([1, 2]);
  const bond = s.result!.bond!;
  expect(bond).toMatchObject({ char: IJUN, sceneId: IJUN_ADULT, title: `${characters[IJUN].name} · 1단계`, met: 1, total: 3 });
  // 「첫 과열」 met, the attack 21 → 22 of 23, affection 0 → what the win added (통합 15, config
  // winAffection): (1 + atk/23 + affection/6) / 3.
  const won = s.result!.affection[IJUN];
  expect(won).toBeGreaterThan(0);
  const ratio = (n: number, affection: number): number => (1 + grownAt(IJUN, IJUN_ATK.stat!, n) / IJUN_ATK.gte! + affection / IJUN_AFFECTION) / 3;
  expect(bond.before).toBeCloseTo(ratio(1, 0));
  expect(bond.after).toBeCloseTo(ratio(2, won));
  await page.waitForTimeout(500);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/run-result-bond.png` });
  expect(errors).toEqual([]);
});

/**
 * Opens the party screen on a save past 「첫 과열」 with 이준 at level 2 (attack one 강화 short of
 * ijun_adult_1's), his 히트 at `heat`, and money, and shows 이준.
 */
async function partyOnIjun(page: Page, affection: number, heat = 0): Promise<{ p: NonNullable<State['party']>; errors: string[] }> {
  expect(grownAt(IJUN, IJUN_ATK.stat!, 2)).toBeLessThan(IJUN_ATK.gte!);
  expect(grownAt(IJUN, IJUN_ATK.stat!, 2) + ATK_UP.perLevel).toBeGreaterThanOrEqual(IJUN_ATK.gte!);
  await seed(page, pastFirstHeat({
    party: [roster[0], IJUN], affection: { [IJUN]: affection }, exp: { [IJUN]: LEVEL2 }, currency: 1000, fatigue: { [IJUN]: heat },
  }));
  const errors = await open(page, 'scene=Party');
  const p = (await arrive(page, 'Party')).party!;
  await tap(page, p.targets.slots[p.slots.indexOf(IJUN)]);
  await expect.poll(async () => (await party(page)).selected).toBe(IJUN);
  return { p: await party(page), errors };
}

/** Taps 강화 on 이준's attack and waits for the popup's 강화 to take taps. */
async function openAtkUpgrade(page: Page): Promise<NonNullable<State['party']>> {
  await tap(page, (await party(page)).stats[IJUN_ATK.stat as Stat].buy!.rect);
  await expect.poll(async () => (await party(page)).confirm?.enabled).toBe(true);
  await page.waitForTimeout(400); // the popup's entrance has settled
  return party(page);
}

test('@party a 강화 that opens a bond scene says so, then asks 지금 보기 with what it gives and releases, which plays it and comes back to the party screen', async ({ page }) => {
  test.setTimeout(120_000);
  // 이준 carries some 히트 (40, 안정): the scene releases him, so the call names that too.
  const opened = await partyOnIjun(page, IJUN_AFFECTION, 40), errors = opened.errors;
  let p = opened.p;
  const title = `${characters[IJUN].name} · 1단계`;
  // The detail panel's 다음 결속: 「첫 과열」 and affection met, the attack not, and its row marked.
  expect(p.bond).toMatchObject({ sceneId: IJUN_ADULT, title, ready: false, met: 2, total: 3, shown: title, count: '조건 2/3', asks: [IJUN_ATK.stat] });
  expectInsideSafe(await state(page));

  p = await openAtkUpgrade(page);
  expect(p.modal).toBe('upgrade');
  expect(p.upgradeBond).toEqual({ kind: 'opens', sceneId: IJUN_ADULT, title, line: '이 강화로 결속 장면이 열려요' });
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/party-upgrade-bond.png` });

  // Bought: the popup goes, then "새 결속 장면" asks.
  await tap(page, p.confirm!.rect);
  await expect.poll(async () => (await party(page)).bondCall?.play.enabled, { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(400);
  p = await party(page);
  expect(p).toMatchObject({ modal: 'bond', confirm: null, upgradeBond: null, bondCall: { sceneId: IJUN_ADULT, title } });
  // 처음 볼 때: the scene's bonus, then his release, in the reward panel's order, on one line, whole.
  const name = characters[IJUN].name, bonus = scenes[IJUN_ADULT].onComplete.statBonus!;
  expect(bonus).toEqual({ char: IJUN, mods: { hp: bonus.mods.hp } });
  const gains = p.bondCall!.gains!;
  expect(gains.text).toBe(`처음 볼 때 ${name} 최대 체력 +${bonus.mods.hp}, ${name} 히트 0`);
  const c = p.bondCall!.content;
  expect(gains.rect.x).toBeGreaterThanOrEqual(c.x - 0.5);
  expect(gains.rect.y).toBeGreaterThanOrEqual(c.y - 0.5);
  expect(gains.rect.x + gains.rect.w).toBeLessThanOrEqual(c.x + c.w + 0.5);
  expect(gains.rect.y + gains.rect.h).toBeLessThanOrEqual(Math.min(p.bondCall!.play.rect.y, p.bondCall!.later.rect.y) + 0.5);
  expect(p.stats[IJUN_ATK.stat as Stat].value).toBe(grownAt(IJUN, IJUN_ATK.stat!, 2) + ATK_UP.perLevel);
  expect(p.bond).toMatchObject({ sceneId: IJUN_ADULT, ready: true, count: '열림', asks: [] });
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/party-bond-call.png` });
  // The popup takes the taps: a slot under it does nothing.
  await tap(page, p.targets.slots[0]);
  await page.waitForTimeout(200);
  expect((await party(page)).selected).toBe(IJUN);

  // 지금 보기: the scene, from the party screen; at its end, back to the party screen as it was
  // (the same draft, the member shown), the scene seen.
  const slots = p.slots;
  await tap(page, p.bondCall!.play.rect);
  let s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: IJUN_ADULT, kind: 'adult', from: 'Party', replay: false });
  await advanceTo(page, scripts[IJUN_ADULT].length - 1);
  expect((await next(page)).done).toBe(true);
  s = await arrive(page, 'Party');
  expect(s.party).toMatchObject({ mode: 'edit', modal: null, bondCall: null, selected: IJUN, slots });
  expect(s.progress!.seenScenes).toContain(IJUN_ADULT);
  expect(s.progress!.fatigue[IJUN] ?? 0).toBe(0);
  expect(errors).toEqual([]);
});

test('@party a 강화 that meets one condition of a bond scene names it, and asks nothing once bought', async ({ page }) => {
  test.setTimeout(90_000);
  const opened = await partyOnIjun(page, 0);
  let p = opened.p;
  expect(p.bond).toMatchObject({ sceneId: IJUN_ADULT, met: 1, total: 3, count: '조건 1/3', asks: [IJUN_ATK.stat] });
  // The detail panel's 다음 결속 row over its foot, and the attack row marked with what the scene asks.
  await page.waitForTimeout(400);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/party-bond-row.png` });
  p = await openAtkUpgrade(page);
  expect(p.upgradeBond).toEqual({
    kind: 'meets', sceneId: IJUN_ADULT, title: `${characters[IJUN].name} · 1단계`,
    condition: `${characters[IJUN].name} 공격력 ${IJUN_ATK.gte} 이상`, line: '결속 장면 조건 하나를 채워요',
  });
  await tap(page, p.confirm!.rect);
  await expect.poll(async () => (await party(page)).modal).toBeNull();
  await page.waitForTimeout(1500); // nothing comes after it
  p = await party(page);
  expect(p).toMatchObject({ modal: null, bondCall: null, upgradeBond: null });
  expect(p.bond).toMatchObject({ sceneId: IJUN_ADULT, met: 2, total: 3, count: '조건 2/3', asks: [] });
  expect(opened.errors).toEqual([]);
});

test('@run a full party run wins all battles and pays exp to every member', async ({ page }) => {
  test.setTimeout(240_000);
  const team = roster.slice(0, MAX);
  await seed(page, seedSave({ seenScenes: ['ch1_intro', AMP], party: team, currency: 25 }));
  const errors = await open(page, 'scene=Lobby&seed=1');
  await depart(page);
  await playToResult(page, HUNT);
  let s = await state(page);
  const purse = paid(HUNT, s.result!);
  expect(s.result).toMatchObject({ outcome: 'won', currency: purse });
  expect(s.result!.exp).toEqual(Object.fromEntries(team.map(c => [c, HUNT.rewards.exp])));

  // 이야기 계속 (the first win's story), left at once: the lobby.
  await tap(page, s.result!.cta.rect);
  await arrive(page, 'Story');
  await quitStory(page);
  s = await arrive(page, 'Lobby');
  expect(s.progress?.currency).toBe(25 + purse);
  expect(errors).toEqual([]);
});

test('@run the battle shows every enemy next action, toggles 1x/2x and AUTO, and a picked skill hits the tapped enemy', async ({ page }) => {
  const team = roster.slice(0, 3);
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: team }));
  const errors = await open(page, 'scene=Battle&seed=1');
  const s = await arrive(page, 'Battle');
  let b = s.battle!;
  expect(b).toMatchObject({ runId: RUN, index: 0, battles: HUNT.battles.length, round: 1, auto: false, speed: 1, result: 'ongoing' });
  expect(b.units.filter(u => u.side === 'ally').map(u => u.defId)).toEqual(team);
  const enemies = b.units.filter(u => u.side === 'enemy');
  expect(enemies.map(u => u.defId)).toEqual(HUNT.battles[0]);
  // The intent badge: every enemy shows its next action — an attack, its target and the damage.
  expect(b.intents.map(i => i.uid)).toEqual(enemies.map(u => u.uid));
  for (const i of b.intents) {
    expect(i).toMatchObject({ kind: 'attack', visible: true });
    expect(i.damage).toBeGreaterThan(0);
    expect(i.text).toBe(String(i.damage));
    expect(i.targets).toHaveLength(1);
  }
  expectInsideSafe(s);

  // 1x / 2x.
  await tap(page, b.targets.fast.rect);
  await expect.poll(async () => (await battle(page)).speed).toBe(FAST);
  await tap(page, b.targets.slow.rect);
  await expect.poll(async () => (await battle(page)).speed).toBe(1);

  // An ally's turn waits for the player: a damage skill, then the enemy to hit.
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);
  b = await battle(page);
  const actor = b.units.find(u => u.uid === b.turn)!;
  expect(actor.side).toBe('ally');
  const strike = b.targets.skills.find(k => k.enabled && skills[k.id].target === 'enemy')!;
  expect(characters[actor.defId].skills).toContain(strike.id);
  // His basic attack is armed and aimed as the turn opens: the enemy's tap is enough.
  expect(b.armed).toBe(strike.id);
  expect(enemies.map(u => u.uid)).toContain(b.aimed);
  const foe = enemies[0];
  const hp0 = b.units.find(u => u.uid === foe.uid)!.hp;
  await tap(page, b.targets.enemies[foe.uid]);
  await expect.poll(async () => (await battle(page)).units.find(u => u.uid === foe.uid)!.hp).toBeLessThan(hp0);
  await expect.poll(async () => {
    const fx = (await battle(page)).fx;
    return fx.popups.normal + fx.popups.crit > 0 && fx.shakes > 0 && fx.bursts > 0;
  }).toBe(true);

  // AUTO plays on; a screenshot while number popups are up.
  await tap(page, (await battle(page)).targets.auto.rect);
  await expect.poll(async () => (await battle(page)).auto).toBe(true);
  await expect.poll(async () => (await battle(page)).fx.live, { intervals: [30], timeout: 15_000 }).toBeGreaterThan(0);
  await page.screenshot({ path: `${EVIDENCE}/t14-run-battle.png` });
  await tap(page, (await battle(page)).targets.auto.rect);
  await expect.poll(async () => (await battle(page)).auto).toBe(false);
  expect(errors).toEqual([]);
});

test('@run while paused, skill and enemy taps do nothing; after resuming the armed skill hits', async ({ page }) => {
  const id = roster[0];
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: [id] }));
  const errors = await open(page, 'scene=Battle&seed=1');
  await arrive(page, 'Battle');
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);
  let b = await battle(page);
  const strike = b.targets.skills.find(k => k.enabled && skills[k.id].target === 'enemy')!;
  const other = b.targets.skills.find(k => k.enabled && k.id !== strike.id)!;
  const foe = b.units.find(u => u.side === 'enemy')!;
  expect(b.armed).toBe(strike.id); // his basic attack, from the turn's start
  await tap(page, b.targets.pause.rect);
  await expect.poll(async () => (await battle(page)).paused).toBe(true);
  b = await battle(page);
  const held = { turn: b.turn, armed: b.armed, units: b.units };
  // Under the veil: the armed skill's target, the other skill, the armed skill again.
  await tapsAtOnce(page, [b.targets.enemies[foe.uid], other.rect, strike.rect]);
  await page.waitForTimeout(1_000);
  b = await battle(page);
  expect({ turn: b.turn, armed: b.armed, units: b.units }).toEqual(held);
  expect(b.paused).toBe(true);
  expect(b.targets.skills.every(k => !k.enabled)).toBe(true); // the board takes no taps under the veil
  await page.screenshot({ path: `${EVIDENCE}/final-battle-paused.png` });
  // Resumed, the armed skill still waits for its target and hits it.
  await tap(page, b.targets.pause.rect);
  await expect.poll(async () => (await battle(page)).paused).toBe(false);
  await tap(page, b.targets.enemies[foe.uid]);
  await expect.poll(async () => (await battle(page)).units.find(u => u.uid === foe.uid)!.hp).toBeLessThan(foe.hp);
  expect(errors).toEqual([]);
});

test('@run AUTO turned off in the turn gap leaves that ally turn to the player', async ({ page }) => {
  const id = roster[0];
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: [id] }));
  const errors = await open(page, 'scene=Battle&seed=1');
  await arrive(page, 'Battle');
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);
  let b = await battle(page);
  const waiting = { turn: b.turn, units: b.units };
  // AUTO on and off again with no frame between: the gap before the automatic action has begun.
  await tapsAtOnce(page, [b.targets.auto.rect, b.targets.auto.rect]);
  b = await battle(page);
  expect(b).toMatchObject({ auto: false, awaiting: false });
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);
  b = await battle(page);
  expect({ turn: b.turn, units: b.units }).toEqual(waiting); // nobody acted for the player
  expect(errors).toEqual([]);
});

test('@run a battle whose rules throw settles the run as lost and opens the result instead of freezing', async ({ page }) => {
  test.setTimeout(60_000);
  const id = roster[0];
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: [id], currency: 40 }));
  const errors = await open(page, 'scene=Battle&seed=1');
  const b = (await arrive(page, 'Battle')).battle!;
  // Fault injection, test only: the battle engine copies the state before every action, and from
  // now on that copy throws — the next action fails inside a Phaser timer.
  await page.evaluate(() => {
    const clone = globalThis.structuredClone;
    globalThis.structuredClone = ((v: unknown, o?: StructuredSerializeOptions) => {
      if (typeof v === 'object' && v !== null && 'turnQueue' in v) throw new Error('test fault');
      return clone(v, o);
    }) as typeof structuredClone;
  });
  await tap(page, b.targets.auto.rect);
  const s = await arrive(page, 'Result');
  expect(s.result).toMatchObject({ outcome: 'lost', title: '토벌 실패', currency: 0 });
  expect(s.progress?.currency).toBe(40);
  // Logged once as a battle error; nothing escaped uncaught.
  expect(errors).toHaveLength(1);
  expect(errors[0]).toMatch(/^battle: /);
});

test('@run a lost battle ends the run: 토벌 실패 with the reduced exp and no currency', async ({ page }) => {
  test.setTimeout(120_000);
  const id = roster[0];
  await seedPack(page, testPack);
  await seed(page, seedSave({ party: [id], currency: 50 }));
  const errors = await open(page, 'scene=Run&run=test_lose&seed=1');
  let s = await arrive(page, 'Run');
  expect(s.run).toMatchObject({ runId: 'test_lose', index: 0, battles: 1 });
  await tap(page, s.run!.cta.rect);
  await arrive(page, 'Battle');
  await autoToEnd(page);
  s = await arrive(page, 'Result');
  expect(s.result).toMatchObject({
    outcome: 'lost', title: '토벌 실패', exp: { [id]: loseExp(testPack.runs.test_lose.rewards.exp) }, currency: 0, unlocked: [],
  });
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t14-run-result-lose.png` });
  await tap(page, s.result!.cta.rect);
  s = await arrive(page, 'Lobby');
  expect(s.progress?.currency).toBe(50);
  expect(s.progress?.questsDone).toEqual([]);
  expect(errors).toEqual([]);
});

// Review 2026-12-22 (전투 전 포기 보상): 포기 → 다시 토벌 over and over paid the lost exp and refilled
// the care chances every time without a battle. A run given up before its first battle pays nothing.
test('@run 토벌 포기 needs a hold: a tap does nothing, a hold ends the run as 토벌 실패; before any battle it pays nothing', async ({ page }) => {
  const id = roster[0];
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: [id], careLeft: 0 }));
  const errors = await open(page, 'scene=Run&seed=1');
  await takeFirst(page);
  let s = await arrive(page, 'Run');
  expect(s.run!.runId).toBe(RUN);
  await tap(page, s.run!.abandon.rect);
  await page.waitForTimeout(config.dangerHoldMs.value + 300);
  expect((await state(page)).scene).toBe('Run');
  await hold(page, s.run!.abandon.rect, () => expect.poll(async () => (await state(page)).scene, { timeout: 15_000 }).toBe('Result'));
  s = await arrive(page, 'Result');
  expect(s.result!).toMatchObject({ outcome: 'lost', title: '토벌 실패', exp: { [id]: 0 }, currency: 0, forfeit: true });
  await page.screenshot({ path: `${EVIDENCE}/run-forfeit-before-battle.png` });
  await tap(page, s.result!.cta.rect);
  s = await arrive(page, 'Lobby');
  expect(s.progress!.careLeft).toBe(0);
  expect(errors).toEqual([]);
});

test('@run 토벌 포기 after a battle: the reduced exp, and the care chances refill', async ({ page }) => {
  test.setTimeout(120_000);
  const team = roster.slice(0, 2);
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: team, careLeft: 0 }));
  const errors = await open(page, 'scene=Run&seed=1');
  await takeFirst(page);
  let s = await arrive(page, 'Run');
  await tap(page, s.run!.cta.rect);
  await arrive(page, 'Battle');
  await autoToEnd(page);
  s = await arrive(page, 'Augment');
  await tap(page, s.augment!.cards[0]);
  await expect.poll(async () => (await state(page)).augment!.cta.enabled).toBe(true);
  await tap(page, (await state(page)).augment!.cta.rect);
  s = await arrive(page, 'Run');
  expect(s.run!.index).toBe(1);
  await hold(page, s.run!.abandon.rect, () => expect.poll(async () => (await state(page)).scene, { timeout: 15_000 }).toBe('Result'));
  s = await arrive(page, 'Result');
  const gain = loseExp(HUNT.rewards.exp);
  expect(s.result!).toMatchObject({ outcome: 'lost', exp: Object.fromEntries(team.map(id => [id, gain])), currency: 0, forfeit: false });
  await tap(page, s.result!.cta.rect);
  s = await arrive(page, 'Lobby');
  expect(s.progress!.careLeft).toBe(config.careMax.value);
  expect(errors).toEqual([]);
});

// Review G-05: with every saved member overheated, 다시 토벌 used to stay on and lead to the lobby.
test.describe('@run the result\'s secondary button when the overheat keeps members out', () => {
  const [a, b] = roster;
  const HOT = config.overheatAt.value;
  /** Loses test_lose (one battle; losing tires each member past 90 → overheated) and returns the result. */
  async function loseWith(page: Page, over: Parameters<typeof seedSave>[0]): Promise<State> {
    await seedPack(page, testPack);
    await seed(page, seedSave(over));
    await open(page, 'scene=Run&run=test_lose&seed=1');
    const s = await arrive(page, 'Run');
    await tap(page, s.run!.cta.rect);
    await arrive(page, 'Battle');
    await autoToEnd(page);
    return arrive(page, 'Result');
  }

  test('part of the party overheated: 다시 토벌 goes on without him, and the board says so', async ({ page }) => {
    test.setTimeout(90_000);
    const s = await loseWith(page, { party: [a, b], fatigue: { [a]: 90 } });
    expect(s.result!.fatigue[a].hot).toBe(true);
    expect(s.result!.fatigue[b].hot).toBe(false);
    // each row takes his 히트 level's colour, as his bar in the lobby and the care room (core heatLevel)
    expect(s.result!.fatigue[a].level).toBe('over');
    expect(s.result!.fatigue[b].level).toBe(s.result!.fatigue[b].now >= HOT * config.heatWarm.value ? 'warm' : 'calm');
    expect(s.result!.retry).toMatchObject({ label: '다시 토벌', to: 'Run', enabled: true, note: `${characters[a].name} 과열 — 다음 토벌에서 빠집니다` });
    await page.screenshot({ path: `${EVIDENCE}/result-retry-part-hot.png` });
    await tap(page, s.result!.retry.rect);
    const run = (await arrive(page, 'Run')).run!;
    expect(run.party.map(m => m.id)).toEqual([b]);
  });

  test('the whole party overheated, another member free: 편성으로 opens the party screen', async ({ page }) => {
    test.setTimeout(90_000);
    const s = await loseWith(page, { party: [a], fatigue: { [a]: 90 } });
    expect(s.result!.retry).toMatchObject({ label: '편성으로', to: 'Party', enabled: true, note: '파티 전원 과열 — 다른 동료로 편성하세요' });
    await page.screenshot({ path: `${EVIDENCE}/result-retry-party.png` });
    await tap(page, s.result!.retry.rect);
    await arrive(page, 'Party');
  });

  test('everyone overheated: 케어로 opens the care room on the overheated member', async ({ page }) => {
    test.setTimeout(90_000);
    // the test pack's own member joins the roster too: everyone else is overheated already
    const others = Object.fromEntries([b, ...Object.keys(testPack.characters)].map(id => [id, HOT]));
    const s = await loseWith(page, { party: [a], fatigue: { [a]: 90, ...others } });
    expect(s.result!.retry).toMatchObject({ label: '케어로', to: 'Care', enabled: true, note: '전원 과열 — 케어에서 진정시키세요' });
    await page.screenshot({ path: `${EVIDENCE}/result-retry-care.png` });
    await tap(page, s.result!.retry.rect);
    expect((await arrive(page, 'Care')).care!.selected).toBe(a);
  });
});

test('@run the augment screen lays out as many cards as the run offers; the same card twice takes it', async ({ page }) => {
  test.setTimeout(120_000);
  await seedPack(page, testPack);
  await seed(page, seedSave({ party: [roster[0]] }));
  const errors = await open(page, 'scene=Run&run=test_two&seed=1');
  let s = await arrive(page, 'Run');
  await tap(page, s.run!.cta.rect);
  await arrive(page, 'Battle');
  await autoToEnd(page);
  s = await arrive(page, 'Augment');
  const a = s.augment!;
  expect(a.candidates).toHaveLength(testPack.runs.test_two.augmentChoices);
  expect(a.cards.map(r => r.x)).toEqual([444, 996]); // doc §3.9: two cards at 444 · 996
  expectAugmentOverBattle(s);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t14-run-augment-two.png` });
  await tap(page, a.cards[1]);
  await expect.poll(async () => (await state(page)).augment!.selected).toBe(a.candidates[1]);
  await tap(page, a.cards[1]);
  s = await arrive(page, 'Run');
  expect(s.run).toMatchObject({ index: 1, augments: [a.candidates[1]], status: 'battle' });
  expect(s.battle).toBeUndefined();
  expect(errors).toEqual([]);
});

test('@run the augment pick is built while the 승리 band plays and opens whole once it has passed', async ({ page }) => {
  test.setTimeout(120_000);
  await seedPack(page, testPack);
  // A little 히트 saved already, so the body button's line shows it summed with the battle's.
  const saved = 10;
  await seed(page, seedSave({ party: [roster[0]], fatigue: { [roster[0]]: saved } }));
  const errors = await open(page, 'scene=Run&run=test_two&seed=1');
  let s = await arrive(page, 'Run');
  await tap(page, s.run!.cta.rect);
  await arrive(page, 'Battle');
  await autoFast(page);
  // During the band the battle is still the screen: the pick is being built, hidden and unpublished.
  await expect.poll(async () => (await battle(page)).band, { intervals: [30], timeout: 30_000 }).toBe('승리');
  s = await state(page);
  expect(s.scene).toBe('Battle');
  expect(s.augment).toBeUndefined();
  // Once it opens every card is whole: rarity word, name, description, each effect's name and amount, each set it counts for.
  s = await arrive(page, 'Augment');
  expectAugmentOverBattle(s);
  const a = s.augment!;
  // The run's first pick (it has no opening one) asks whose body, the one member already chosen (통합 할 일 12),
  // his 히트 under it as the run would leave it: the save's and what this battle left (the run as kept at the pick).
  expect(a.body).toMatchObject({ chars: [roster[0]], chosen: roster[0], locked: false });
  const keptHeat = (): Promise<number> => page.evaluate(id => (JSON.parse(localStorage.getItem('funch.save') ?? '{}') as { run?: { rs: { fatigue?: Record<string, number> } } }).run?.rs.fatigue?.[id] ?? 0, roster[0]);
  await expect.poll(keptHeat).toBeGreaterThan(0);
  const fought = await keptHeat();
  expect(a.body!.subs).toEqual([`히트 ${Math.min(config.overheatAt.value, saved + fought)}`]);
  a.candidates.forEach((id, i) => {
    const def = augmentDefs[id], c = a.cards[i];
    const mid = (r: Rect): { x: number; y: number } => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
    // Below the title band (「누구의 몸에」 and its lines sit above the right card), with no floor: a card
    // still dealing up from below carries its texts under its resting rect.
    const inCard = s.bounds!.filter(b => b.name.startsWith('text:') && mid(b.rect).x > c.x && mid(b.rect).x < c.x + c.w && mid(b.rect).y > c.y);
    expect(inCard.map(b => b.name), id).toContain(`text:${def.name.slice(0, 16)}`);
    // the rarity word, name and text; a label and an amount per effect; a name and words per set
    expect(inCard, id).toHaveLength(3 + 2 * (Object.keys(def.mods).length + Object.keys(def.perks ?? {}).length) + 2 * def.tags.length);
  });
  expect(errors).toEqual([]);
});

test('@run a run that offers no augment goes from the won battle straight back to the run', async ({ page }) => {
  test.setTimeout(120_000);
  await seedPack(page, testPack);
  await seed(page, seedSave({ party: [roster[0]] }));
  const errors = await open(page, 'scene=Run&run=test_none&seed=1');
  let s = await arrive(page, 'Run');
  await watchScenes(page);
  await tap(page, s.run!.cta.rect);
  await arrive(page, 'Battle');
  await autoFast(page);
  await leave(page, 'Battle', 30_000);
  s = await arrive(page, 'Run');
  expect(s.run).toMatchObject({ index: 1, augments: [], status: 'battle' });
  expect(await scenesSeen(page)).toEqual(['Run', 'Battle', 'Run']);
  expect(errors).toEqual([]);
});

test('@run a battle takes its frame listeners away when it ends: the second battle has as many as the first', async ({ page }) => {
  test.setTimeout(120_000);
  await seedPack(page, testPack);
  await seed(page, seedSave({ party: [roster[0]] }));
  const errors = await open(page, 'scene=Run&run=test_none&seed=1');
  let s = await arrive(page, 'Run');
  await tap(page, s.run!.cta.rect);
  const first = (await arrive(page, 'Battle')).battle!;
  expect(first.index).toBe(0);
  await autoFast(page);
  await leave(page, 'Battle', 30_000);
  s = await arrive(page, 'Run');
  await tap(page, s.run!.cta.rect);
  const second = (await arrive(page, 'Battle')).battle!;
  expect(second.index).toBe(1);
  expect(second.frameListeners).toEqual(first.frameListeners);
  expect(errors).toEqual([]);
});

test('@run a party of two stands in one row of large cards, and every name in the turn order fits its chip', async ({ page }) => {
  const everyone = Object.keys(characters);
  const two = everyone.slice(0, 2);
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: two, roster: everyone }));
  const errors = await open(page, 'scene=Battle&seed=1');
  const b = (await arrive(page, 'Battle')).battle!;
  const cards = Object.values(b.targets.allies);
  expect(cards).toHaveLength(2);
  for (const c of cards) {
    expect(c.w).toBeGreaterThanOrEqual(280);
    expect(c.h * 2).toBeCloseTo(c.w * 3, 0);
  }
  expect(cards[0].y).toBeCloseTo(cards[1].y, 0);
  expect(b.order.overflow).toBe(0);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/battle-two-allies.png` });
  expect(errors).toEqual([]);
});

test('@run a party of five keeps two full cards and three reserve targets, and every name in the full turn order fits its chip', async ({ page }) => {
  const everyone = Object.keys(characters);
  const five = everyone.slice(0, MAX);
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: five, roster: everyone }));
  const errors = await open(page, 'scene=Battle&seed=1');
  const b = (await arrive(page, 'Battle')).battle!;
  const cards = Object.values(b.targets.allies);
  expect(cards).toHaveLength(5);
  const reserves = cards.filter(c => c.w > c.h).sort((a, b) => a.y - b.y);
  expect(reserves).toHaveLength(3);
  expect(cards.filter(c => c.h * 2 === c.w * 3)).toHaveLength(2);
  expect(new Set(reserves.map(c => c.x)).size).toBe(1);
  for (const [i, c] of reserves.entries()) {
    expect(c.h).toBeGreaterThanOrEqual(88);
    expect(c.w).toBeGreaterThanOrEqual(88);
    if (i) expect(c.y).toBeGreaterThan(reserves[i - 1].y + reserves[i - 1].h);
  }
  expect(b.order.overflow).toBe(0);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/battle-five-allies.png` });
  expect(errors).toEqual([]);
});

test('@run the turn band shows when the turn passes to the enemies and back; the next actor chip comes forward', async ({ page }) => {
  test.setTimeout(120_000);
  const id = roster[0];
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: [id] }));
  const errors = await open(page, 'scene=Battle&seed=1');
  let b = (await arrive(page, 'Battle')).battle!;
  expect(b.fx.banners).toEqual(['전투 개시']);
  const ins = b.order.ins;
  await tap(page, b.targets.auto.rect);
  // One ally against a dumbbell that outlives its first hit: the turn goes to the dumbbell and back.
  await expect.poll(async () => (await battle(page)).band, { intervals: [30], timeout: 30_000 }).toBe('적의 차례');
  await page.screenshot({ path: `${EVIDENCE}/t14-run-battle-turn.png` });
  await expect.poll(async () => (await battle(page)).fx.banners, { timeout: 30_000 }).toContain('아군의 차례');
  b = await battle(page);
  expect(b.fx.banners.slice(0, 3)).toEqual(['전투 개시', '적의 차례', '아군의 차례']);
  expect(b.order.ins).toBeGreaterThan(ins);
  expect(errors).toEqual([]);
});

test('@run AUTO tapped while the 전투 개시 band plays is on at once, and the first action starts only once the band has gone', async ({ page }) => {
  test.setTimeout(60_000);
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: [roster[0]] }));
  const errors = await open(page, 'scene=Battle&seed=1');
  await watchBattle(page);
  await tapAutoAsBattleOpens(page);
  const shown = (x: BattleView): number => Object.values(x.fx.popups).reduce((n, k) => n + k, 0);
  // The first hit lands (taeho moves first at seed 1).
  await arrive(page, 'Battle');
  await expect.poll(async () => shown(await battle(page)), { timeout: 15_000 }).toBeGreaterThan(0);
  const seen = await battleSeen(page);
  const opening = seen.filter(x => x.ready && x.band === '전투 개시');
  expect(opening.length).toBeGreaterThan(0);
  expect(opening[0].fx.banners).toEqual(['전투 개시']);
  // AUTO was on while the band still played...
  expect(opening.some(x => x.auto)).toBe(true);
  // ...and nothing of the first action landed under it: no number, nobody's hp changed.
  const hp = opening[0].units.map(u => u.hp);
  for (const x of opening) {
    expect(shown(x)).toBe(0);
    expect(x.units.map(u => u.hp)).toEqual(hp);
  }
  expect(errors).toEqual([]);
});

test('@run a hit shows its number on the frame it lands and clears it after; an enemy hit lands on the ally (feel evidence)', async ({ page }) => {
  test.setTimeout(120_000);
  const id = roster[0];
  await seedPack(page, freePartyPack()); // one ally: chapter 1 fixes no one here
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: [id] }));
  const errors = await open(page, 'scene=Battle&seed=1');
  await arrive(page, 'Battle');
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);
  let b = await battle(page);
  const foe = b.units.find(u => u.side === 'enemy')!;
  const ally = b.units.find(u => u.side === 'ally')!;
  await tap(page, b.targets.enemies[foe.uid]);
  // Mid-hit: the number is up in the same published frame as the foe's lower hp (one summary read for both).
  b = await battleWhen(page, x => x.fx.live > 0);
  await page.screenshot({ path: `${EVIDENCE}/t16-feel-hit.png` });
  expect(b.units.find(u => u.uid === foe.uid)!.hp).toBeLessThan(foe.hp);
  // The dumbbell's turn: its hit lands on the only ally while its number is up.
  await expect.poll(async () => {
    const x = await battle(page);
    return x.units.find(u => u.uid === ally.uid)!.hp < ally.max && x.fx.live > 0;
  }, { intervals: [16], timeout: 30_000 }).toBe(true);
  await page.screenshot({ path: `${EVIDENCE}/t16-feel-enemy-turn.png` });
  expect((await battle(page)).fx.banners).toContain('적의 차례');
  // Every number leaves the screen once its hit is over (the popups are pooled; none stays up).
  await expect.poll(async () => (await battle(page)).fx.live, { timeout: 10_000 }).toBe(0);
  expect(errors).toEqual([]);
});

test('@run arming another skill, the first again and the actions that follow leave the unchanged enemy targeting lines steady', async ({ page }) => {
  test.setTimeout(60_000);
  // One ally against the dumbbell: its line always runs to that ally, so it never changes.
  const id = roster[0];
  await seedPack(page, freePartyPack()); // one ally: chapter 1 fixes no one here
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: [id] }));
  const errors = await open(page, 'scene=Battle&seed=1');
  await arrive(page, 'Battle');
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);
  let b = await battle(page);
  const me = b.turn;
  const drawn = b.aim.drawn;
  const strike = b.targets.skills.find(k => k.enabled && skills[k.id].target === 'enemy')!;
  const other = b.targets.skills.find(k => k.enabled && k.id !== strike.id && skills[k.id].target === 'enemy')!;
  const foe = b.units.find(u => u.side === 'enemy')!;
  // The basic attack is armed as the turn opens: the gold sight is on the foe it would hit.
  expect(b.armed).toBe(strike.id);
  expect(b.aim).toEqual({ drawn, alpha: 1, sights: [foe.uid] });
  // Another skill armed, then the first again: the sight stays on the foe, the red line as it was.
  await tap(page, other.rect);
  await expect.poll(async () => (await battle(page)).armed).toBe(other.id);
  expect((await battle(page)).aim).toEqual({ drawn, alpha: 1, sights: [foe.uid] });
  await page.waitForTimeout(400); // the sight's aimIn has ended
  await page.screenshot({ path: `${EVIDENCE}/t16-feel-armed.png` });
  await tap(page, strike.rect);
  await expect.poll(async () => (await battle(page)).armed).toBe(strike.id);
  expect((await battle(page)).aim).toEqual({ drawn, alpha: 1, sights: [foe.uid] });
  // The strike, the dumbbell's answer, and the player's next turn: the line is never drawn again.
  await tap(page, b.targets.enemies[foe.uid]);
  await expect.poll(async () => (await battle(page)).units.find(u => u.uid === foe.uid)!.hp).toBeLessThan(foe.hp);
  expect((await battle(page)).aim.drawn).toBe(drawn);
  await expect.poll(async () => {
    const x = await battle(page);
    return x.awaiting && x.turn === me && x.fx.banners.includes('아군의 차례');
  }, { timeout: 30_000 }).toBe(true);
  b = await battle(page);
  expect(b.units.find(u => u.uid === me)!.hp).toBeLessThan(b.units.find(u => u.uid === me)!.max); // the dumbbell did strike
  expect(b.aim).toEqual({ drawn, alpha: 1, sights: [foe.uid] });
  expect(errors).toEqual([]);
});

test('@run when one ally hands the turn straight to the next, the skill cells swap and come to rest level', async ({ page }) => {
  test.setTimeout(60_000);
  // The two fastest characters (both faster than battle 1's dumbbell): the first one's hit hands the
  // board to the second with no enemy turn between, while the cells are still swapping in.
  const pair = [...roster].sort((a, b) => characters[b].base.spd - characters[a].base.spd).slice(0, 2);
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: pair }));
  const errors = await open(page, 'scene=Battle&seed=1');
  await arrive(page, 'Battle');
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);
  let b = await battle(page);
  const first = b.turn;
  const foe = b.units.find(u => u.side === 'enemy')!;
  await tap(page, b.targets.enemies[foe.uid]);
  await expect.poll(async () => {
    const x = await battle(page);
    return x.awaiting && x.turn !== first;
  }, { timeout: 15_000 }).toBe(true);
  b = await battle(page);
  expect(b.units.find(u => u.uid === b.turn)!.side).toBe('ally');
  expect(b.targets.skills.map(k => k.id)).toEqual(characters[b.units.find(u => u.uid === b.turn)!.defId].skills);
  // The cells that took the second ally's skills end where they rest: none stays part-way up.
  await expect.poll(async () => (await battle(page)).targets.skills.map(k => k.faceY), { timeout: 3_000 })
    .toEqual(b.targets.skills.map(() => 0));
  await page.screenshot({ path: `${EVIDENCE}/t16-feel-handoff.png` });
  expect(errors).toEqual([]);
});

test('@run a won battle that leaves nobody standing never soft-locks the run: it ends as 토벌 실패 (R31)', async ({ page }) => {
  test.setTimeout(120_000);
  await seedPack(page, testPack);
  await seed(page, seedSave({ party: ['test_mirror'] }));
  const errors = await open(page, 'scene=Run&run=test_wipe&seed=1');
  await watchScenes(page);
  // Whatever the rules let through, the run must reach its result: play every screen it shows
  // (the battles need no input: the enemy strikes first and the only ally falls). A battle that
  // opened with nobody to fight would throw in create() and hang here (BattleScene guards it).
  let s = await anyReady(page);
  for (let step = 0; step < 12 && s.scene !== 'Result'; step++) {
    if (s.scene === 'Run') await tap(page, s.run!.cta.rect);
    else if (s.scene === 'Augment') {
      await tap(page, s.augment!.cards[0]);
      await tap(page, s.augment!.cards[0]);
    }
    await leave(page, s.scene, 30_000);
    s = await anyReady(page);
  }
  expect(s.scene).toBe('Result');
  expect(s.result).toMatchObject({ outcome: 'lost', title: '토벌 실패', currency: 0 });
  expect((await scenesSeen(page)).at(-1)).toBe('Result');
  expect(errors).toEqual([]);
});

test('@run keeps the battle inside the safe area on a 20:9 screen', async ({ page }) => {
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: roster.slice(0, MAX) }));
  const errors = await open(page, 'scene=Battle&seed=1', 2400, 1080);
  const s = await arrive(page, 'Battle');
  expect(s.view.w).toBe(2400);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t14-run-battle-2400x1080.png` });
  expect(errors).toEqual([]);
});

// --- the ultimate (spec 2026-12-20-battle-ultimate) ----------------------------------------------

const TAEHO = 'taeho';

/**
 * The player's turns until the acting ally's gauge is full: each turn strikes the post (2x speed),
 * and until the gauge is full no ultimate button shows. Returns the battle at the full gauge's turn.
 */
async function strikeUntilCharged(page: Page): Promise<BattleView> {
  for (let turn = 0; turn < 8; turn++) {
    await expect.poll(async () => (await battle(page)).awaiting, { timeout: 20_000 }).toBe(true);
    const b = await battle(page);
    const me = b.units.find(u => u.uid === b.turn)!;
    if (me.ult >= b.ultimate.max) return b;
    expect(b.targets.ult, `turn ${turn}: gauge ${me.ult}`).toBeNull();
    const foe = b.units.find(u => u.side === 'enemy' && u.hp > 0)!;
    await tap(page, b.targets.enemies[foe.uid]); // the basic attack is armed as the turn opens
    await expect.poll(async () => (await battle(page)).units.find(u => u.uid === foe.uid)!.hp).toBeLessThan(foe.hp);
  }
  throw new Error('the gauge never filled');
}

test('@run the gauge fills over a few turns; at full the ultimate button shows; aimed, the cut-in plays, a tap skips it to the hit and the gauge empties', async ({ page }) => {
  test.setTimeout(120_000);
  await seedPack(page, testPack);
  await seed(page, seedSave({ party: [TAEHO] }));
  const errors = await open(page, 'scene=Battle&run=test_ult&seed=1');
  let b = (await arrive(page, 'Battle')).battle!;
  await tap(page, b.targets.fast.rect);
  b = await strikeUntilCharged(page);
  const me = b.turn!, ult = characters[TAEHO].ultimate;
  expect(b.units.find(u => u.uid === me)!.ult).toBe(b.ultimate.max);
  expect(b.targets.ult).toMatchObject({ id: ult, enabled: true, armed: false });
  expect((await state(page)).bounds!.some(x => x.name === 'text:필살기')).toBe(true); // the button's word
  await page.waitForTimeout(400); // the button's entrance has ended
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/t16-ult-ready.png` });

  // At 1x from here, so the hit can be caught on screen. Armed like a skill, then the foe: the
  // cut-in comes up before anything lands.
  await tap(page, b.targets.slow.rect);
  await expect.poll(async () => (await battle(page)).speed).toBe(1);
  await tap(page, b.targets.ult!.rect);
  await expect.poll(async () => (await battle(page)).armed).toBe(ult);
  expect((await battle(page)).targets.ult!.armed).toBe(true);
  const foe = b.units.find(u => u.side === 'enemy')!;
  await tap(page, b.targets.enemies[foe.uid]);
  await expect.poll(async () => (await battle(page)).ultimate.cutin, { intervals: [16] }).toMatchObject({ actor: me, skill: ult });
  expect((await battle(page)).units.find(u => u.uid === foe.uid)!.hp).toBe(foe.hp);

  // A tap (once skipGuard has passed) goes straight to the hit: the ultimate's damage, the gauge empty.
  await expect.poll(async () => (await battle(page)).ultimate.cutin?.skippable, { intervals: [16] }).toBe(true);
  await tap(page, { x: SAFE.x + SAFE.w / 2 - 1, y: SAFE.y + SAFE.h / 2 - 1, w: 2, h: 2 });
  await expect.poll(async () => (await battle(page)).ultimate.hits, { intervals: [16], timeout: 5_000 }).toBe(1);
  b = await battle(page);
  expect(b.ultimate).toMatchObject({ cutin: null, played: 1, skipped: 1, hits: 1 });
  const least = Math.round(skills[ult].power * characters[TAEHO].base.atk) - testPack.enemies.test_post.base.def;
  expect(foe.hp - b.units.find(u => u.uid === foe.uid)!.hp).toBeGreaterThanOrEqual(least);
  expect(b.units.find(u => u.uid === me)!.ult).toBe(0);
  expect(b.fx.live).toBeGreaterThan(0);
  await page.screenshot({ path: `${EVIDENCE}/t16-ult-hit.png` });
  expect(errors).toEqual([]);
});

test('@run AUTO uses a full gauge ultimate by itself and plays the cut-in through; the gauge carries into the next battle', async ({ page }) => {
  test.setTimeout(180_000);
  await seedPack(page, testPack);
  await seed(page, seedSave({ party: [TAEHO] }));
  const errors = await open(page, 'scene=Battle&run=test_ult&seed=1');
  let b = (await arrive(page, 'Battle')).battle!;
  expect(b.ultimate.carried).toEqual({ [TAEHO]: 0 });
  await tap(page, b.targets.auto.rect);
  // Nobody presses anything: the cut-in plays at 1x through its hold to the hit.
  await expect.poll(async () => (await battle(page)).ultimate.cutin?.phase, { intervals: [16], timeout: 30_000 }).toBe('hold');
  b = await battle(page);
  expect(b.ultimate.cutin).toMatchObject({ actor: b.units.find(u => u.side === 'ally')!.uid, skill: characters[TAEHO].ultimate, art: shippedArt.has(`cutin_${TAEHO}`) });
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/t16-ult-cutin.png` });
  await expect.poll(async () => (await battle(page)).ultimate.hits, { timeout: 10_000 }).toBe(1);
  expect((await battle(page)).ultimate).toMatchObject({ played: 1, skipped: 0 });

  // On to the end of the battle at 2x: the gauge as the battle left it starts the next one.
  await autoFast(page);
  // The gauge is read from the summary that shows the win: the screen moves on to the run soon
  // after, and a second read can find no battle left.
  const won = await battleWhen(page, v => v?.result === 'win', 90_000);
  const left = won.units.find(u => u.side === 'ally')!.ult;
  expect(left).toBeGreaterThan(0);
  const s = await arrive(page, 'Run');
  await tap(page, s.run!.cta.rect);
  b = (await arrive(page, 'Battle')).battle!;
  expect(b.index).toBe(1);
  expect(b.ultimate.carried).toEqual({ [TAEHO]: left });
  expect(errors).toEqual([]);
});

test('@run at 2x an ultimate that lands the last hit plays its cut-in through and the battle ends as after any last hit', async ({ page }) => {
  test.setTimeout(120_000);
  await seedPack(page, testPack);
  await seed(page, seedSave({ party: [TAEHO] }));
  const errors = await open(page, 'scene=Battle&run=test_ult_last&seed=1');
  let b = (await arrive(page, 'Battle')).battle!;
  await tap(page, b.targets.fast.rect);
  await expect.poll(async () => (await battle(page)).speed).toBe(2);
  b = await strikeUntilCharged(page);
  const ult = characters[TAEHO].ultimate, foe = b.units.find(u => u.side === 'enemy')!;
  expect(foe.hp).toBeGreaterThan(0);
  expect(foe.hp).toBeLessThanOrEqual(Math.round(skills[ult].power * characters[TAEHO].base.atk) - testPack.enemies.test_stake.base.def);
  await tap(page, b.targets.ult!.rect);
  await expect.poll(async () => (await battle(page)).armed).toBe(ult);
  await tap(page, b.targets.enemies[foe.uid]);
  // Nobody taps: the cut-in runs through (at 2x, in half its time), its hit fells the stake, and
  // the battle goes on to its end as after any last hit.
  await expect.poll(async () => (await battle(page)).ultimate.cutin?.actor, { intervals: [16] }).toBe(b.turn);
  await expect.poll(async () => (await battle(page)).ultimate.hits, { timeout: 10_000 }).toBe(1);
  b = await battle(page);
  expect(b.ultimate).toMatchObject({ cutin: null, played: 1, skipped: 0 });
  expect(b.units.find(u => u.uid === foe.uid)!.hp).toBe(0);
  await expect.poll(async () => (await battle(page)).result).toBe('win');
  await arrive(page, 'Result');
  expect(errors).toEqual([]);
});

test('@run while paused the ultimate button takes no taps; resumed, it arms', async ({ page }) => {
  test.setTimeout(120_000);
  await seedPack(page, testPack);
  await seed(page, seedSave({ party: [TAEHO] }));
  const errors = await open(page, 'scene=Battle&run=test_ult&seed=1');
  let b = (await arrive(page, 'Battle')).battle!;
  await tap(page, b.targets.fast.rect);
  b = await strikeUntilCharged(page);
  await tap(page, b.targets.pause.rect);
  await expect.poll(async () => (await battle(page)).paused).toBe(true);
  b = await battle(page);
  expect(b.targets.ult).toMatchObject({ enabled: false });
  await tapsAtOnce(page, [b.targets.ult!.rect]);
  await page.waitForTimeout(600);
  b = await battle(page);
  expect(b.armed).toBe('taeho_strike'); // still the basic attack his turn opened with
  expect(b.ultimate.played).toBe(0);
  await tap(page, b.targets.pause.rect);
  await expect.poll(async () => (await battle(page)).targets.ult?.enabled).toBe(true);
  await tap(page, (await battle(page)).targets.ult!.rect);
  await expect.poll(async () => (await battle(page)).armed).toBe(characters[TAEHO].ultimate);
  expect(errors).toEqual([]);
});

test('@run keeps the ultimate cut-in inside the safe area on a 20:9 screen', async ({ page }) => {
  test.setTimeout(120_000);
  await seedPack(page, testPack);
  await seed(page, seedSave({ party: [TAEHO] }));
  const errors = await open(page, 'scene=Battle&run=test_ult&seed=1', 2400, 1080);
  const b = (await arrive(page, 'Battle')).battle!;
  await tap(page, b.targets.auto.rect);
  await expect.poll(async () => (await battle(page)).ultimate.cutin?.phase, { intervals: [16], timeout: 30_000 }).toBe('hold');
  const s = await state(page);
  expect(s.view.w).toBe(2400);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t16-ult-cutin-2400x1080.png` });
  expect(errors).toEqual([]);
});

test('@run on the enemy turn the board keeps the last ally skills, dimmed and at rest, and a full gauge keeps the 필살기 button over it, dimmed', async ({ page }) => {
  test.setTimeout(120_000);
  await seedPack(page, testPack);
  await seed(page, seedSave({ party: [TAEHO] }));
  const errors = await open(page, 'scene=Battle&run=test_ult_pair&seed=1');
  const b = (await arrive(page, 'Battle')).battle!;
  const max = b.ultimate.max, own = characters[TAEHO].skills;
  const taeho = (x: BattleView): BattleView['units'][number] => x.units.find(u => u.side === 'ally')!;
  await watchBattle(page);
  await tap(page, b.targets.auto.rect);
  // AUTO, taeho alone against two posts: taeho strikes, both bite, taeho strikes (the gauge is full: the
  // gauge fills mostly when he is hit, config ultGainHit), both bite, taeho uses the ultimate. The round
  // has no ally left on both of the posts' turns.
  await expect.poll(async () => (await battle(page)).ultimate.played, { timeout: 60_000 }).toBe(1);
  const enemyTurn = (await battleSeen(page)).filter(x => x.band === '적의 차례');
  expect(enemyTurn.filter(x => taeho(x).ult < max).length, 'the first enemy turn').toBeGreaterThan(0);
  expect(enemyTurn.filter(x => taeho(x).ult >= max).length, 'the enemy turn with the gauge full').toBeGreaterThan(0);
  for (const x of enemyTurn) {
    // taeho's skills stay on the board, none taking taps, every cell at rest (no drop-out and rise-in).
    expect(x.targets.skills.map(k => k.id)).toEqual(own);
    expect(x.targets.skills.map(k => k.enabled)).toEqual(own.map(() => false));
    expect(x.targets.skills.map(k => k.faceY)).toEqual(own.map(() => 0));
    // The full gauge's button stays over it, dimmed; without a full gauge there is none.
    if (taeho(x).ult >= max) expect(x.targets.ult).toMatchObject({ id: characters[TAEHO].ultimate, enabled: false });
    else expect(x.targets.ult).toBeNull();
  }
  expect(errors).toEqual([]);
});

test('@run a full gauge makes the 필살기 button pulse until it is armed; arming a skill lets it pulse again', async ({ page }) => {
  test.setTimeout(120_000);
  await seedPack(page, testPack);
  await seed(page, seedSave({ party: [TAEHO] }));
  const errors = await open(page, 'scene=Battle&run=test_ult&seed=1');
  let b = (await arrive(page, 'Battle')).battle!;
  await tap(page, b.targets.fast.rect);
  b = await strikeUntilCharged(page);
  const ult = characters[TAEHO].ultimate;
  // The turn waits with the basic attack armed: the full button pulses.
  const strike = b.armed!;
  expect(skills[strike].target).toBe('enemy');
  expect(b.targets.ult).toMatchObject({ id: ult, enabled: true, armed: false, pulsing: true });
  // The ultimate armed: it waits for its target and stops.
  await tap(page, b.targets.ult!.rect);
  let x = await battleWhen(page, y => y.armed === ult);
  expect(x.targets.ult).toMatchObject({ armed: true, pulsing: false });
  // A skill armed instead: the button is free again and says so. The armed cell itself never pulses.
  await tap(page, x.targets.skills.find(k => k.id === strike)!.rect);
  x = await battleWhen(page, y => y.armed === strike);
  expect(x.targets.ult).toMatchObject({ enabled: true, armed: false, pulsing: true });
  expect(x.targets.skills.find(k => k.id === strike)!.pulsing).toBe(false);
  expect(errors).toEqual([]);
});
