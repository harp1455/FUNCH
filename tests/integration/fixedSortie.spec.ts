// Playwright @fixedSortie: 고정 출격 on the party screen (통합 할 일 8, spec
// docs/superpowers/specs/2026-12-26-hunt-episodes-fixed-sortie-design.md §4). A chapter (or a hunt)
// fixes members: they stand in the first slots with a 고정 tag, a tap on one's chip (or his card in
// 전체 명단) keeps him and the note line says why, 출격 takes them along, and while one is overheated
// the primary reads 먼저 진정 and opens his care room with the draft saved. Editing the party without
// a hunt keeps the chapter's fixed members too; a hunt's own list wins over its chapter's, and a hunt
// no chapter lists (a season hunt) fixes no one. The pack is the test-only episodePack (seedPack):
// nothing of it is in data/. Real time, polling window.game.state (helpers in game.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, seed, seedPack, seedSave, state as stateOf, tap } from './game';
import { HUNT, episodePack } from './episodePack';
import type { Screen, Screens } from './screens';

const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<'overheatAt' | 'partyMax', { value: number }>;
const characters = JSON.parse(readFileSync(resolve('data/base/characters.json'), 'utf8')) as Record<string, { name: string }>;
const OVERHEAT = config.overheatAt.value;
const MAX = config.partyMax.value;
/** The chapter's fixed members in these checks (both on a new save's roster). */
const FIXED = ['taeho', 'ijun'];
/** The first card of the open 전체 명단 (RosterPicker: six to a row from (92, 194), 268x324). */
const FIRST_CARD = { x: 92, y: 194, w: 268, h: 324 };

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
const party = async (page: Page): Promise<NonNullable<Screens['party']>> => (await state(page)).party!;
/** The slots `ids` fill from the left, the rest empty. */
const slotsOf = (ids: string[]): (string | null)[] => [...ids, ...Array(MAX - ids.length).fill(null)];
const name = (id: string): string => characters[id].name;

/** Seeds the test pack and a save (new-save roster 태호, 이준), then opens the party screen headed for `run` (null: editing only). */
async function openParty(page: Page, pack: Record<string, unknown>, over: Parameters<typeof seedSave>[0], run: string | null): Promise<string[]> {
  await seedPack(page, pack as { version: string });
  await seed(page, seedSave(over));
  const errors = await open(page, run ? `scene=Party&run=${run}` : 'scene=Party');
  await arrive(page, 'Party');
  return errors;
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@fixedSortie the chapter fixed members stand in the first slots, taeho in front of a saved party of ijun alone', async ({ page }) => {
  const errors = await openParty(page, episodePack({ fixed: FIXED }), { party: ['ijun'] }, HUNT.win);
  const s = await state(page), p = s.party!;
  expect(p).toMatchObject({ mode: 'sortie', runId: HUNT.win, fixed: FIXED, hotFixed: null });
  expect(p.slots).toEqual(slotsOf(FIXED));
  expect(p.cta).toMatchObject({ label: '출격', enabled: true });
  expect(p.note).toBe('');
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/party-fixed.png` });
  expect(errors).toEqual([]);
});

test('@fixedSortie a tap on a fixed member chip keeps him and the note says he cannot leave', async ({ page }) => {
  const errors = await openParty(page, episodePack({ fixed: FIXED }), { party: ['ijun'] }, HUNT.win);
  await tap(page, (await party(page)).targets.chips.taeho);
  await expect.poll(async () => (await party(page)).note).toBe(`${name('taeho')}는 고정 출격이라 뺄 수 없어요`);
  let p = await party(page);
  expect(p.slots).toEqual(slotsOf(FIXED));
  expect(p.selected).toBe('taeho');

  // 전체 명단: his card says 고정, and a tap on it keeps him as the chip does.
  await tap(page, p.targets.slots[1]); // the note clears on a slot tap
  await expect.poll(async () => (await party(page)).note).toBe('');
  await tap(page, (await party(page)).targets.roster);
  const field = page.locator('#roster-search');
  await expect(field).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${EVIDENCE}/party-fixed-roster.png` });
  await tap(page, FIRST_CARD); // 태호, the roster's first
  await expect(field).toHaveCount(0);
  await expect.poll(async () => (await party(page)).note).toBe(`${name('taeho')}는 고정 출격이라 뺄 수 없어요`);
  p = await party(page);
  expect(p.slots).toEqual(slotsOf(FIXED));
  expect(p.selected).toBe('taeho');
  expectInsideSafe(await state(page));
  expect(errors).toEqual([]);
});

test('@fixedSortie 출격 starts the hunt with both fixed members and saves them as the party', async ({ page }) => {
  const errors = await openParty(page, episodePack({ fixed: FIXED }), { party: ['ijun'] }, HUNT.win);
  await tap(page, (await party(page)).cta.rect);
  const s = await arrive(page, 'Run');
  expect(s.run!.runId).toBe(HUNT.win);
  expect(s.run!.party.map(m => m.id)).toEqual(FIXED);
  expect(s.progress?.party).toEqual(FIXED);
  expect(errors).toEqual([]);
});

