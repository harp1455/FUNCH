// Playwright: the lost result's 진 까닭, streak help and 편성·강화 (spec
// docs/superpowers/specs/2026-12-26-battle-teaching-design.md §5). A battle lost to a big attack that
// was not blocked shows its tip (and the AUTO line when AUTO was on); one lost to plain blows, or given
// up on the pause panel, shows the worn-down tip; the second loss of a hunt in a row offers an easier
// 막기 판정, whose button stores it in funch.settings; with 막기 판정 자동 the help points to 편성·강화,
// which opens the party screen for the hunt; a run given up before its first battle shows none of
// it. Everything stays inside the safe area at 16:9, 20:9 and 4:3 and nothing on the screen overlaps.
// Losing uses a test-only pack (seedPack): nothing of it is in data/.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, hold, open, seed, seedPack, seedSave, state as stateOf, tap } from './game';
import type { Rect } from './game';
import { autoFast, autoToEnd, battle, leave } from './play';
import type { Screen, Screens } from './screens';

const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<'lossHelpAt' | 'overheatAt' | 'partyMax', { value: number }>;
const characters = JSON.parse(readFileSync(resolve('data/base/characters.json'), 'utf8')) as Record<string, { name: string; joins?: { id: string }[] }>;
/** The roster a new game starts with: characters with no `joins` condition. */
const roster = Object.keys(characters).filter(id => !characters[id].joins?.length);
/** Where the layout shots that are not evidence go (gitignored). */
const SHOTS = '.scratch/loss-help';

/** The tips, as core/lossTip.ts words them (spec §5 table). */
const TIP = {
  big: '큰 공격은 고리가 원에 닿을 때 눌러 막는다.',
  auto: 'AUTO 중에도 막기는 직접 누른다.',
  worn: '편성에서 강화하면 버티기 쉽다. 약점 스킬로 자세를 깎는다.',
};

/**
 * A test-only pack (seedPack): a ram that gathers on its first turn and crashes on its second with a
 * blow nobody lives through unblocked (no 자세, so nothing breaks the gathered attack), and a wall
 * that bites as hard from the first turn; a one-battle hunt against each. Dummy text only.
 */
const testPack = {
  id: 'test_loss', version: '0.1.6',
  skills: {}, augments: {}, scenes: {}, scripts: {}, chapters: {}, upgrades: [], characters: {},
  enemies: {
    test_ram: { id: 'test_ram', name: '[시험 돌진]', base: { hp: 9999, atk: 999, def: 999, spd: 99, crit: 0, reflect: 0 }, pattern: ['e_rev', 'e_smash'] },
    test_wall: { id: 'test_wall', name: '[시험 벽]', base: { hp: 9999, atk: 999, def: 999, spd: 99, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
    test_dummy: { id: 'test_dummy', name: '[시험 인형]', base: { hp: 1, atk: 1, def: 0, spd: 1, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
  },
  runs: {
    test_big: { id: 'test_big', battles: [['test_ram']], augmentChoices: 0, rewards: { exp: 60, currency: 100 } },
    test_lose: { id: 'test_lose', battles: [['test_wall']], augmentChoices: 0, rewards: { exp: 60, currency: 100 } },
    // A battle any party wins, then the wall: given up from the hub between them, no battle was lost.
    test_step: { id: 'test_step', battles: [['test_dummy'], ['test_wall']], augmentChoices: 0, rewards: { exp: 60, currency: 100 } },
  },
};

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
/** The 막기 판정 the game stored (localStorage funch.settings). */
const storedBlock = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => (JSON.parse(localStorage.getItem('funch.settings') ?? '{}') as { block?: string }).block);

/** Seeds the test pack, the save and (when given) the stored 막기 판정, before the game loads. */
async function prepare(page: Page, over: Parameters<typeof seedSave>[0], block?: 'tap' | 'easy' | 'auto'): Promise<void> {
  await seedPack(page, testPack);
  await seed(page, seedSave(over));
  if (block) await page.evaluate(b => localStorage.setItem('funch.settings', JSON.stringify({ textSpeed: 'normal', autoSpeed: 'normal', block: b })), block);
}

/** From the run hub of `run` (just opened): 다음 전투, the battle on AUTO at 2× to its end, and the result once it is ready. */
async function loseOnAuto(page: Page): Promise<Screens> {
  const s = await arrive(page, 'Run');
  await tap(page, s.run!.cta.rect);
  await arrive(page, 'Battle');
  await autoToEnd(page);
  return arrive(page, 'Result');
}

/** Waits until every reveal step has played and the result's buttons take taps. */
async function revealed(page: Page): Promise<Screens> {
  await expect.poll(async () => (await state(page)).result!.cta.enabled, { timeout: 10_000 }).toBe(true);
  return state(page);
}

/** The area two world rects share (0 when they do not overlap). */
const shared = (a: Rect, b: Rect): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** No two published texts or buttons overlap (by more than half a pixel each way). */
function expectNoOverlap(s: Screens): void {
  const items = s.bounds!;
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i].rect, b = items[j].rect;
      const inset = (r: Rect): Rect => ({ x: r.x + 0.5, y: r.y + 0.5, w: Math.max(0, r.w - 1), h: Math.max(0, r.h - 1) });
      expect(shared(inset(a), inset(b)), `${items[i].name} overlaps ${items[j].name}`).toBe(0);
    }
  }
}

