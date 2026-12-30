// Playwright: the traits after level 6 and the 치명타율·반사율 강화 rows (통합 할 일 15의 3; spec
// 2026-12-30-late-traits-design): the party detail's three tabs (능력치 · 강화, 스킬, 특성), the 특성
// board's seven traits for 태호 with the ones to come dim, the six 강화 rows, and a 치명타율 강화 that
// reaches his 강화 15 trait.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, seed, seedSave, state as stateOf, tap, type Rect } from './game';
import type { Screen, Screens } from './screens';

type Trait = { id: string; name: string; level?: number; trained?: number };
const characters = JSON.parse(readFileSync(resolve('data/base/characters.json'), 'utf8')) as Record<string, { skills: string[]; ultimate: string; learns: { skill: string }[]; traits: Trait[] }>;
const upgrades = JSON.parse(readFileSync(resolve('data/base/upgrades.json'), 'utf8')) as { stat: string; perLevel: number; costBase: number; costGrowth: number; maxLevel: number }[];

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);

const TAEHO = characters.taeho;
const CRIT = upgrades.find(u => u.stat === 'crit')!;
/** The experience that reaches level 10 (60, then 30 more a level: 60 + 90 + … + 300). */
const LEVEL_10 = 1620;
const HP = upgrades.find(u => u.stat === 'hp')!;
const trait = (id: string): Trait => TAEHO.traits.find(t => t.id === id)!;
/** 태호's 강화 traits after level 6: 되받아치기 at 강화 15 and 불씨 at 강화 25 (by the data). */
const RETURN = trait('taeho_return').trained!;
const EMBER = trait('taeho_ember').trained!;
/** 강화 steps one short of 되받아치기: 치명타율 one short of its top, the rest in 체력. */
const STEPS_14 = { hp: RETURN - 1 - (CRIT.maxLevel - 1), crit: CRIT.maxLevel - 1 };
if (STEPS_14.hp < 0 || STEPS_14.hp > HP.maxLevel) throw new Error(`no 체력 steps fill ${RETURN - 1} 강화 steps`);
/** The board's order: by 강화 step first, then by level (core/growth.ts learnList). */
const traitOrder = (ts: Trait[]): Trait[] => [...ts].sort((a, b) => ((a.level ?? 0) * 100 + (a.trained ?? 0)) - ((b.level ?? 0) * 100 + (b.trained ?? 0)));

const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Opens the party screen with 태호 shown and waits for it to take taps. */
async function openParty(page: Page): Promise<{ s: Screens; errors: string[] }> {
  const errors = await open(page, 'scene=Party');
  await arrive(page, 'Party');
  await expect.poll(async () => (await state(page)).party?.ready ?? false).toBe(true);
  return { s: await state(page), errors };
}

/** Taps the detail tab `tab` and waits until it shows. */
async function toTab(page: Page, s: Screens, tab: 'stats' | 'learn' | 'traits'): Promise<Screens> {
  await tap(page, s.party!.detail.tabs[tab]);
  await expect.poll(async () => (await state(page)).party?.detail.tab).toBe(tab);
  await page.waitForTimeout(300);
  return state(page);
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));
test.describe.configure({ timeout: 90_000 });