test('@fixedSortie an overheated fixed member stays in his slot, and 먼저 진정 saves the draft and opens his care room', async ({ page }) => {
  const errors = await openParty(page, episodePack({ fixed: FIXED }), { party: ['ijun'], fatigue: { ijun: OVERHEAT } }, HUNT.win);
  let s = await state(page);
  const p = s.party!;
  expect(p).toMatchObject({ fixed: FIXED, hotFixed: 'ijun' });
  expect(p.slots).toEqual(slotsOf(FIXED)); // not left out like an overheated member who is not fixed
  expect(p.cta).toMatchObject({ label: '먼저 진정', enabled: true });
  expect(p.note).toBe(`${name('ijun')}이 과열이라 진정해야 출격할 수 있어요`);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/party-fixed-hot.png` });
  expect(s.progress?.party).toEqual(['ijun']); // nothing saved before the tap

  await tap(page, p.cta.rect);
  s = await arrive(page, 'Care');
  expect(s.care!.selected).toBe('ijun');
  expect(s.care!.calm.visible).toBe(true);
  expect(s.progress?.party).toEqual(FIXED);
  expect(errors).toEqual([]);
});

test('@fixedSortie editing the party from the lobby 편성 tile keeps the chapter fixed members', async ({ page }) => {
  await seedPack(page, episodePack({ fixed: FIXED }));
  await seed(page, seedSave({ party: ['ijun'] }));
  const errors = await open(page, 'scene=Lobby');
  await tap(page, (await arrive(page, 'Lobby')).lobby!.buttons.party.rect);
  await arrive(page, 'Party');
  let p = await party(page);
  expect(p).toMatchObject({ mode: 'edit', runId: null, fixed: FIXED, hotFixed: null });
  expect(p.slots).toEqual(slotsOf(FIXED));
  expect(p.cta).toMatchObject({ label: '편성 완료', enabled: true });

  await tap(page, p.targets.chips.ijun);
  await expect.poll(async () => (await party(page)).note).toBe(`${name('ijun')}은 고정 출격이라 뺄 수 없어요`);
  p = await party(page);
  expect(p.slots).toEqual(slotsOf(FIXED));
  await tap(page, p.cta.rect);
  const s = await arrive(page, 'Lobby');
  expect(s.progress?.party).toEqual(FIXED);
  expect(errors).toEqual([]);
});

test('@fixedSortie editing without a hunt sends no one to care: an overheated fixed member keeps 편성 완료', async ({ page }) => {
  const errors = await openParty(page, episodePack({ fixed: FIXED }), { party: ['ijun'], fatigue: { ijun: OVERHEAT } }, null);
  const p = await party(page);
  expect(p).toMatchObject({ mode: 'edit', fixed: FIXED, hotFixed: null });
  expect(p.slots).toEqual(slotsOf(FIXED));
  expect(p.cta).toMatchObject({ label: '편성 완료', enabled: true });
  expect(p.note).toBe('');
  expect(errors).toEqual([]);
});

test('@fixedSortie a hunt own fixed list wins over its chapter: only taeho is fixed, and ijun can leave', async ({ page }) => {
  const errors = await openParty(page, episodePack({ fixed: FIXED, runFixed: ['taeho'] }), { party: ['ijun'] }, HUNT.win);
  let p = await party(page);
  expect(p).toMatchObject({ runId: HUNT.win, fixed: ['taeho'] });
  expect(p.slots).toEqual(slotsOf(['taeho', 'ijun']));
  await tap(page, p.targets.chips.ijun);
  await expect.poll(async () => (await party(page)).slots).toEqual(slotsOf(['taeho']));
  p = await party(page);
  expect(p.note).toBe('');
  expect(errors).toEqual([]);
});

test('@fixedSortie a hunt with its own list fixes it when its chapter fixes no one', async ({ page }) => {
  const errors = await openParty(page, episodePack({ runFixed: ['taeho'] }), { party: ['ijun'] }, HUNT.win);
  expect(await party(page)).toMatchObject({ runId: HUNT.win, fixed: ['taeho'], slots: slotsOf(['taeho', 'ijun']) });
  expect(errors).toEqual([]);
});

test('@fixedSortie a hunt no chapter lists (as a season hunt) fixes no one', async ({ page }) => {
  const errors = await openParty(page, episodePack({ fixed: FIXED }), { party: ['ijun'] }, HUNT.lose);
  expect(await party(page)).toMatchObject({ runId: HUNT.lose, fixed: [], hotFixed: null, slots: slotsOf(['ijun']) });
  expect(errors).toEqual([]);
});