/** A button of at least the 88x88 touch size (docs/ui/ui-direction.md §3.1). */
function expectTouchSize(r: Rect, name: string): void {
  expect(r.w, name).toBeGreaterThanOrEqual(88);
  expect(r.h, name).toBeGreaterThanOrEqual(88);
}

test.beforeAll(() => {
  mkdirSync(EVIDENCE, { recursive: true });
  mkdirSync(SHOTS, { recursive: true });
});

test('@result a battle lost to an unblocked big attack under AUTO shows the big-attack tip with the AUTO line, and 편성·강화', async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page, { party: [roster[0]] });
  const errors = await open(page, 'scene=Run&run=test_big&seed=1');
  let s = await loseOnAuto(page);
  expect(s.result).toMatchObject({ outcome: 'lost', forfeit: false, tip: { cause: 'big', auto: true, text: `${TIP.big} ${TIP.auto}`, shown: 2 }, help: null });
  s = await revealed(page);
  expect(s.result!.party).toMatchObject({ label: '편성·강화', enabled: true, lit: false });
  expectTouchSize(s.result!.party!.rect, 'party');
  expect(s.bounds!.some(b => b.name === `text:${'진 까닭'}`)).toBe(true);
  expectInsideSafe(s);
  expectNoOverlap(s);
  await page.screenshot({ path: `${EVIDENCE}/result-lose-tip.png` });
  expect(errors).toEqual([]);
});

test('@result a battle lost to an unblocked big attack without AUTO shows the big-attack tip alone', async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page, { party: [roster[0]] });
  const errors = await open(page, 'scene=Run&run=test_big&seed=1');
  const run = (await arrive(page, 'Run')).run!;
  await tap(page, run.cta.rect);
  await arrive(page, 'Battle');
  // The ram gathers first; on the ally's turn his armed basic attack is aimed at it.
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);
  const b = await battle(page);
  expect(b.auto).toBe(false);
  await tap(page, b.targets.enemies[b.units.find(u => u.side === 'enemy')!.uid]);
  await leave(page, 'Battle', 30_000);
  const s = await arrive(page, 'Result');
  expect(s.result).toMatchObject({ outcome: 'lost', tip: { cause: 'big', auto: false, text: TIP.big }, help: null });
  expect(errors).toEqual([]);
});

test('@result the second loss of a hunt in a row offers 넉넉하게, whose button stores it and then says so', async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page, { party: [roster[0]] });
  const errors = await open(page, 'scene=Run&run=test_lose&seed=1');
  // The first loss: plain blows wore him down; one loss is not a streak yet.
  let s = await loseOnAuto(page);
  expect(s.result).toMatchObject({ outcome: 'lost', tip: { cause: 'worn', auto: true, text: TIP.worn }, help: null });
  s = await revealed(page);
  expect(s.result!.retry).toMatchObject({ label: '다시 토벌', to: 'Run', enabled: true });
  // 다시 토벌, and lost again: the help comes first.
  await tap(page, s.result!.retry.rect);
  s = await loseOnAuto(page);
  expect(config.lossHelpAt.value).toBe(2);
  expect(s.result!.help).toMatchObject({ kind: 'easy', lost: 2, line: '같은 토벌에서 2번 연달아 졌다', done: false });
  expect(s.result!.tip).toMatchObject({ cause: 'worn' });
  s = await revealed(page);
  const help = s.result!.help!.button!;
  expect(help).toMatchObject({ label: '넉넉하게로 바꾸기', enabled: true });
  expectTouchSize(help.rect, 'help');
  expect(s.result!.party).toMatchObject({ enabled: true, lit: false });
  expectInsideSafe(s);
  expectNoOverlap(s);
  await page.screenshot({ path: `${EVIDENCE}/result-lose-streak.png` });
  // Not changed yet: still the default (the settings may be stored by now, as AUTO is remembered).
  expect(await storedBlock(page) ?? 'tap').toBe('tap');
  await tap(page, help.rect);
  await expect.poll(() => storedBlock(page)).toBe('easy');
  await expect.poll(async () => (await state(page)).result!.help).toMatchObject({ done: true, button: { label: '넉넉하게로 바꿨다', enabled: false } });
  // Still on the result: the button only changed the setting.
  expect((await state(page)).scene).toBe('Result');
  expect(errors).toEqual([]);
});

