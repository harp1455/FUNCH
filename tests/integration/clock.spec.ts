// Playwright: the season events' clock in the single-file build (src/platform/serverClock.ts,
// GameCtx.clock). The test seam window.__funchNow (src/env.d.ts) pins its time before the game
// starts and moves it while the game runs; without it the clock is the device's here, as the web
// build fetches nothing that carries a server Date, so nothing is stored for it either.
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { adult } from './game';

const build = (query: string): string => `${pathToFileURL(resolve('dist-single/index.html')).href}?${query}`;

/** Opens the build and steps it until the title is up (Boot has put the ctx in the registry). */
async function openToTitle(page: Page): Promise<void> {
  await adult(page);
  await page.goto(build('manual=1'));
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  await expect.poll(async () => {
    await page.evaluate(() => window.game!.step(1));
    return page.evaluate(() => window.game!.scene);
  }).toBe('Title');
}

/** What ctx.clock.now() reads. */
function clockNow(page: Page): Promise<number> {
  return page.evaluate(() => (window.__phaserGame!.registry.get('ctx') as { clock: { now(): number } }).clock.now());
}

test('@flow the time seam pins the event clock and moves it while the game runs', async ({ page }) => {
  // Arrange
  const pinned = Date.parse('2027-01-03T12:00:00+09:00');
  const later = Date.parse('2027-01-20T00:00:00+09:00');
  await page.addInitScript((t) => { window.__funchNow = () => t; }, pinned);
  await openToTitle(page);

  // Act
  const first = await clockNow(page);
  await page.evaluate((t) => { window.__funchNow = () => t; }, later);
  const moved = await clockNow(page);

  // Assert
  expect(first).toBe(pinned);
  expect(moved).toBe(later);
});

test('@flow without the seam the web build reads the device clock and stores nothing for it', async ({ page }) => {
  // Act
  await openToTitle(page);
  const [now, device] = [await clockNow(page), await page.evaluate(() => Date.now())];

  // Assert
  expect(Math.abs(now - device)).toBeLessThan(60_000);
  expect(await page.evaluate(() => localStorage.getItem('funch.clock'))).toBeNull();
});
