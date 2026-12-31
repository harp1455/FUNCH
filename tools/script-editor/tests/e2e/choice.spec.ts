// Writing a choice on the phone (user report 2026-12-21: editing choices did not work). A new
// choice starts with two empty options; an empty option drew as a box with no height, so the second
// one could not be tapped, and Enter in an option did not go on to the next one.
import { expect, test, type Page } from '@playwright/test';

const EVIDENCE = new URL('../../../../production/qa/evidence/script-editor/', import.meta.url).pathname;

/** The text of every doc in IndexedDB, read straight from the page. */
const storedMd = (page: Page) => page.evaluate(() => new Promise<string>((ok, fail) => {
  const r = indexedDB.open('funch-script-editor');
  r.onerror = () => fail(r.error);
  r.onsuccess = () => {
    const g = r.result.transaction('docs').objectStore('docs').getAll();
    g.onerror = () => fail(g.error);
    g.onsuccess = () => { ok((g.result as { md: string }[]).map(d => d.md).join('\n')); r.result.close(); };
  };
}));

async function newChoice(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: '새 대본' }).click();
  await page.locator('.tool', { hasText: '지문' }).click();
  await page.keyboard.type('앞 줄.');
  await page.keyboard.press('Enter');
  await page.locator('.tool', { hasText: '선택지' }).click();
  await expect(page.getByRole('textbox', { name: '선택지 1 고치기' })).toBeFocused();
}

test('Enter in an option goes on to the next option, and the last one on to the first branch', async ({ page }) => {
  // since 2026-12-31 (spec 2026-12-31-script-editor-polish §4.1) the last option's Enter opens option 1's
  // branch while every branch is empty, instead of ending the choice
  await newChoice(page);
  await page.keyboard.type('가를 고른다');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: '선택지 2 고치기' })).toBeFocused();
  await page.keyboard.type('나를 고른다');
  await page.keyboard.press('Enter');
  await expect(page.locator('.choice .opt textarea')).toHaveCount(0);
  await expect(page.locator('.choice .branch').first().locator('.row.editing textarea')).toBeFocused();
  await page.waitForTimeout(800);
  const md = await storedMd(page);
  expect(md).toContain('> 1. 가를 고른다');
  expect(md).toContain('> 2. 나를 고른다');
});

test('an empty option can be tapped and written', async ({ page }) => {
  await newChoice(page);
  await page.getByRole('textbox', { name: '선택지 1 고치기' }).evaluate(e => (e as HTMLTextAreaElement).blur());
  await expect(page.locator('.choice textarea')).toHaveCount(0);
  const second = page.locator('.choice .opt').nth(1).locator('.text');
  expect((await second.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(24);
  await page.screenshot({ path: `${EVIDENCE}2026-12-21-choice-empty-options.jpg`, type: 'jpeg', quality: 80 });
  await second.tap();
  await expect(page.getByRole('textbox', { name: '선택지 2 고치기' })).toBeFocused();
  await page.keyboard.type('둘째');
  await page.getByRole('textbox', { name: '선택지 2 고치기' }).evaluate(e => (e as HTMLTextAreaElement).blur());
  // the number beside an option opens it too
  await page.locator('.choice .opt').nth(0).locator('.opt-n').tap();
  await expect(page.getByRole('textbox', { name: '선택지 1 고치기' })).toBeFocused();
  await page.keyboard.type('첫째');
  await page.getByRole('textbox', { name: '선택지 1 고치기' }).evaluate(e => (e as HTMLTextAreaElement).blur());
  await page.waitForTimeout(800);
  const md = await storedMd(page);
  expect(md).toContain('> 1. 첫째');
  expect(md).toContain('> 2. 둘째');
});

test('an option added from the choice sheet can be tapped', async ({ page }) => {
  await newChoice(page);
  await page.keyboard.type('하나');
  await page.keyboard.press('Enter');
  await page.keyboard.type('둘');
  await page.keyboard.press('Enter');
  await page.locator('.choice-head').tap();
  await page.getByRole('dialog').getByRole('button', { name: '선택지 하나 더' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.choice .opt')).toHaveCount(3);
  await page.locator('.choice .opt').nth(2).locator('.text').tap();
  await expect(page.getByRole('textbox', { name: '선택지 3 고치기' })).toBeFocused();
});

test('tapping the choice title opens the choice sheet and it stays open', async ({ page }) => {
  // the sheet opened on the finger lifting, and the tap's click then landed on the sheet's dimmed
  // backdrop and closed it at once
  await newChoice(page);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.locator('.choice-head').tap();
  await page.waitForTimeout(500);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: '선택지 하나 더' })).toBeVisible();
});