test('@lateTraits the detail has three tabs: 스킬 lists the skills and the ultimate, 특성 the seven traits', async ({ page }) => {
  // Arrange: 태호 at level 10 with 14 강화 steps (one short of 되받아치기).
  await seed(page, seedSave({ seenScenes: ['prologue_world', 'ch1_intro'], party: ['taeho', 'ijun'], exp: { taeho: LEVEL_10 }, upgradeLevels: { taeho: STEPS_14 } }));
  const { s: first, errors } = await openParty(page);
  expect(first.party!.selected).toBe('taeho');

  // Assert: three tabs side by side, each a full touch target, inside the safe area.
  const tabs = first.party!.detail.tabs;
  expect(Object.keys(tabs)).toEqual(['stats', 'learn', 'traits']);
  for (const r of Object.values(tabs)) expect(r.h).toBeGreaterThanOrEqual(88);
  expect(overlaps(tabs.stats, tabs.learn) || overlaps(tabs.learn, tabs.traits)).toBe(false);
  expect(tabs.traits.x + tabs.traits.w).toBeLessThanOrEqual(1190 + 658);

  // Act: 스킬.
  let s = await toTab(page, first, 'learn');

  // Assert: his three skills, the one he learns, his ultimate.
  expect(s.party!.detail.list).toEqual([...TAEHO.skills, ...TAEHO.learns.map(l => l.skill), TAEHO.ultimate]);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/late-traits-skills.png` });

  // Act: 특성.
  s = await toTab(page, s, 'traits');

  // Assert: seven traits, by 강화 step then by level; learned: all but 강화 15, 강화 25 and level 15.
  const order = traitOrder(TAEHO.traits);
  expect(s.party!.detail.list).toEqual(order.map(t => t.id));
  expect(order).toHaveLength(7);
  const learned = new Map(s.party!.detail.learns.map(l => [l.id, l.learned]));
  expect(order.map(t => [t.name, learned.get(t.id)])).toEqual(order.map(t => [t.name, (t.level ?? 0) <= 10 && (t.trained ?? 0) <= 5]));
  const [byLevel, byTrained] = s.party!.detail.next;
  expect(byLevel).toMatch(/^레벨 15 든든한 등 · 다음 \d+$/);
  expect(byTrained).toBe(`강화 ${RETURN} 되받아치기 · ${RETURN - 1} / ${RETURN}`);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/late-traits-board.png` });
  expect(errors).toEqual([]);
});

test('@lateTraits 치명타율 is a 강화 row now: one step adds 2% and teaches 되받아치기 at 강화 15', async ({ page }) => {
  // Arrange: as above, with the price of the last 치명타율 step in the wallet.
  const price = Math.round(CRIT.costBase * CRIT.costGrowth ** (CRIT.maxLevel - 1));
  await seed(page, seedSave({ seenScenes: ['prologue_world', 'ch1_intro'], party: ['taeho', 'ijun'], currency: price, exp: { taeho: LEVEL_10 }, upgradeLevels: { taeho: STEPS_14 } }));
  const { s, errors } = await openParty(page);
  const p = s.party!;

  // Assert: six 강화 rows; 치명타율 and 반사율 have a 강화 button.
  for (const stat of ['hp', 'atk', 'def', 'spd', 'crit', 'reflect'] as const) expect(p.stats[stat].buy, stat).not.toBeNull();
  expect(p.stats.crit).toMatchObject({ level: CRIT.maxLevel - 1, maxLevel: CRIT.maxLevel, cost: price });
  expect(p.stats.reflect).toMatchObject({ level: 0, cost: upgrades.find(u => u.stat === 'reflect')!.costBase });
  const before = p.stats.crit.value;
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/late-traits-stats.png` });

  // Act: 치명타율 강화, then 강화 in the popup.
  await tap(page, p.stats.crit.buy!.rect);
  await expect.poll(async () => (await state(page)).party!.confirm?.enabled).toBe(true);
  await page.waitForTimeout(400);
  await tap(page, (await state(page)).party!.confirm!.rect);

  // Assert: +2%, paid, maxed; 되받아치기 learned (강화 15), the bar on to 불씨 at 강화 25.
  await expect.poll(async () => (await state(page)).party!.stats.crit.value).toBeCloseTo(before + CRIT.perLevel);
  const after = await state(page);
  expect(after.party!.stats.crit).toMatchObject({ level: CRIT.maxLevel, cost: null });
  expect(after.progress!.currency).toBe(0);
  expect(after.party!.detail.learns.find(l => l.id === 'taeho_return')?.learned).toBe(true);
  await expect.poll(async () => (await state(page)).party!.detail.next[1]).toBe(`강화 ${EMBER} 불씨 · ${RETURN} / ${EMBER}`);
  expect(errors).toEqual([]);
});
