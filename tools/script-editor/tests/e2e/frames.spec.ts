// Frames: script md whose lines still to write carry ✎ (U+270E). The editor marks those rows, counts
// them, and the header's ✎N opens the next one with its direction selected, so typing replaces it.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const FIX = new URL('../fixtures/', import.meta.url).pathname;
const EVIDENCE = new URL('../../../../production/qa/evidence/script-editor/', import.meta.url).pathname;
mkdirSync(EVIDENCE, { recursive: true });

// shots a person looks at: a whole number of device pixels per CSS pixel
test.use({ deviceScaleFactor: 2 });

const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}${name}.png` });
const frames = (page: Page) => page.locator('.rows [data-frame]');
const next = (page: Page) => page.getByRole('button', { name: /^다음 쓸 줄로/ });
/** Start and end of the selection in the open edit box, and its length. */
const selection = (page: Page) => page.locator('.rows textarea').evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd, el.value.length]);

async function openFrame(page: Page) {
  await page.goto('./');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: '파일 열기' }).click()]);
  await fc.setFiles(`${FIX}frame.md`);
  await expect(page.locator('.rows .row').first()).toBeVisible();
}

test('marks the ✎ rows and options, but not [메모] or [효과음] notes', async ({ page }) => {
  await openFrame(page);
  await expect(frames(page)).toHaveCount(5);
  await expect(page.locator('.opt[data-frame]')).toHaveCount(1);
  await expect(page.locator('.row[data-kind=direction]').filter({ hasText: '✎' })).toHaveCount(2);
  await expect(page.locator('.row[data-kind=direction][data-frame]')).toHaveCount(0);
  await expect(page.locator('.row.frame').first()).toHaveCSS('box-shadow', /inset/);
  await expect(next(page)).toHaveText('✎5');
  await shot(page, 'frame-rows');
});

test('✎N opens the next ✎ line with its direction selected, and the count drops once it is written', async ({ page }) => {
  await openFrame(page);
  await next(page).click();
  const first = page.locator('.row[data-frame]').first();
  await expect(first.locator('textarea')).toBeFocused();
  await expect(first.locator('textarea')).toHaveValue('✎3 담당관의 시선이 무진의 손끝에 머문다.');
  const [start, end, len] = await selection(page);
  expect([start, end]).toEqual([0, len]);

  // typing replaces the direction; the next tap saves it and opens the next ✎ line
  await page.keyboard.type('무진의 손끝에 눈이 간다.');
  await next(page).click();
  await expect(page.locator('.row[data-kind=narration]').filter({ hasText: '무진의 손끝에 눈이 간다.' })).not.toHaveAttribute('data-frame');
  await expect(next(page)).toHaveText('✎4');
  const speech = page.locator('.row[data-kind=speech][data-frame]').first();
  await expect(speech.locator('textarea')).toBeFocused();
  await expect(speech.locator('textarea')).toHaveValue('✎1 아무 일이나 시켜 달라고 고집한다.');
  await shot(page, 'frame-next');

  // on through the player line to the choice option, which opens selected too
  await next(page).click();
  await expect(page.locator('.row[data-kind=player] textarea')).toBeFocused();
  await next(page).click();
  const option = page.locator('.opt[data-frame]');
  await expect(option.locator('textarea')).toBeFocused();
  const [os, oe, ol] = await selection(page);
  expect([os, oe]).toEqual([0, ol]);

  // past the last one (in the branch) it wraps to the first line still marked
  await next(page).click();
  await expect(page.locator('.branch .row[data-frame] textarea')).toBeFocused();
  await next(page).click();
  await expect(speech.locator('textarea')).toBeFocused();
  await expect(next(page)).toHaveText('✎4');
});

test('an option closed unwritten is passed by the next ✎N tap, not reopened', async ({ page }) => {
  // Arrange: narration, speech, player line, then the choice option opens
  await openFrame(page);
  for (let i = 0; i < 4; i++) await next(page).click();
  await expect(page.locator('.opt[data-frame] textarea')).toBeFocused();
  // Act: close it without writing (it still carries ✎), then tap ✎N again
  await page.locator('.bar h1').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.rows textarea')).toHaveCount(0);
  await next(page).click();
  // Assert: on to the branch line after it
  await expect(page.locator('.branch .row[data-frame] textarea')).toBeFocused();
  await expect(next(page)).toHaveText('✎5');
});

test('a row without ✎ still opens with the caret at the end', async ({ page }) => {
  await openFrame(page);
  await page.locator('.row[data-kind=speech]').filter({ hasText: '괜찮다니까.' }).locator('.text').click();
  const [start, end, len] = await selection(page);
  expect([start, end]).toEqual([len, len]);
});

test('the export check and the library count the ✎ lines left, and never block', async ({ page }) => {
  await openFrame(page);
  await next(page).click();
  await page.keyboard.type('무진의 손끝에 눈이 간다.');
  await page.locator('.bar h1').click();
  await page.keyboard.press('Escape');
  await expect(next(page)).toHaveText('✎4');

  await page.getByRole('button', { name: '내보내기' }).click();
  await expect(page.locator('[data-check=ok]')).toContainText('게임이 그대로 읽습니다. frame_test');
  await expect(page.locator('[data-check=frames]')).toHaveText('✎ 남은 줄 4개. 아직 쓰지 않은 줄이 있어도 올릴 수 있습니다.');
  await shot(page, 'frame-export');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: '내 대본으로' }).click();
  await expect(page.locator('.doc-list .frames')).toHaveText('✎ 4줄 남음');
  await shot(page, 'frame-library');
});

test('with every ✎ line written, the button and the notes go away', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: '붙여넣기' }).click();
  await page.getByLabel('대본 md').fill('# 한 줄 틀\n\n- 스크립트 ID: `one_frame`\n\n---\n\n✎ 한 줄 쓰기\n[장면 끝]\n');
  await page.getByRole('button', { name: '대본 만들기' }).click();
  await next(page).click();
  await page.keyboard.type('다 썼다.');
  await page.locator('.bar h1').click();
  await page.keyboard.press('Escape');
  await expect(next(page)).toHaveCount(0);
  await expect(frames(page)).toHaveCount(0);
  await page.getByRole('button', { name: '내보내기' }).click();
  await expect(page.locator('[data-check=ok]')).toBeVisible();
  await expect(page.locator('[data-check=frames]')).toHaveCount(0);
});
