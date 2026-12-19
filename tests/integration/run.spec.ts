// Playwright: the hunt loop's screens (Task 14). @party — the 편성 screen (docs/ui/ui-direction.md
// §3.6, R13, R26): picking 1..partyMax allies and saving them as progress.party, the detail
// panel's upgrades (cost in currency, the stat rises and it persists), the empty party that
// cannot be completed, and 출격 from the lobby on to the run.
// @run — the run itself (§3.7-3.10, Task 14b), with ?seed=1 so every run plays the same: the run
// hub between battles, the battle (enemy intent badges, AUTO, 1x/2x, number popups), the augment
// pick over the paused battle (3 cards, fewer when the run offers fewer, skipped at 0) and the
// result (exp per member, currency, unlocks) back to the lobby with the rewards saved; a lost run
// and 토벌 포기 end in 토벌 실패 with the reduced exp; the turn band and the order chip when the
// turn changes side; a won battle that leaves nobody standing never soft-locks the run (R31).
// Losing, short offers and the wipe use a test-only pack (seedPack): nothing of it is in data/.
// Real time, polling window.game.state (helpers in game.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  EVIDENCE, arrive as arriveAt, expectInsideSafe, hold, open, seed, seedPack, seedSave, state as stateOf, tap,
  type BaseState, type Btn, type Rect,
} from './game';

const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<
  'partyMax' | 'loseExpRatio' | 'dangerHoldMs' | 'battleFastScale', { value: number }>;
const runs = JSON.parse(readFileSync(resolve('data/base/runs.json'), 'utf8')) as Record<string, {
  battles: string[][]; augmentChoices: number; rewards: { exp: number; currency: number }; completesQuest?: string;
}>;
const characters = JSON.parse(readFileSync(resolve('data/base/characters.json'), 'utf8')) as Record<string, { base: Record<string, number>; skills: string[] }>;
const skills = JSON.parse(readFileSync(resolve('data/base/skills.json'), 'utf8')) as Record<string, { target: string }>;
const upgrades = JSON.parse(readFileSync(resolve('data/base/upgrades.json'), 'utf8')) as { stat: string; perLevel: number; costBase: number }[];
const roster = Object.keys(characters);
const MAX = config.partyMax.value;

type Stat = 'hp' | 'atk' | 'def' | 'spd' | 'crit' | 'reflect';
type StatView = { value: number; text: string; level: number; maxLevel: number | null; cost: number | null; gain: number | null; buy: Btn | null };
type State = BaseState & {
  party?: {
    ready: boolean;
    mode: 'edit' | 'sortie';
    runId: string | null;
    max: number;
    slots: (string | null)[];
    selected: string;
    stats: Record<Stat, StatView>;
    currency: number;
    power: number;
    count: string;
    note: string;
    cta: Btn & { label: string; sub: string };
    modal: 'upgrade' | null;
    confirm: Btn | null;
    targets: { back: Rect; menu: Btn; wallet: Rect; slots: Rect[]; chips: Record<string, Rect> };
  };
  lobby?: { ready: boolean; buttons: Record<'party' | 'sortie', Btn> };
  run?: {
    ready: boolean;
    runId: string;
    title: string;
    index: number;
    battles: number;
    status: 'battle' | 'pick' | 'won' | 'lost';
    augments: string[];
    party: { id: string; hp: number; max: number }[];
    cta: Btn & { label: string };
    abandon: Btn;
    targets: { nodes: Rect[]; augments: Rect[] };
  };
  battle?: {
    ready: boolean;
    runId: string;
    index: number;
    battles: number;
    round: number;
    roundLimit: number;
    turn: string | null;
    awaiting: boolean;
    units: { uid: string; defId: string; side: 'ally' | 'enemy'; hp: number; max: number; guard: boolean }[];
    intents: { uid: string; kind: 'attack' | 'guard' | 'heal'; skill: string; damage: number | null; targets: string[]; badge: Rect; text: string; visible: boolean }[];
    auto: boolean;
    speed: number;
    result: 'ongoing' | 'win' | 'lose';
    next: 'Augment' | 'Run' | 'Result' | null;
    /** The turn band on screen now (§3.8 턴 전환 띠), or null. */
    band: string | null;
    /** The turn order strip: the acting unit's chip, and how many times a new one came forward (panelIn). */
    order: { head: string | null; ins: number };
    fx: { popups: Record<'normal' | 'crit' | 'heal' | 'reflect', number>; live: number; shakes: number; bursts: number; banners: string[] };
    targets: {
      auto: Btn; slow: Btn; fast: Btn; pause: Btn;
      skills: (Btn & { id: string })[];
      enemies: Record<string, Rect>;
      allies: Record<string, Rect>;
    };
  };
  augment?: {
    ready: boolean;
    index: number;
    candidates: string[];
    selected: string | null;
    owned: string[];
    cards: Rect[];
    /** Each card's stat rows (§3.9), in world px. */
    statRows: Rect[];
    /** The scene drawn under the scrim (the paused battle, §3.9), or null. */
    over: string | null;
    cta: Btn;
  };
  result?: {
    ready: boolean;
    outcome: 'won' | 'lost';
    title: string;
    exp: Record<string, number>;
    currency: number;
    unlocked: string[];
    cta: Btn & { label: string };
    retry: Btn;
  };
};

