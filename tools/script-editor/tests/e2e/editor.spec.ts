import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { mkdirSync } from 'node:fs';

const FIX = new URL('../fixtures/', import.meta.url).pathname;
const EVIDENCE = new URL('../../../../production/qa/evidence/script-editor/', import.meta.url).pathname;
mkdirSync(EVIDENCE, { recursive: true });

async function openFixture(page: Page, name: string) {
  await page.goto('./');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: '파일 열기' }).click()]);
  await fc.setFiles(`${FIX}${name}.md`);
  await expect(page.locator('.rows .row').first()).toBeVisible();
}

async function exportMd(page: Page): Promise<string> {
  await page.getByRole('button', { name: '내보내기' }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '내려받기' }).first().click()]);
  const path = await dl.path();
  await page.keyboard.press('Escape');
  return readFileSync(path!, 'utf8');
}

async function longPress(page: Page, sel: ReturnType<Page['locator']>) {
  await sel.scrollIntoViewIfNeeded();
  const box = (await sel.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(14, box.height / 2));
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
}

const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}${name}.png` });

// Each test gets a fresh browser context, so IndexedDB starts empty.
test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

test('import and export round trip keeps the file byte for byte', async ({ page }) => {
  await openFixture(page, 'ch1-01');
  expect(await page.locator('.rows [data-kind]').count()).toBeGreaterThan(40);
  await shot(page, 'editor-light');
  expect(await exportMd(page)).toBe(readFileSync(`${FIX}ch1-01.md`, 'utf8'));
});

test('edit a line and it is still there after reload', async ({ page }) => {
  await openFixture(page, 'ch1-01');
  const id = await page.locator('.row[data-kind=speech]').filter({ hasText: '강태호. 여기 제일 오래 있었어.' }).getAttribute('data-id');
  const row = page.locator(`.row[data-id="${id}"]`);
  await row.locator('.text').click();
  const box = row.locator('textarea');
  await expect(box).toBeFocused();
  await box.fill('강태호다. 여기 제일 오래 있었지.');
  await page.locator('.bar h1').click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.locator('.row[data-kind=speech]').filter({ hasText: '강태호다. 여기 제일 오래 있었지.' })).toHaveCount(1);
});

test('typing survives an autosave of an earlier edit', async ({ page }) => {
  await openFixture(page, 'ch1-01');
  const ids = await page.locator('.row[data-kind=narration]').evaluateAll(els => els.slice(0, 2).map(e => e.getAttribute('data-id')));
  const first = page.locator(`.row[data-id="${ids[0]}"]`);
  await first.locator('.text').click();
  await first.locator('textarea').fill('바뀐 첫 지문.');
  const second = page.locator(`.row[data-id="${ids[1]}"]`);
  await second.locator('.text').click();
  const box = second.locator('textarea');
  await page.keyboard.press('End');
  await page.keyboard.type('가나다라마바', { delay: 300 });
  await expect(box).toHaveValue(/가나다라마바$/);
  expect(await box.evaluate((el: HTMLTextAreaElement) => el.selectionStart === el.value.length)).toBe(true);
});

test('enter makes the next line with the same speaker', async ({ page }) => {
  await openFixture(page, 'ch1-01');
  const id = await page.locator('.row[data-kind=speech]').filter({ hasText: '……누구.' }).getAttribute('data-id');
  const row = page.locator(`.row[data-id="${id}"]`);
  await row.locator('.text').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  const next = row.locator('xpath=following-sibling::*[1]');
  await expect(next.locator('textarea')).toBeFocused();
  await expect(next.locator('.tag')).toHaveText('???');
  await page.keyboard.type('새로 쓴 대사');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // an empty new line goes away
  await expect(page.locator('.row[data-kind=speech]').filter({ hasText: '새로 쓴 대사' })).toHaveCount(1);
  await expect(page.locator('.row textarea')).toHaveCount(0);
  await shot(page, 'editor-enter');
});

test('a line over 120 characters shows a red count', async ({ page }) => {
  await openFixture(page, 'ch1-04');
  const id = await page.locator('.row[data-kind=narration]').first().getAttribute('data-id');
  const row = page.locator(`.row[data-id="${id}"]`);
  await row.locator('.text').click();
  await row.locator('textarea').fill('가'.repeat(121));
  await page.locator('.bar h1').click();
  await page.keyboard.press('Escape');
  await expect(row.locator('.count')).toHaveClass(/over/);
  await expect(row.locator('.count')).toHaveText('121');
});

test('deleting a line in one branch leaves the other branch alone', async ({ page }) => {
  await openFixture(page, 'ch1-01');
  const firstBranchRow = page.locator('.choice').first().locator('.branch').first().locator('.row').first();
  await expect(firstBranchRow).toContainText('원래는 아니지.');
  await longPress(page, firstBranchRow);
  await expect(firstBranchRow).toHaveClass(/sel/);
  await shot(page, 'editor-selected');
  await page.locator('.tool', { hasText: '삭제' }).click();
  const md = await exportMd(page);
  expect(md).not.toContain('원래는 아니지.');
  expect(md).toContain('**(1 선택)**\n**오 지부장:** 자네 하나야. 축하해. 수석 담당관이네.');
  expect(md).toContain('**(2 선택)**\n**오 지부장:** 오, 기합 좋고. 그 기합 석 달만 가면 내가 밥 산다.\n\n**오 지부장:** 전임자는 두 달 갔거든.');
});

test('paste import opens the pasted script', async ({ page }) => {
  await page.getByRole('button', { name: '붙여넣기' }).click();
  await page.getByLabel('대본 md').fill(readFileSync(`${FIX}ch1-04.md`, 'utf8'));
  await page.getByRole('button', { name: '대본 만들기' }).click();
  await expect(page.locator('.bar h1')).toHaveText('챕터 1 · 장면 4 「첫 과열」 대본 초안');
  await page.getByRole('button', { name: '내 대본으로' }).click();
  await expect(page.locator('.doc-list li')).toHaveCount(1);
  await shot(page, 'library');
});

test('two scripts in one file get tabs', async ({ page }) => {
  await openFixture(page, 'ch1-02');
  await page.getByRole('tab', { name: 'ch1_dispatch_after' }).click();
  await expect(page.locator('.rows .row').first()).toContainText('헬스장 앞, 밤');
});

test('export sheet lists game warnings', async ({ page }) => {
  await openFixture(page, 'ch1-01');
  await page.getByRole('button', { name: '내보내기' }).click();
  await expect(page.locator('.sheet')).toContainText('그림 키 없는 배경');
  await expect(page.locator('[data-check=ok]')).toContainText('게임이 그대로 읽습니다. ch1_intro');
  await shot(page, 'export-sheet');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '내려받기' }).nth(1).click()]);
  const json = JSON.parse(readFileSync((await dl.path())!, 'utf8'));
  expect(Object.keys(json)).toEqual(['ch1_intro']);
  expect(json.ch1_intro.length).toBeGreaterThan(40);
  expect(json.ch1_intro.some((l: { goto?: number }) => l.goto !== undefined)).toBe(true);
});

test('game check names the line the game stops on and jumps to it', async ({ page }) => {
  const md = readFileSync(`${FIX}ch1-01.md`, 'utf8').replace('**태호:** 그러니까 짐은 천천히 풀어.', '**태호:** 그러니까 짐은 천천히 풀어.\n- 메모: 여기 표정 바꾸기');
  await page.getByRole('button', { name: '붙여넣기' }).click();
  await page.getByLabel('대본 md').fill(md);
  await page.getByRole('button', { name: '대본 만들기' }).click();
  await page.getByRole('button', { name: '내보내기' }).click();
  const bad = page.locator('[data-check=bad]');
  await expect(bad).toContainText('메모 줄');
  await expect(bad.locator('.check-line')).toHaveText('- 메모: 여기 표정 바꾸기');
  await shot(page, 'export-game-check');
  await bad.getByRole('button', { name: '그 줄로 가기' }).click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  const row = page.locator('.row.sel');
  await expect(row).toContainText('메모: 여기 표정 바꾸기');
  await expect(row).toBeInViewport();
});

test('a paste that starts with a line break keeps every pasted line (review E-02)', async ({ page }) => {
  await openFixture(page, 'ch1-01');
  const id = await page.locator('.row[data-kind=narration]').first().getAttribute('data-id');
  const row = page.locator(`.row[data-id="${id}"]`);
  await row.locator('.text').click();
  await row.locator('textarea').fill('\n둘\n셋');
  await expect(page.locator('.row[data-kind=narration] .text').filter({ hasText: /^둘$/ })).toHaveCount(1);
  await expect(page.locator('.row[data-kind=narration] .text').filter({ hasText: /^셋$/ })).toHaveCount(1);
});

test('preview from a selected line starts on that line (review E-06)', async ({ page }) => {
  await openFixture(page, 'ch1-01');
  const target = page.locator('.row[data-kind=speech]').filter({ hasText: '그러니까 짐은 천천히 풀어.' });
  await longPress(page, target);
  await page.getByRole('button', { name: '여기서 보기' }).click();
  await expect(page.locator('.play .dlg .say')).toHaveText('그러니까 짐은 천천히 풀어.');
});
