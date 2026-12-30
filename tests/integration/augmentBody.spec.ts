// Playwright: whose body a hunt's augments change (통합 할 일 12; spec 2026-12-30-augment-body-design).
// The run's first pick asks 「누구의 몸에」 with a button per party member (the first lit, each one's
// 히트 under it); a tap chooses and is saved at once; the first card fixes him for the run; the hub's
// augment caption, the later picks and the result ("이번 토벌에서 ○○가 얻은 몸") name him, and his
// result row carries the 히트 the body change left.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, build, expectInsideSafe, open, seed, seedSave, state as stateOf, tap } from './game';
import { autoToEnd, passGreeting, playToResult, settle, type HuntDef } from './play';
import type { Screen, Screens } from './screens';

/** A save past the opening story and the first chapter scene, so the title goes on to the greeting. */
const PAST_OPENING = ['prologue_world', 'ch1_intro'];
const RUN = 'ch1_hunt1';
const HUNT = (JSON.parse(readFileSync(resolve('data/base/runs.json'), 'utf8')) as Record<string, HuntDef>)[RUN];
const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<'augmentHeat', { value: number }>;
const HEAT = config.augmentHeat.value;

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
/** The texts on screen (uiBounds keeps each one's first 16 characters). */
const texts = (s: Screens): string[] => (s.bounds ?? []).filter(b => b.name.startsWith('text:')).map(b => b.name.slice(5));
/** The run the save keeps right now (Progress.run.rs), as written. */
const keptRun = (page: Page): Promise<{ bodyOf?: string; augments: string[] } | null> =>
  page.evaluate(() => (JSON.parse(localStorage.getItem('funch.save') ?? '{}') as { run?: { rs: { bodyOf?: string; augments: string[] } } }).run?.rs ?? null);

/** Taps the selected-to-be card `i` of the pick that is up, then 획득, and waits for the hub. */
async function takeCard(page: Page, i: number): Promise<Screens> {
  const a = (await state(page)).augment!;
  await tap(page, a.cards[i]);
  await expect.poll(async () => (await state(page)).augment!.selected).toBe(a.candidates[i]);
  await tap(page, (await state(page)).augment!.cta.rect);
  return arrive(page, 'Run');
}

/** A new launch (the page loaded again) through the title and the greeting to the lobby. */
async function relaunch(page: Page): Promise<Screens> {
  await page.goto(build());
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  const s = await arrive(page, 'Title');
  await tap(page, s.title!.targets.start);
  await passGreeting(page);
  return arrive(page, 'Lobby');
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));
// The first check plays a whole hunt; the second launches the game twice.
test.describe.configure({ timeout: 240_000 });

test('@body the first pick asks whose body, the first card fixes him, and the hub, later picks and result name him', async ({ page }) => {
  // Arrange: chapter 1's fixed pair, 태호 a little warm already, 이준 more.
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'], fatigue: { taeho: 12, ijun: 30 } }));
  const errors = await open(page, `scene=Run&run=${RUN}&seed=1`);

  // Act 1: the opening pick.
  let s = await arrive(page, 'Augment');

  // Assert 1: a button per member, the first lit, each one's 히트 under it, the rule in the note.
  expect(s.augment!.over).toBeNull();
  expect(s.augment!.body).toMatchObject({ chars: ['taeho', 'ijun'], chosen: 'taeho', locked: false, subs: ['히트 12', '히트 30'], lit: [true, false] });
  expect(texts(s)).toContain('누구의 몸에');
  expect((s.bounds ?? []).some(b => b.name === 'button:body-ijun')).toBe(true);
  expect(s.augment!.note).toBe(`효과는 모두에게, 몸 변화는 고른 동료에게 · 증강마다 히트 +${HEAT}`);
  expectInsideSafe(s);

  // Act 2: 이준 instead, saved at once.
  await tap(page, s.augment!.body!.chips[1]);
  await expect.poll(async () => (await state(page)).augment!.body!.chosen).toBe('ijun');
  expect((await state(page)).augment!.body!.lit).toEqual([false, true]);
  await expect.poll(async () => (await keptRun(page))?.bodyOf).toBe('ijun');
  await tap(page, (await state(page)).augment!.cards[1]);
  await page.waitForTimeout(400); // the lift has settled
  await page.screenshot({ path: `${EVIDENCE}/augment-body-pick.png` });
  await tap(page, (await state(page)).augment!.cta.rect);
  s = await arrive(page, 'Run');

  // Assert 2: the first card fixed him; the hub's augment caption names his body.
  expect(s.run!.body).toBe('ijun');
  expect(s.run!.augments).toHaveLength(1);
  expect(texts(s).some(t => t.startsWith('백이준의 몸 · 이번 토벌의'))).toBe(true);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/augment-body-hub.png` });

  // Act 3: the first battle, then the next pick over it.
  await tap(page, s.run!.cta.rect);
  await arrive(page, 'Battle');
  await autoToEnd(page);
  s = await arrive(page, 'Augment');

  // Assert 3: he alone, fixed (a tag, no button), with how many he holds; the note names him.
  expect(s.augment!.over).toBe('Battle');
  expect(s.augment!.body).toMatchObject({ chars: ['ijun'], chosen: 'ijun', locked: true, subs: ['지금까지 1개'], lit: [true] });
  expect(s.augment!.body!.chips).toHaveLength(1);
  expect(texts(s)).toContain('백이준');
  expect((s.bounds ?? []).some(b => b.name === 'button:body-ijun')).toBe(false);
  expect(s.augment!.note).toBe(`효과는 모두에게, 몸 변화는 백이준에게 · 증강마다 히트 +${HEAT}`);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/augment-body-locked.png` });
  s = await takeCard(page, 0);
  expect(s.run!.body).toBe('ijun');
  expect((await keptRun(page))?.bodyOf).toBe('ijun');

  // Act 4: the rest of the hunt.
  await playToResult(page, HUNT);
  s = await arrive(page, 'Result');

  // Assert 4: 「이번 토벌에서 백이준이 얻은 몸」 with the three augments; his 히트 rose by what the
  // battles left him and the body change's on top (under the cap from 30). That the others get none of
  // the body change's is checked on the lost run below (태호 +8, his battle's alone).
  const r = s.result!;
  expect(r.outcome).toBe('won');
  expect(r.body).toMatchObject({ char: 'ijun', heat: 3 * HEAT });
  expect(r.body!.augments).toHaveLength(3);
  expect(r.body!.battles).toBeGreaterThan(0);
  expect(r.fatigue.ijun.gain).toBe(Math.min(100 - 30, r.body!.battles + 3 * HEAT));
  expect(texts(s)).toContain('이번 토벌에서 백이준이 얻은 몸'.slice(0, 16));
  expectInsideSafe(s);
  await settle(page);
  await page.screenshot({ path: `${EVIDENCE}/augment-body-result.png` });
  expect(errors).toEqual([]);
});