type Screen = 'Lobby' | 'Party' | 'Run' | 'Battle' | 'Augment' | 'Result';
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
  expect(p.targets.menu.enabled).toBe(false);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t14-party.png` });
  expect(errors).toEqual([]);
});

test('@party picking one ally and completing saves a party of one', async ({ page }) => {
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
  await seed(page, seedSave({ party: [roster[0]] }));
  const errors = await open(page, 'scene=Party');
  await arrive(page, 'Party');
  const five = roster.slice(0, MAX);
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
  expect(p.stats.reflect.buy).toBeNull(); // the base pack sells no reflect upgrade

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
  await seed(page, seedSave({ seenScenes: ['ch1_intro'] }));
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
  await tap(page, (await party(page)).cta.rect);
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
const FAST = config.battleFastScale.value;
const loseExp = (exp: number): number => Math.floor(exp * config.loseExpRatio.value);

/**
 * A test-only pack (seedPack): a wall no party beats, a dummy any party beats in one hit, and runs
 * made of them — one to lose, one that offers two augments, one that offers none. And the R31
 * wipe: a one-hp ally that reflects every hit, against a one-hp enemy that strikes first and kills
 * it — under the old rules the reflect killed the enemy too and the battle was "won" with nobody
 * left for the next one. Dummy text only.
 */
const testPack = {
  id: 'test_run', version: '0.1.5',
  skills: {}, augments: {}, scenes: {}, scripts: {}, chapters: {}, upgrades: [],
  characters: {
    test_mirror: {
      id: 'test_mirror', name: '[시험 거울]', base: { hp: 1, atk: 1, def: 0, spd: 1, crit: 0, reflect: 1 },
      skills: ['kai_strike'], outfits: [], portrait: 'test_portrait',
    },
  },
  enemies: {
    test_wall: { id: 'test_wall', name: '[시험 벽]', base: { hp: 9999, atk: 999, def: 999, spd: 99, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
    test_dummy: { id: 'test_dummy', name: '[시험 인형]', base: { hp: 1, atk: 1, def: 0, spd: 1, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
    test_glass: { id: 'test_glass', name: '[시험 유리]', base: { hp: 1, atk: 99, def: 0, spd: 99, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
  },
  runs: {
    test_lose: { id: 'test_lose', battles: [['test_wall']], augmentChoices: 3, rewards: { exp: 60, currency: 100 } },
    test_two: { id: 'test_two', battles: [['test_dummy'], ['test_dummy']], augmentChoices: 2, rewards: { exp: 10, currency: 10 } },
    test_none: { id: 'test_none', battles: [['test_dummy'], ['test_dummy']], augmentChoices: 0, rewards: { exp: 10, currency: 10 } },
    test_wipe: { id: 'test_wipe', battles: [['test_glass'], ['test_dummy']], augmentChoices: 3, rewards: { exp: 10, currency: 10 } },
  },
};

/**
 * The augment screen is drawn over the battle it follows (§3.9: the scrim over the battle), which
 * waits paused and won underneath; every card's stat rows end inside the card.
 */
function expectAugmentOverBattle(s: State): void {
  const a = s.augment!;
  expect(a.over).toBe('Battle');
  expect(s.battle?.result).toBe('win');
  expect(a.statRows).toHaveLength(a.cards.length);
  a.statRows.forEach((r, i) => {
    const c = a.cards[i];
    expect(r.y, `card ${i} rows top`).toBeGreaterThan(c.y);
    expect(r.y + r.h, `card ${i} rows bottom`).toBeLessThanOrEqual(c.y + c.h);
  });
}

const battle = async (page: Page): Promise<NonNullable<State['battle']>> => (await state(page)).battle!;

/** Waits until one of the run's screens is up and ready; returns the state. */
async function anyReady(page: Page): Promise<State & { scene: Screen }> {
  await expect.poll(async () => {
    const s = await state(page) as State & Record<string, { ready?: boolean } | undefined>;
    return s[s.scene.toLowerCase()]?.ready === true;
  }, { timeout: 90_000 }).toBe(true);
  return state(page) as Promise<State & { scene: Screen }>;
}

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

/** Waits until the screen is no longer `from`. */
async function leave(page: Page, from: Screen, timeout = 15_000): Promise<void> {
  await expect.poll(async () => (await state(page)).scene, { timeout }).not.toBe(from);
}

/** AUTO on and 2x speed on the battle screen (each only if not on yet). */
async function autoFast(page: Page): Promise<void> {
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

/** From the lobby: 출격 → the party screen (sortie) → 출격 → the run hub. */
async function depart(page: Page): Promise<State> {
  let s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.sortie.rect);
  s = await arrive(page, 'Party');
  expect(s.party!.cta.label).toBe('출격');
  await tap(page, s.party!.cta.rect);
  return arrive(page, 'Run');
}

/**
 * Plays the run from its hub to the result: 다음 전투, every battle on AUTO at 2x, the first card of
 * every pick. Checks each screen's safe area; with `shots`, keeps the hub after the first pick and
 * the first augment screen (card picked) as evidence. Returns the screens in the order seen.
 */
async function playToResult(page: Page, shots = false): Promise<Screen[]> {
  const seen: Screen[] = [];
  for (let step = 0; step < 4 * HUNT.battles.length + 2; step++) {
    const s = await anyReady(page);
    seen.push(s.scene);
    expectInsideSafe(s);
    if (s.scene === 'Result') return seen;
    if (s.scene === 'Run') {
      expect(s.battle).toBeUndefined(); // the battle under the augment pick was stopped, not left paused
      if (shots && s.run!.index === 1) await page.screenshot({ path: `${EVIDENCE}/t14-run-hub.png` });
      await tap(page, s.run!.cta.rect);
      await leave(page, 'Run');
    } else if (s.scene === 'Battle') {
      expect(s.battle!.intents.length).toBeGreaterThan(0);
      await autoFast(page);
      await leave(page, 'Battle', 90_000);
    } else if (s.scene === 'Augment') {
      const a = s.augment!;
      expectAugmentOverBattle(s);
      expect(a.candidates).toHaveLength(HUNT.augmentChoices);
      expect(a.cta.enabled).toBe(false); // nothing picked yet
      await tap(page, a.cards[0]);
      await expect.poll(async () => (await state(page)).augment!.selected).toBe(a.candidates[0]);
      expect((await state(page)).augment!.cta.enabled).toBe(true);
      if (shots && seen.filter(x => x === 'Augment').length === 1) {
        await page.waitForTimeout(400); // the lift has settled
        await page.screenshot({ path: `${EVIDENCE}/t14-run-augment.png` });
      }
      await tap(page, (await state(page)).augment!.cta.rect);
      await leave(page, 'Augment');
    } else {
      throw new Error(`unexpected screen ${s.scene}`);
    }
  }
  throw new Error(`the run did not reach the result: ${seen.join(' > ')}`);
}

test('@run a one-ally run: depart, AUTO battles, an augment after each win, the result, and the lobby with the rewards', async ({ page }) => {
  test.setTimeout(240_000);
  const id = roster[0];
  // Affection 10 for the first character: winning the run's quest then unlocks his first scene.
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: [id], affection: { [id]: 10 }, currency: 0 }));
  const errors = await open(page, 'scene=Lobby&seed=1');
  let s = await depart(page);
  expect(s.run).toMatchObject({ runId: RUN, index: 0, battles: HUNT.battles.length, status: 'battle', augments: [] });
  expect(s.run!.party).toEqual([{ id, hp: characters[id].base.hp, max: characters[id].base.hp }]);
  expect(s.run!.cta).toMatchObject({ label: '다음 전투', enabled: true });
  expect(s.run!.abandon.enabled).toBe(true);
  expect(s.run!.targets.nodes).toHaveLength(HUNT.battles.length);

  const seen = await playToResult(page, true);
  expect(seen.filter(x => x === 'Battle')).toHaveLength(HUNT.battles.length);
  expect(seen.filter(x => x === 'Augment')).toHaveLength(HUNT.battles.length - 1);

  s = await state(page);
  expect(s.result).toMatchObject({
    outcome: 'won', title: '토벌 완료', exp: { [id]: HUNT.rewards.exp }, currency: HUNT.rewards.currency,
  });
  expect(s.result!.unlocked).toEqual(['kai_adult_1']); // quest done + affection 10 (data/base/scenes.json)
  expect(s.result!.retry.enabled).toBe(true);
  expect(s.progress?.currency).toBe(HUNT.rewards.currency); // saved on arrival
  await page.screenshot({ path: `${EVIDENCE}/t14-run-result-win.png` });

  await tap(page, s.result!.cta.rect);
  s = await arrive(page, 'Lobby');
  expect(s.progress?.currency).toBe(HUNT.rewards.currency);
  expect(s.progress?.questsDone).toEqual([HUNT.completesQuest]);
  expect(errors).toEqual([]);
});

test('@run a full party run wins all battles and pays exp to every member', async ({ page }) => {
  test.setTimeout(240_000);
  const team = roster.slice(0, MAX);
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: team, currency: 25 }));
  const errors = await open(page, 'scene=Lobby&seed=1');
  let s = await depart(page);
  expect(s.run!.party.map(m => m.id)).toEqual(team);

  await playToResult(page);
  s = await state(page);
  expect(s.result).toMatchObject({ outcome: 'won', currency: HUNT.rewards.currency });
  expect(s.result!.exp).toEqual(Object.fromEntries(team.map(c => [c, HUNT.rewards.exp])));

  await tap(page, s.result!.cta.rect);
  s = await arrive(page, 'Lobby');
  expect(s.progress?.currency).toBe(25 + HUNT.rewards.currency);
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
  const foe = enemies[0];
  const hp0 = b.units.find(u => u.uid === foe.uid)!.hp;
  await tap(page, strike.rect);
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
  await autoFast(page);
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

test('@run 토벌 포기 needs a hold: a tap does nothing, a hold ends the run as 토벌 실패', async ({ page }) => {
  const id = roster[0];
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: [id] }));
  const errors = await open(page, 'scene=Run&seed=1');
  const s = await arrive(page, 'Run');
  expect(s.run!.runId).toBe(RUN);
  await tap(page, s.run!.abandon.rect);
  await page.waitForTimeout(config.dangerHoldMs.value + 300);
  expect((await state(page)).scene).toBe('Run');
  await hold(page, s.run!.abandon.rect, () => expect.poll(async () => (await state(page)).scene, { timeout: 15_000 }).toBe('Result'));
  const r = (await arrive(page, 'Result')).result!;
  expect(r).toMatchObject({ outcome: 'lost', title: '토벌 실패', exp: { [id]: loseExp(HUNT.rewards.exp) }, currency: 0 });
  expect(errors).toEqual([]);
});

test('@run the augment screen lays out as many cards as the run offers; the same card twice takes it', async ({ page }) => {
  test.setTimeout(120_000);
  await seedPack(page, testPack);
  await seed(page, seedSave({ party: [roster[0]] }));
  const errors = await open(page, 'scene=Run&run=test_two&seed=1');
  let s = await arrive(page, 'Run');
  await tap(page, s.run!.cta.rect);
  await arrive(page, 'Battle');
  await autoFast(page);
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

test('@run the turn band shows when the turn passes to the enemies and back; the next actor chip comes forward', async ({ page }) => {
  test.setTimeout(120_000);
  const id = roster[0];
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: [id] }));
  const errors = await open(page, 'scene=Battle&seed=1');
  let b = (await arrive(page, 'Battle')).battle!;
  expect(b.fx.banners).toEqual(['전투 개시']);
  const ins = b.order.ins;
  await tap(page, b.targets.auto.rect);
  // One ally against a slime that outlives its first hit: the turn goes to the slime and back.
  await expect.poll(async () => (await battle(page)).band, { intervals: [30], timeout: 30_000 }).toBe('적의 차례');
  await page.screenshot({ path: `${EVIDENCE}/t14-run-battle-turn.png` });
  await expect.poll(async () => (await battle(page)).fx.banners, { timeout: 30_000 }).toContain('아군의 차례');
  b = await battle(page);
  expect(b.fx.banners.slice(0, 3)).toEqual(['전투 개시', '적의 차례', '아군의 차례']);
  expect(b.order.ins).toBeGreaterThan(ins);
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
