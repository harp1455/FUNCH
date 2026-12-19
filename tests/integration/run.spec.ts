// Playwright: the hunt loop's screens (Task 14). @party — the 편성 screen (docs/ui/ui-direction.md
// §3.6, R13, R26): picking 1..partyMax allies and saving them as progress.party, the detail
// panel's upgrades (cost in currency, the stat rises and it persists), the empty party that
// cannot be completed, and 출격 from the lobby gated until the Run screen exists.
// Real time, polling window.game.state (helpers in game.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  EVIDENCE, arrive as arriveAt, expectInsideSafe, open, seed, seedSave, state as stateOf, tap,
  type BaseState, type Btn, type Rect,
} from './game';

const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as { partyMax: { value: number } };
const characters = JSON.parse(readFileSync(resolve('data/base/characters.json'), 'utf8')) as Record<string, { base: Record<string, number> }>;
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
};

const state = (page: Page): Promise<State> => stateOf<State>(page);
const arrive = (page: Page, scene: 'Lobby' | 'Party'): Promise<State> => arriveAt<State>(page, scene);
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

test('@party the lobby 출격 opens the screen for its run, and 출격 waits for the Run screen', async ({ page }) => {
  await seed(page, seedSave({ seenScenes: ['ch1_intro'] }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.buttons.party.enabled).toBe(true);
  expect(s.lobby!.buttons.sortie.enabled).toBe(true);
  await tap(page, s.lobby!.buttons.sortie.rect);
  s = await arrive(page, 'Party');
  // Run is not built yet (R26: 14b), so the primary stays 편성 완료 and says 출격 is coming.
  expect(s.party).toMatchObject({ mode: 'sortie', runId: 'ch1_hunt1' });
  expect(s.party!.cta).toMatchObject({ label: '편성 완료', sub: '출격 준비 중', enabled: true });
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t14-party-sortie.png` });
  await tap(page, s.party!.targets.back);
  await arrive(page, 'Lobby');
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