test('@body a companion chosen before the first card is still chosen when the hunt goes on at the next launch', async ({ page }) => {
  // Arrange: the opening pick with 이준 chosen, then the app closed.
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  await open(page, `scene=Run&run=${RUN}&seed=1`);
  let s = await arrive(page, 'Augment');
  await tap(page, s.augment!.body!.chips[1]);
  await expect.poll(async () => (await keptRun(page))?.bodyOf).toBe('ijun');

  // Act: a new launch, 이어 하기 on the left-run card.
  await relaunch(page);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('resume');
  await settle(page);
  await tap(page, (await state(page)).lobby!.resume!.go.rect);
  s = await arrive(page, 'Augment');

  // Assert: still the opening pick, 이준 still chosen and not yet fixed; the first card fixes him.
  expect(s.augment!.body).toMatchObject({ chars: ['taeho', 'ijun'], chosen: 'ijun', locked: false, lit: [false, true] });
  s = await takeCard(page, 0);
  expect(s.run!.body).toBe('ijun');
});

/** Opens the result of a finished run `rs` of RUN (a session put in place of the one a hunt leaves) from the lobby. */
async function resultOf(page: Page, rs: Record<string, unknown>): Promise<Screens> {
  await arrive(page, 'Lobby');
  await page.evaluate(run => {
    const g = window.__phaserGame!;
    g.registry.set('run', { rs: run, auto: false, fast: false, dealt: {} });
    g.scene.getScenes(true)[0].scene.start('Result');
  }, rs);
  return arrive(page, 'Result');
}

/** A run of RUN lost in its second battle with five augments on 이준's body, each member with one battle's 히트. */
const lostRun = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  runId: RUN, index: 1, augments: ['arm_up', 'chest_up', 'calf_up', 'abs_up', 'waist_up'], mods: {}, offer: [], party: ['taeho', 'ijun'],
  partyHp: { taeho: 0, ijun: 0 }, partyUlt: {}, fatigue: { taeho: 8, ijun: 8 }, fought: 1, status: 'lost', bodyOf: 'ijun', ...over,
});

test('@body a lost run\'s result names the body past three augments with "+n", a forfeit\'s does not', async ({ page }) => {
  // Arrange
  await seed(page, seedSave({ seenScenes: PAST_OPENING, party: ['taeho', 'ijun'] }));
  const errors = await open(page, 'scene=Lobby');

  // Act: a run lost after a battle, five augments on 이준.
  let s = await resultOf(page, lostRun());

  // Assert: the plate with three pictures and "+2"; his row carries the battle's 히트 and five augments'.
  expect(s.result!.outcome).toBe('lost');
  expect(s.result!.body).toMatchObject({ char: 'ijun', heat: 5 * HEAT });
  expect(s.result!.body!.augments).toHaveLength(5);
  expect(texts(s)).toContain('+2');
  expect(s.result!.fatigue.ijun.gain).toBe(8 + 5 * HEAT);
  expect(s.result!.fatigue.taeho.gain).toBe(8);
  expectInsideSafe(s);
  await settle(page);
  await page.screenshot({ path: `${EVIDENCE}/augment-body-result-lost.png` });

  // Act: a run given up before its first battle, one augment taken.
  await page.goto(build('scene=Lobby'));
  s = await resultOf(page, lostRun({ index: 0, augments: ['arm_up'], fatigue: {}, fought: 0, partyHp: {} }));

  // Assert: nothing paid, no plate.
  expect(s.result!.forfeit).toBe(true);
  expect(s.result!.body).toBeNull();
  expect(s.result!.fatigue.ijun.gain).toBe(0);
  expect(errors).toEqual([]);
});