test('@result with 막기 판정 넉넉하게, 토벌 포기 on the pause panel shows the worn-down tip and offers 자동', async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page, { party: [roster[0]], hunts: { test_big: { lost: 1 } } }, 'easy');
  const errors = await open(page, 'scene=Run&run=test_big&seed=1');
  const run = (await arrive(page, 'Run')).run!;
  await tap(page, run.cta.rect);
  await arrive(page, 'Battle');
  await expect.poll(async () => (await battle(page)).awaiting, { timeout: 15_000 }).toBe(true);
  await tap(page, (await battle(page)).targets.pause.rect);
  await expect.poll(async () => (await battle(page)).pausePanel).not.toBeNull();
  await hold(page, (await battle(page)).pausePanel!.forfeit.rect, () => expect.poll(async () => (await state(page)).scene, { timeout: 15_000 }).toBe('Result'));
  let s = await arrive(page, 'Result');
  expect(s.result).toMatchObject({ outcome: 'lost', forfeit: false, tip: { cause: 'worn', auto: false, text: TIP.worn }, help: { kind: 'auto', lost: 2 } });
  s = await revealed(page);
  expect(s.result!.help!.button).toMatchObject({ label: '자동으로 바꾸기', enabled: true });
  await tap(page, s.result!.help!.button!.rect);
  await expect.poll(() => storedBlock(page)).toBe('auto');
  await expect.poll(async () => (await state(page)).result!.help).toMatchObject({ done: true, button: { label: '자동으로 바꿨다', enabled: false } });
  expect(errors).toEqual([]);
});

test('@result with 막기 판정 자동 already, the streak help points to 편성·강화, which opens the party screen for the hunt', async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page, { party: [roster[0]], hunts: { test_lose: { lost: 1 } } }, 'auto');
  const errors = await open(page, 'scene=Run&run=test_lose&seed=1');
  let s = await loseOnAuto(page);
  expect(s.result!.help).toMatchObject({ kind: 'party', lost: 2, button: null, done: false });
  expect(s.result!.help!.hint).toContain('편성·강화');
  s = await revealed(page);
  expect(s.result!.party).toMatchObject({ label: '편성·강화', enabled: true, lit: true });
  expectInsideSafe(s);
  expectNoOverlap(s);
  await page.screenshot({ path: `${SHOTS}/help-party.png` });
  await tap(page, s.result!.party!.rect);
  s = await arrive(page, 'Party');
  expect(s.party!.runId).toBe('test_lose');
  expect(await storedBlock(page)).toBe('auto');
  expect(errors).toEqual([]);
});

test('@result a run given up before its first battle shows no tip, no help and no 편성·강화, whatever the streak', async ({ page }) => {
  await prepare(page, { party: [roster[0]], hunts: { test_lose: { lost: 3 } } });
  const errors = await open(page, 'scene=Run&run=test_lose&seed=1');
  let s = await arrive(page, 'Run');
  await hold(page, s.run!.abandon.rect, () => expect.poll(async () => (await state(page)).scene, { timeout: 15_000 }).toBe('Result'));
  s = await arrive(page, 'Result');
  expect(s.result).toMatchObject({ outcome: 'lost', forfeit: true, tip: null, help: null, party: null });
  s = await revealed(page);
  expect(s.bounds!.some(b => b.name.startsWith('text:진 까닭') || b.name === 'button:party' || b.name === 'button:help')).toBe(false);
  expect(errors).toEqual([]);
});

