// Playwright: 소탕 (통합 할 일 15의 2; spec 2026-12-30-sweep-design): the party screen's 소탕 for a
// hunt won before, its popup (「아직 소탕할 수 없어요」 with the medals the record lacks, or 「소탕할까요?」
// with what one sweep pays and who it overheats), the result of a sweep (소탕 완료, exp, the base
// currency and 히트, no affection, no care refill, a clear in the record) and 다시 소탕. Test-only pack
// and dummy text.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, seed, seedPack, seedSave, state as stateOf, tap } from './game';
import type { Screen, Screens } from './screens';

const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<'fatigueBattle' | 'overheatAt' | 'medalBonus' | 'medalRallies', { value: number }>;

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
/** The texts on screen (uiBounds keeps each one's first 16 characters). */
const texts = (s: Screens): string[] => (s.bounds ?? []).filter(b => b.name.startsWith('text:')).map(b => b.name.slice(5));
/** The save as written. */
const saved = (page: Page): Promise<Record<string, unknown>> => page.evaluate(() => JSON.parse(localStorage.getItem('funch.save') ?? '{}') as Record<string, unknown>);

const PARTY = ['taeho', 'ijun'];
const RUN = 'test_sweep';
const ALL = ['safe', 'swift', 'rally'];
const EXP = 40, CURRENCY = 30, BATTLES = 3;
const HEAT = BATTLES * config.fatigueBattle.value;
/** A three-battle hunt in no chapter (no fixed members); a sweep never plays its dummies. */
const sweepPack = {
  id: 'test_sweep', version: '0.1.7',
  characters: {}, skills: {}, augments: {}, scenes: {}, scripts: {}, chapters: {}, upgrades: [],
  enemies: { test_dummy: { id: 'test_dummy', name: '[시험 인형]', base: { hp: 1, atk: 1, def: 0, spd: 1, crit: 0, reflect: 0 }, pattern: ['e_bite'] } },
  runs: { [RUN]: { id: RUN, name: '[시험 소탕]', battles: [['test_dummy'], ['test_dummy'], ['test_dummy']], augmentChoices: 0, par: 4, rewards: { exp: EXP, currency: CURRENCY } } },
};

/** Opens the party screen headed for RUN and waits for it to take taps; `errors` collects the page's errors. */
async function openParty(page: Page): Promise<{ s: Screens; errors: string[] }> {
  const errors = await open(page, `scene=Party&run=${RUN}`);
  await expect.poll(async () => (await state(page)).party?.ready ?? false).toBe(true);
  return { s: await state(page), errors };
}

/** Waits for the open popup to be `kind` and at rest. */
async function popup(page: Page, kind: 'sweep' | 'sweepLocked'): Promise<Screens> {
  await expect.poll(async () => (await state(page)).party?.modal).toBe(kind);
  await page.waitForTimeout(400);
  return state(page);
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));
test.describe.configure({ timeout: 120_000 });

test('@sweep a hunt never won has no 소탕 button', async ({ page }) => {
  // Arrange
  await seedPack(page, sweepPack);
  await seed(page, seedSave({ party: PARTY }));

  // Act
  const { s, errors } = await openParty(page);

  // Assert
  expect(errors).toEqual([]);
  expect(s.party!.mode).toBe('sortie');
  expect(s.party!.sweep).toBeNull();
  expect((s.bounds ?? []).map(b => b.name)).not.toContain('button:sweep');
});

test('@sweep explains how to earn a missing rally medal', async ({ page }) => {
  await seedPack(page, sweepPack);
  await seed(page, seedSave({ party: PARTY, hunts: { [RUN]: { clears: 1, best: 6, medals: ['safe', 'swift'] } } }));
  const { s, errors } = await openParty(page);
  await tap(page, s.party!.sweep!.rect);
  const locked = await popup(page, 'sweepLocked');
  expect(texts(locked).join(' ')).toContain(`전원 협공 ${config.medalRallies.value}회`);
  expectInsideSafe(locked);
  await page.screenshot({ path: `${EVIDENCE}/sweep-rally.png` });
  expect(errors).toEqual([]);
});

