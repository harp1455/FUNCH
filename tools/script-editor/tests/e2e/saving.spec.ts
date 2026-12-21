// GPT review round 2 (2026-12-21): saving while a write fails (E-07) and while a line is typed (E-08).
import { expect, test, type Page } from '@playwright/test';

const FIX = new URL('../fixtures/', import.meta.url).pathname;

/** The text of every doc in IndexedDB, read straight from the page (no reload, no blur). */
const storedMd = (page: Page) => page.evaluate(() => new Promise<string>((ok, fail) => {
  const r = indexedDB.open('funch-script-editor');
  r.onerror = () => fail(r.error);
  r.onsuccess = () => {
    const g = r.result.transaction('docs').objectStore('docs').getAll();
    g.onerror = () => fail(g.error);
    g.onsuccess = () => { ok((g.result as { md: string }[]).map(d => d.md).join('\n')); r.result.close(); };
  };
}));

async function openFixture(page: Page, name: string) {
  await page.goto('./');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: '파일 열기' }).click()]);
  await fc.setFiles(`${FIX}${name}.md`);
  await expect(page.locator('.rows .row').first()).toBeVisible();
}

/** Taps the row holding `from`, replaces its text, and leaves the box (blur). */
async function editRow(page: Page, from: string, to: string) {
  const id = await page.locator('.row[data-kind=speech]').filter({ hasText: from }).getAttribute('data-id');
  const row = page.locator(`.row[data-id="${id}"]`);
  await row.locator('.text').click();
  await row.locator('textarea').fill(to);
  await page.locator('.bar h1').click();
  await page.keyboard.press('Escape');
}

test('a write that failed before the editor closed does not undo what was written after reopening (review E-07)', async ({ page }) => {
  // doc writes fail while __failUnless is set, except writes that hold that text: so the store is
  // down for the first editor's text and up for the reopened editor's, in a fixed order
  await page.addInitScript(() => {
    const w = window as unknown as { __failUnless: string | null };
    w.__failUnless = null;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      const md = (value as { md?: unknown } | null)?.md;
      if (w.__failUnless !== null && this.name === 'docs' && !(typeof md === 'string' && md.includes(w.__failUnless))) {
        throw new DOMException('disk full', 'UnknownError');
      }
      return put.call(this, value, key);
    };
  });
  await openFixture(page, 'ch1-01');
  await page.evaluate(() => { (window as unknown as { __failUnless: string }).__failUnless = '셋째 고침'; });

  await editRow(page, '강태호. 여기 제일 오래 있었어.', '첫째 고침.');
  await page.waitForTimeout(800); // the autosave fails
  await page.getByRole('button', { name: '내 대본으로' }).click(); // and fails again on the way out
  await page.locator('.doc-list a').first().click();
  await expect(page.locator('.rows .row').first()).toBeVisible();

  await editRow(page, '앉을 데는 없으니까 서서 들어.', '셋째 고침.');
  await page.waitForTimeout(800); // this write lands
  await page.evaluate(() => { (window as unknown as { __failUnless: null }).__failUnless = null; });
  await page.waitForTimeout(3500); // past the first editor's retry

  const md = await storedMd(page);
  expect(md).toContain('셋째 고침.');
  expect(md).toContain('첫째 고침.');
});

test('the line being typed is saved before it is finished (review E-08)', async ({ page }) => {
  await openFixture(page, 'ch1-01');
  const id = await page.locator('.row[data-kind=speech]').filter({ hasText: '강태호. 여기 제일 오래 있었어.' }).getAttribute('data-id');
  const row = page.locator(`.row[data-id="${id}"]`);
  await row.locator('.text').click();
  const box = row.locator('textarea');
  await box.fill('아직 쓰는 중인 줄');
  await page.waitForTimeout(1200);
  await expect(box).toBeFocused(); // still typing: no Enter, no blur
  expect(await storedMd(page)).toContain('**태호:** 아직 쓰는 중인 줄');
});