test('@result a run given up from the hub after a won battle lost no battle: no tip, but the streak help and 편성·강화', async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page, { party: [roster[0]], hunts: { test_step: { lost: 1 } } });
  const errors = await open(page, 'scene=Run&run=test_step&seed=1');
  let s = await arrive(page, 'Run');
  await tap(page, s.run!.cta.rect);
  await arrive(page, 'Battle');
  await autoToEnd(page);
  s = await arrive(page, 'Run');
  expect(s.run!.index).toBe(1);
  await hold(page, s.run!.abandon.rect, () => expect.poll(async () => (await state(page)).scene, { timeout: 15_000 }).toBe('Result'));
  s = await arrive(page, 'Result');
  expect(s.result).toMatchObject({ outcome: 'lost', forfeit: false, tip: null, help: { kind: 'easy', lost: 2 } });
  s = await revealed(page);
  expect(s.result!.party).toMatchObject({ enabled: true, lit: false });
  expect(s.bounds!.some(b => b.name === 'text:진 까닭')).toBe(false);
  expectInsideSafe(s);
  expectNoOverlap(s);
  expect(errors).toEqual([]);
});

// The tip, the help and the overheat note together: the board's tallest lost result, at three screen shapes.
for (const [w, h] of [[1920, 1080], [2400, 1080], [1920, 1440]] as const) {
  test(`@result the tip, the help and the overheat note fit the board without overlapping at ${w}x${h}`, async ({ page }) => {
    test.setTimeout(90_000);
    const [a, b] = roster;
    await prepare(page, { party: [a, b], fatigue: { [a]: 90 }, hunts: { test_lose: { lost: 1 } } });
    const errors = await open(page, 'scene=Run&run=test_lose&seed=1', w, h);
    await loseOnAuto(page);
    const s = await revealed(page);
    expect(s.result!.fatigue[a].hot).toBe(true);
    expect(s.result!.retry.note).toBe(`${characters[a].name} 과열 — 다음 토벌에서 빠집니다`);
    expect(s.result!.tip).toMatchObject({ cause: 'worn', shown: 2 });
    expect(s.result!.help).toMatchObject({ kind: 'easy' });
    expectTouchSize(s.result!.help!.button!.rect, 'help');
    expectTouchSize(s.result!.party!.rect, 'party');
    expectInsideSafe(s);
    expectNoOverlap(s);
    await page.screenshot({ path: `${SHOTS}/tip-help-hot-${w}x${h}.png` });
    expect(errors).toEqual([]);
  });
}

// Five members and the help: the tip keeps its lines; with the overheat note too there is no room for
// them, and the 진 까닭 head line stays alone. Either way the exp rows stay clear of each other.
for (const hot of [false, true]) {
  test(`@result a party of five keeps its exp rows clear under the help ${hot ? 'and an overheat note: the tip keeps its head line alone' : 'with the tip whole'}`, async ({ page }) => {
    test.setTimeout(90_000);
    const all = Object.keys(characters).slice(0, config.partyMax.value);
    const flags = all.flatMap(id => characters[id].joins?.map(j => j.id) ?? []);
    await prepare(page, { party: all, roster: all, flags, fatigue: hot ? { [all[0]]: 90 } : {}, hunts: { test_lose: { lost: 1 } } });
    const errors = await open(page, 'scene=Run&run=test_lose&seed=1');
    const run = (await arrive(page, 'Run')).run!;
    expect(run.party).toHaveLength(all.length);
    await tap(page, run.cta.rect);
    await arrive(page, 'Battle');
    await autoFast(page);
    await leave(page, 'Battle', 90_000);
    await arrive(page, 'Result');
    const s = await revealed(page);
    expect(Object.keys(s.result!.exp)).toHaveLength(all.length);
    expect(s.result!.tip).toMatchObject({ cause: 'worn', text: TIP.worn, shown: hot ? 0 : 2 });
    expect(s.result!.help).toMatchObject({ kind: 'easy', lost: 2 });
    expect(s.result!.retry.note === null).toBe(!hot);
    expect(s.bounds!.some(b => b.name === 'text:진 까닭')).toBe(true);
    expect(s.bounds!.some(b => b.name.startsWith('text:편성에서 강화하면'))).toBe(!hot);
    expectInsideSafe(s);
    expectNoOverlap(s);
    await page.screenshot({ path: `${SHOTS}/tip-help-five${hot ? '-hot' : ''}.png` });
    expect(errors).toEqual([]);
  });
}
