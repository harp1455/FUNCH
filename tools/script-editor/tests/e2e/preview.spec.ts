import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const FIX = new URL('../fixtures/', import.meta.url).pathname;
const EVIDENCE = new URL('../../../../production/qa/evidence/script-editor/', import.meta.url).pathname;
mkdirSync(EVIDENCE, { recursive: true });

test('preview reads lines and follows the picked branch', async ({ page }) => {
  await page.goto('./');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: '파일 열기' }).click()]);
  await fc.setFiles(`${FIX}ch1-01.md`);
  await page.getByRole('button', { name: '미리보기' }).click();
  await expect(page.locator('.dlg')).toContainText('합격 통지서에는');
  await expect(page.locator('.stage')).toContainText('배경: 낡은 3층 건물 앞, 낮');
  for (let i = 0; i < 30 && (await page.locator('.dlg .choices').count()) === 0; i++) await page.locator('.dlg').click();
  await page.screenshot({ path: `${EVIDENCE}preview-choice.png` });
  await page.locator('.dlg .choices button').nth(1).click();
  await expect(page.locator('.dlg')).toContainText('오, 기합 좋고.');
  await expect(page.locator('.dlg .who')).toHaveText('오 지부장');
  await page.getByRole('button', { name: '한 줄 뒤로' }).click();
  await expect(page.locator('.dlg .choices')).toBeVisible();
});
