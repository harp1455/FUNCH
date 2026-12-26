// Playwright: the 19+ question (critique 45; src/core/adultCheck.ts, src/scenes/adultGate.ts).
// The first launch on a device asks before anything else and before anything is asked of a
// server; 예 is remembered, 아니요 says the game is not for them and leads back to the question.
// Every other spec starts past the question (game.ts open sets the seam window.__funchAdult);
// these open the build without it.
import { expect, test } from '@playwright/test';
import { EVIDENCE, arrive, bootCard, bootView, expectInsideSafe, open, state, tap, tapCard } from './game';
import { fetched, release, serve, TINY } from './contentServer';
import type { Screens } from './screens';

const ASK = 'FUNCH는 성인을 위한 게임입니다. 19세 이상입니까?';

test('@adult the first launch asks before the title; 예 goes on and is not asked again after a reload', async ({ page }) => {
  const errors = await open(page, 'seed=1', 1920, 1080, { adult: false });
  const card = await bootCard(page, 'adult', 'ask');
  expect(card).toMatchObject({ title: '성인 확인', body: ASK });
  expect(card.buttons.map(b => b.label)).toEqual(['아니요', '예']);
  expectInsideSafe(await state(page));
  await expect(page.locator('#boot-mark')).toBeHidden(); // the page's mark is not over the card
  await page.screenshot({ path: `${EVIDENCE}/adult-ask.png` });

  await tapCard(page, 'adult-yes');
  await arrive<Screens>(page, 'Title');
  expect(await bootView(page)).toBeNull();

  // Remembered on the device: a later load goes straight to the title. (Reloaded until it shows:
  // a reload in the very next moment can still read the old storage, see flow.spec.ts.)
  await expect.poll(async () => {
    await page.reload();
    await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
    await expect.poll(async () => (await bootView(page))?.step === 'adult' || (await state<Screens>(page)).title?.ready === true, { timeout: 10_000 }).toBe(true);
    return (await state<Screens>(page)).scene;
  }, { timeout: 20_000 }).toBe('Title');
  expect(errors).toEqual([]);
});

test('@adult 아니요 says the game is not for them, and 처음으로 leads back to the question', async ({ page }) => {
  const errors = await open(page, 'seed=1', 1920, 1080, { adult: false });
  await bootCard(page, 'adult', 'ask');
  await tapCard(page, 'adult-no');
  const refused = await bootCard(page, 'adult', 'refused');
  expect(refused.body).toBe('19세 미만은 이용할 수 없습니다.');
  expect(refused.buttons.map(b => b.label)).toEqual(['처음으로']);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/adult-refused.png` });
  expect((await state(page)).scene).toBe('Boot'); // the game does not start

  await tapCard(page, 'adult-back');
  expect((await bootCard(page, 'adult', 'ask')).body).toBe(ASK);
  // No is not remembered: a new load asks again.
  await page.reload();
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  await bootCard(page, 'adult', 'ask');
  expect(errors).toEqual([]);
});

test('@adult nothing is asked of the content server before 예', async ({ page }) => {
  await serve(page, release('1.0.2', { 'title_key.png': { data: TINY } }).files);
  const errors = await open(page, 'seed=1', 1920, 1080, { adult: false });
  await bootCard(page, 'adult', 'ask');
  await page.waitForTimeout(1500);
  expect(await fetched(page)).toEqual([]);
  await tapCard(page, 'adult-yes');
  // The first thing asked is the server's list, for the first-run screen.
  await bootCard(page, 'content', 'ask');
  expect(await fetched(page)).toEqual(['manifest.json']);
  expect(errors).toEqual([]);
});

test('@adult a double tap on 처음으로 does not answer 예 on the question it leads back to', async ({ page }) => {
  const errors = await open(page, 'seed=1', 1920, 1080, { adult: false });
  await bootCard(page, 'adult', 'ask');
  await tapCard(page, 'adult-no');
  const refused = await bootCard(page, 'adult', 'refused');
  const back = refused.buttons.find(b => b.name === 'adult-back')!;
  // 처음으로 sits where 예 is drawn on the question; the second tap lands there a few frames later.
  await tap(page, back.rect);
  await page.waitForTimeout(90);
  await tap(page, back.rect);
  await page.waitForTimeout(800);
  const b = await bootView(page);
  expect(b).toMatchObject({ step: 'adult', phase: 'ask' });
  expect((await state(page)).scene).toBe('Boot');
  expect(errors).toEqual([]);
});