test('@sweep a hunt won without every medal opens a popup that lists the medals it still lacks', async ({ page }) => {
  // Arrange: won twice, 속전속결 never earned.
  await seedPack(page, sweepPack);
  await seed(page, seedSave({ party: PARTY, hunts: { [RUN]: { clears: 2, best: 6, medals: ['safe', 'rally'] } } }));
  const { s: first, errors } = await openParty(page);
  let s = first;
  expect(s.party!.sweep).toMatchObject({ enabled: true, open: false });

  // Act
  await tap(page, s.party!.sweep!.rect);
  s = await popup(page, 'sweepLocked');

  // Assert
  expect(texts(s)).toEqual(expect.arrayContaining(['아직 소탕할 수 없어요', '무사 귀환', '속전속결', '총공세', '땄어요', '아직']));
  expect(texts(s).filter(t => t === '땄어요')).toHaveLength(2);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/sweep-locked.png` });
  // The back button closes it, as its 닫기 would; nothing was spent.
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await state(page)).party?.modal ?? null).toBeNull();
  expect((await saved(page)).hunts).toEqual({ [RUN]: { clears: 2, best: 6, medals: ['safe', 'rally'] } });
  expect(errors).toEqual([]);
});

test('@sweep 소탕 settles the hunt without its battles: exp, base currency and 히트, no affection or care, one more clear', async ({ page }) => {
  // Arrange: every medal in the record; 강태호 near overheat, one 케어 기회 left.
  await seedPack(page, sweepPack);
  await seed(page, seedSave({
    party: PARTY, currency: 5, careLeft: 1, fatigue: { taeho: config.overheatAt.value - 10, ijun: 0 },
    affection: { taeho: 3, ijun: 2 }, hunts: { [RUN]: { lost: 0, clears: 3, best: 3, medals: ALL } },
  }));
  const { s: first, errors } = await openParty(page);
  let s = first;
  expect(s.party!.sweep).toMatchObject({ enabled: true, open: true });
  await page.screenshot({ path: `${EVIDENCE}/sweep-party.png` });

  // Act: the popup, then its 소탕.
  await tap(page, s.party!.sweep!.rect);
  s = await popup(page, 'sweep');
  expect(s.party!.sweep!.warn).toBe('강태호가 과열돼요');
  expect(texts(s)).toEqual(expect.arrayContaining(['소탕할까요?', `+${EXP} EXP`, `+${CURRENCY}`, `+${HEAT}`, '강태호가 과열돼요']));
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/sweep-confirm.png` });
  await tap(page, s.party!.confirm!.rect);
  await arrive(page, 'Result');
  await expect.poll(async () => (await state(page)).result?.ready ?? false, { timeout: 30_000 }).toBe(true);
  s = await state(page);

  // Assert: the result.
  const r = s.result!;
  expect(r).toMatchObject({ outcome: 'won', sweep: true, title: '소탕 완료', currency: CURRENCY, record: { text: '클리어 4회 · 최고 3라운드', best: false } });
  expect(r.exp).toEqual({ taeho: EXP, ijun: EXP });
  expect(r.affection).toEqual({ taeho: 0, ijun: 0 });
  expect(r.medals).toEqual(ALL.map(id => ({ id, earned: true, fresh: false })));
  expect(r.fatigue.taeho).toMatchObject({ gain: 10, now: config.overheatAt.value, hot: true });
  expect(r.fatigue.ijun).toMatchObject({ gain: HEAT, now: HEAT, hot: false });
  expect(r.retry).toMatchObject({ label: '다시 소탕', to: 'Run', note: '강태호 과열 — 다음 소탕에서 빠집니다' });
  expect(texts(s)).toContain('소탕 완료');
  expect(texts(s)).not.toContain('MVP');
  expect(texts(s).some(t => t.startsWith('호감도'))).toBe(false);
  expect(texts(s)).not.toContain('NEW');
  // The lit medal plates carry no currency share (a played win's plate shows +n).
  expect(texts(s)).not.toContain(`+${Math.floor(CURRENCY * config.medalBonus.value)}`);
  // The save: paid, the clear counted, best and medals kept, no care refill, no affection, the party kept.
  await expect.poll(async () => (await saved(page)).hunts).toEqual({ [RUN]: { lost: 0, clears: 4, best: 3, medals: ALL } });
  const save = await saved(page);
  expect(save).toMatchObject({ currency: 5 + CURRENCY, careLeft: 1, party: PARTY, affection: { taeho: 3, ijun: 2 } });
  expect(save.fatigue).toMatchObject({ taeho: config.overheatAt.value, ijun: HEAT });
  expect('run' in save).toBe(false);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/sweep-result.png` });
  expect(errors).toEqual([]);
});

test('@sweep 다시 소탕 sweeps again at once with the party 다시 토벌 would take, leaving out the overheated', async ({ page }) => {
  // Arrange: every medal in the record; the first sweep overheats 강태호.
  await seedPack(page, sweepPack);
  await seed(page, seedSave({ party: PARTY, careLeft: 2, fatigue: { taeho: config.overheatAt.value - 10, ijun: 0 }, hunts: { [RUN]: { clears: 1, best: 4, medals: ALL } } }));
  const { s: first, errors } = await openParty(page);
  let s = first;
  await tap(page, s.party!.sweep!.rect);
  s = await popup(page, 'sweep');
  expect(s.party!.sweep!.warn).toBe('강태호가 과열돼요');
  await tap(page, s.party!.confirm!.rect);
  await expect.poll(async () => (await state(page)).result?.ready ?? false, { timeout: 30_000 }).toBe(true);
  s = await state(page);
  expect(s.result!.retry).toMatchObject({ label: '다시 소탕', to: 'Run', enabled: true, note: '강태호 과열 — 다음 소탕에서 빠집니다' });

  // Act
  await tap(page, s.result!.retry.rect);
  await expect.poll(async () => {
    const r = (await state(page)).result;
    return r?.ready && r.record?.text;
  }, { timeout: 30_000 }).toBe('클리어 3회 · 최고 4라운드');
  s = await state(page);

  // Assert: a second sweep, settled on the same screen, by 백이준 alone; the saved party is kept.
  expect(s.result).toMatchObject({ sweep: true, title: '소탕 완료' });
  expect(Object.keys(s.result!.fatigue)).toEqual(['ijun']);
  expect(s.result!.fatigue.ijun).toMatchObject({ gain: HEAT, now: 2 * HEAT });
  expect(s.result!.exp).toEqual({ ijun: EXP });
  const save = await saved(page);
  expect(save).toMatchObject({ careLeft: 2, party: PARTY, hunts: { [RUN]: { lost: 0, clears: 3, best: 4, medals: ALL } } });
  expect(save.fatigue).toMatchObject({ taeho: config.overheatAt.value, ijun: 2 * HEAT });
  expect(errors).toEqual([]);
});

test('@sweep 소탕 is off while a 고정 출격 member waits for 먼저 진정', async ({ page }) => {
  // Arrange: chapter 1's first hunt fixes 강태호 and 백이준; every medal in its record; 강태호 overheated.
  await seed(page, seedSave({
    party: PARTY, fatigue: { taeho: config.overheatAt.value }, seenScenes: ['prologue_world', 'ch1_intro'],
    hunts: { ch1_hunt1: { clears: 2, best: 8, medals: ALL } },
  }));
  const errors = await open(page, 'scene=Party&run=ch1_hunt1');
  await expect.poll(async () => (await state(page)).party?.ready ?? false).toBe(true);

  // Act
  const s = await state(page);

  // Assert
  expect(s.party!.cta.label).toBe('먼저 진정');
  expect(s.party!.sweep).toMatchObject({ enabled: false, open: true });
  expect(errors).toEqual([]);
});
