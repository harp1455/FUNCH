// Writing on the phone (spec docs/superpowers/specs/2026-12-31-script-editor-polish-design.md): picking
// directive values (§2), deleting lines (§3), and writing a choice's branches (§4). A stand-in server
// answers the app with the Worker's routes, so these runs never leave the machine.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const EVIDENCE = new URL('../../../../production/qa/evidence/script-editor/', import.meta.url).pathname;
mkdirSync(EVIDENCE, { recursive: true });
const URL_ = 'https://scripts.test';
const KEY = 'k'.repeat(40);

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

/** The md once the autosave has written it: polls until `has` is in it. */
async function mdWith(page: Page, has: string): Promise<string> {
  await expect.poll(() => storedMd(page), { timeout: 5000 }).toContain(has);
  return storedMd(page);
}

/** A stand-in server: no scripts, these picture and sound names on GET /assets. */
async function serve(page: Page, assets: { art: string[]; sound: string[] }) {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS' };
  await page.route(`${URL_}/**`, async route => {
    const req = route.request();
    const json = (status: number, body: unknown) => route.fulfill({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (req.headers().authorization !== `Bearer ${KEY}`) return json(401, { error: 'key' });
    const path = new URL(req.url()).pathname;
    if (path === '/assets') return json(200, assets);
    if (path === '/scripts') return json(200, { scripts: [] });
    if (path === '/publish') return json(200, { run: null });
    return json(404, { error: 'missing' });
  });
  await page.goto('./#/settings');
  await page.getByLabel('서버 주소').fill('scripts.test');
  await page.getByLabel('편집 열쇠').fill(KEY);
  await page.getByRole('button', { name: /^(다시 )?연결하기$|^다시 연결$/ }).click();
  await expect(page.locator('.srv-set [role=status]')).toContainText('연결했습니다');
}

/** A new script with one narration line written. */
async function newDoc(page: Page, first = '앞 줄.') {
  await page.goto('./');
  await page.getByRole('button', { name: '새 대본' }).click();
  await page.locator('.tool', { hasText: '지문' }).click();
  await page.keyboard.type(first);
  await page.getByRole('textbox', { name: '줄 고치기' }).evaluate(e => (e as HTMLTextAreaElement).blur());
  await expect(page.locator('.rows textarea')).toHaveCount(0);
}

/** Opens `md` as a file, the way 파일 열기 does. */
async function openMd(page: Page, md: string) {
  await page.goto('./');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: '파일 열기' }).click()]);
  await fc.setFiles({ name: 't.md', mimeType: 'text/markdown', buffer: Buffer.from(md) });
  await expect(page.locator('.rows .row').first()).toBeVisible();
}

const tool = (page: Page, name: string) => page.locator('.tool', { hasText: name });
const sheet = (page: Page) => page.getByRole('dialog');
const row = (page: Page, text: string) => page.locator('.rows .row', { hasText: text });
const box = (page: Page) => page.getByRole('textbox', { name: '줄 고치기' });

async function longPress(page: Page, sel: Locator) {
  await sel.scrollIntoViewIfNeeded();
  const b = (await sel.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + Math.min(14, b.height / 2));
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
}

const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}${name}.png` });

test.describe('picking directive values (§2)', () => {
  test('지시 › CG lists the server CGs, and a pick puts the line in after the last one written', async ({ page }) => {
    await serve(page, { art: ['bg_office_day', 'cg_taeho_gym_01', 'cg_taeho_gym_02'], sound: ['sfx_door', 'bgm_story'] });
    await newDoc(page);
    await tool(page, '지시').click();
    await expect(sheet(page).getByRole('button', { name: /효과음/ })).toBeVisible();
    await shot(page, '2026-12-31-directive-kinds');
    await sheet(page).getByRole('button', { name: /^CG/ }).click();
    await expect(sheet(page).getByRole('heading', { name: '서버의 CG' })).toBeVisible();
    // a phone keyboard leaves names as typed: no capital first letter
    await expect(sheet(page).getByLabel('지시문 글')).toHaveAttribute('autocapitalize', 'off');
    await expect(sheet(page)).toContainText('서버의 그림 3개, 소리 2개');
    await shot(page, '2026-12-31-directive-cg-picker');
    await sheet(page).getByRole('button', { name: 'cg_taeho_gym_02' }).click();
    await expect(sheet(page)).toHaveCount(0);
    // the next line goes after the picked one
    await tool(page, '지문').click();
    await page.keyboard.type('뒷 줄.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    expect(await mdWith(page, '뒷 줄.')).toContain('앞 줄.\n\n[CG: cg_taeho_gym_02]\n\n뒷 줄.');
  });

  test('a 효과음 row opens its picker on a tap, and a pick changes the name and keeps the note', async ({ page }) => {
    await newDoc(page);
    await tool(page, '지시').click();
    await sheet(page).getByRole('button', { name: /^효과음/ }).click();
    await sheet(page).getByLabel('지시문 글').fill('sfx_door 문 여는 소리');
    await sheet(page).getByRole('button', { name: '넣기' }).click();
    await mdWith(page, '[효과음: sfx_door 문 여는 소리]');
    await row(page, 'sfx_door').locator('.text').click();
    await expect(sheet(page).getByLabel('지시문 글')).toHaveValue('sfx_door 문 여는 소리');
    await expect(sheet(page).getByRole('heading', { name: '게임 효과음 표' })).toBeVisible();
    await sheet(page).getByRole('button', { name: 'sfx_tap' }).click();
    const md = await mdWith(page, '[효과음: sfx_tap 문 여는 소리]');
    expect(md).not.toContain('sfx_door');
  });

  test('등장 switches cast names on and off before it goes in', async ({ page }) => {
    await newDoc(page);
    await tool(page, '지시').click();
    await sheet(page).getByRole('button', { name: /^등장/ }).click();
    for (const n of ['태호', '이준', '무진', '이준']) await sheet(page).getByRole('button', { name: n, exact: true }).click();
    await expect(sheet(page).getByLabel('지시문 글')).toHaveValue('태호, 무진');
    await expect(sheet(page).getByRole('button', { name: '태호', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await shot(page, '2026-12-31-directive-cast-toggle');
    await sheet(page).getByRole('button', { name: '넣기' }).click();
    await mdWith(page, '[등장: 태호, 무진]');
  });

  test('배경 offers the game picture places, and the tag changes the kind of a row', async ({ page }) => {
    await newDoc(page);
    await tool(page, '배경').click();
    await expect(sheet(page).getByRole('heading', { name: '그림이 있는 곳' })).toBeVisible();
    await sheet(page).getByRole('button', { name: /숙소 공용실, 밤/ }).click();
    await mdWith(page, '[배경: 숙소 공용실, 밤]');
    await row(page, '숙소 공용실').getByRole('button', { name: /배경, 바꾸기/ }).click();
    await sheet(page).getByRole('button', { name: '연출', exact: true }).click();
    await sheet(page).getByRole('button', { name: '바꾸기' }).click();
    const md = await mdWith(page, '[연출: 숙소 공용실, 밤]');
    expect(md).not.toContain('[배경:');
  });

  test('모습 takes a person, then a look from the game words or the server pictures', async ({ page }) => {
    await serve(page, { art: ['mujin_beast_smile'], sound: [] });
    await newDoc(page);
    await tool(page, '지시').click();
    await sheet(page).getByRole('button', { name: /^모습/ }).click();
    await sheet(page).getByRole('button', { name: '무진', exact: true }).click();
    await sheet(page).getByRole('button', { name: 'beast_smile' }).click();
    await mdWith(page, '[모습: 무진 beast_smile]');
  });

  test('the tag of a new, still empty 연출 line opens its sheet, where the kind changes', async ({ page }) => {
    await newDoc(page);
    await tool(page, '지시').click();
    await sheet(page).getByRole('button', { name: /^연출/ }).click();
    await expect(box(page)).toBeFocused();
    await page.locator('.rows .row.editing').getByRole('button', { name: '연출, 바꾸기' }).click();
    await expect(sheet(page).getByRole('heading', { name: '종류 바꾸기' })).toBeVisible();
    await sheet(page).getByRole('button', { name: '시스템', exact: true }).click();
    await sheet(page).getByLabel('지시문 글').fill('알림이 온다.');
    await sheet(page).getByRole('button', { name: '바꾸기' }).click();
    const md = await mdWith(page, '[시스템: 알림이 온다.]');
    expect(md).not.toContain('[연출');
  });

  test('the tag of a new speech line changes its speaker, and the line opens again to be written', async ({ page }) => {
    await newDoc(page);
    await tool(page, '대사').click();
    await sheet(page).getByRole('button', { name: '이준', exact: true }).click();
    await expect(box(page)).toBeFocused();
    await page.locator('.rows .row.editing').getByRole('button', { name: /화자 이준, 바꾸기/ }).click();
    await sheet(page).getByRole('button', { name: '태호', exact: true }).click();
    await expect(box(page)).toBeFocused();
    await expect(page.locator('.rows .row.editing .tag')).toHaveText('태호');
    await page.keyboard.type('말.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    const md = await mdWith(page, '**태호:** 말.');
    expect(md).not.toContain('이준');
  });

  test('a 효과음 description typed with a leading space keeps all its words when a name is picked', async ({ page }) => {
    await newDoc(page);
    await tool(page, '지시').click();
    await sheet(page).getByRole('button', { name: /^효과음/ }).click();
    await sheet(page).getByLabel('지시문 글').fill(' 문 여는 소리');
    await sheet(page).getByRole('button', { name: 'sfx_tap' }).click();
    await mdWith(page, '[효과음: sfx_tap 문 여는 소리]');
  });

  test('a sound picked after typing to filter the list keeps no filter word', async ({ page }) => {
    await newDoc(page);
    await tool(page, '지시').click();
    await sheet(page).getByRole('button', { name: /^효과음/ }).click();
    await sheet(page).getByLabel('지시문 글').fill('sfx_t');
    await expect(sheet(page).getByRole('button', { name: 'sfx_hit', exact: true })).toHaveCount(0);
    // a filter word that is no sound name (half typed) is not kept as a note either
    await sheet(page).getByLabel('지시문 글').fill('sfx_');
    await sheet(page).getByRole('button', { name: 'sfx_tap' }).click();
    await mdWith(page, '[효과음: sfx_tap]');
  });
});

test.describe('deleting lines (§3)', () => {
  test('지우기 on the strip takes the open line away', async ({ page }) => {
    await newDoc(page);
    await row(page, '앞 줄.').locator('.text').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('지울 줄.');
    await expect(page.locator('.strip')).toBeVisible();
    await shot(page, '2026-12-31-edit-strip');
    // the typed line is stored first, so the check below sees it go
    await mdWith(page, '지울 줄.');
    await page.locator('.strip').getByRole('button', { name: '지우기' }).click();
    await expect(page.locator('.rows .row')).toHaveCount(1);
    await expect(page.locator('.rows textarea')).toHaveCount(0);
    await expect.poll(async () => { const md = await storedMd(page); return md.includes('앞 줄.') && !md.includes('지울 줄.'); }).toBe(true);
  });

  test('after a line is taken away, the next new line goes in its place, not at the end', async ({ page }) => {
    await newDoc(page, '하나.');
    for (const t of ['둘.', '셋.']) {
      await tool(page, '지문').click();
      await page.keyboard.type(t);
      await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    }
    await row(page, '둘.').locator('.text').click();
    await page.locator('.strip').getByRole('button', { name: '지우기' }).click();
    await expect(page.locator('.rows .row')).toHaveCount(2);
    await tool(page, '지문').click();
    await page.keyboard.type('새 줄.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    expect(await mdWith(page, '새 줄.')).toContain('하나.\n\n새 줄.\n\n셋.');
  });

  test('Backspace in an empty line takes it away and opens the line above', async ({ page }) => {
    await newDoc(page);
    await row(page, '앞 줄.').locator('.text').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(page.locator('.rows .row')).toHaveCount(2);
    await page.keyboard.press('Backspace');
    await expect(page.locator('.rows .row')).toHaveCount(1);
    await expect(box(page)).toBeFocused();
    await expect(box(page)).toHaveValue('앞 줄.');
  });

  test('Backspace from below opens a ✎ line with the caret at its end, not all of it selected', async ({ page }) => {
    await newDoc(page, '✎ 무진이 반박한다');
    await row(page, '무진이 반박한다').locator('.text').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(page.locator('.rows .row')).toHaveCount(2);
    await page.keyboard.press('Backspace');
    await expect(box(page)).toBeFocused();
    const at = await box(page).evaluate(e => { const t = e as HTMLTextAreaElement; return [t.selectionStart, t.selectionEnd, t.value.length]; });
    expect(at[0]).toBe(at[2]);
    expect(at[1]).toBe(at[2]);
  });

  test('undo while an empty new line is open takes the line away, and does not bring it back closed', async ({ page }) => {
    await newDoc(page, '하나.');
    await row(page, '하나.').locator('.text').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(page.locator('.rows .row')).toHaveCount(2);
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(page.locator('.rows .row')).toHaveCount(1);
    await expect(page.locator('.rows textarea')).toHaveCount(0);
  });

  test('undo after an existing line is emptied in its box brings its text back and keeps the edit before', async ({ page }) => {
    await newDoc(page, '하나.');
    await tool(page, '지문').click();
    await page.keyboard.type('둘.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await row(page, '둘.').locator('.text').click();
    await box(page).fill('둘이다.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await row(page, '하나.').locator('.text').click();
    await box(page).fill('');
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(page.locator('.rows .row')).toHaveCount(2);
    await expect(row(page, '하나.')).toHaveCount(1);
    await expect(row(page, '둘이다.')).toHaveCount(1);
  });

  test('undo after Enter takes the new empty line away and keeps the line just typed', async ({ page }) => {
    await newDoc(page);
    await tool(page, '지문').click();
    await page.keyboard.type('새 줄.');
    await page.keyboard.press('Enter');
    await expect(page.locator('.rows .row')).toHaveCount(3);
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(page.locator('.rows .row')).toHaveCount(2);
    await expect(row(page, '새 줄.')).toHaveCount(1);
  });

  test('undo after 지우기 on the strip brings back what was typed in the line', async ({ page }) => {
    await newDoc(page);
    await tool(page, '지문').click();
    await page.keyboard.type('지울 줄.');
    await page.locator('.strip').getByRole('button', { name: '지우기' }).click();
    await expect(page.locator('.rows .row')).toHaveCount(1);
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(row(page, '지울 줄.')).toHaveCount(1);
  });

  test('after the speaker of a new empty line is changed by its tag, undo brings back no empty line', async ({ page }) => {
    await newDoc(page);
    await tool(page, '대사').click();
    await sheet(page).getByRole('button', { name: '이준', exact: true }).click();
    await page.locator('.rows .row.editing').getByRole('button', { name: /화자 이준, 바꾸기/ }).click();
    await sheet(page).getByRole('button', { name: '태호', exact: true }).click();
    await expect(box(page)).toBeFocused();
    await page.getByRole('button', { name: '되돌리기' }).click();
    // one press: only the line from before is left, with no closed empty line
    await expect(page.locator('.rows textarea')).toHaveCount(0);
    await expect(page.locator('.rows .row')).toHaveCount(1);
    await expect(row(page, '앞 줄.')).toHaveCount(1);
    await expect(page.locator('.rows .row .tag', { hasText: '이준' })).toHaveCount(0);
    await expect(page.locator('.rows .row .tag', { hasText: '태호' })).toHaveCount(0);
  });

  test('one undo takes away a line written in one go, and leaves no step that does nothing', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: '새 대본' }).click();
    const undoBtn = page.getByRole('button', { name: '되돌리기' });
    await expect(undoBtn).toBeDisabled();
    await tool(page, '지문').click();
    await page.keyboard.type('한 줄.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await expect(row(page, '한 줄.')).toHaveCount(1);
    await undoBtn.click();
    await expect(page.locator('.rows .row')).toHaveCount(0);
    await expect(undoBtn).toBeDisabled();
  });

  test('after 지우기 on a line whose text was changed, undo brings back the change, then the text before it', async ({ page }) => {
    await newDoc(page, '하나.');
    await tool(page, '지문').click();
    await page.keyboard.type('둘.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await row(page, '둘.').locator('.text').click();
    await box(page).fill('셋.');
    await page.locator('.strip').getByRole('button', { name: '지우기' }).click();
    await expect(page.locator('.rows .row')).toHaveCount(1);
    const undoBtn = page.getByRole('button', { name: '되돌리기' });
    await undoBtn.click();
    await expect(row(page, '셋.')).toHaveCount(1);
    await undoBtn.click();
    await expect(row(page, '둘.')).toHaveCount(1);
    await expect(row(page, '셋.')).toHaveCount(0);
  });

  test('a line emptied in its box and given to another speaker comes back with one undo', async ({ page }) => {
    await newDoc(page, '하나.');
    await tool(page, '대사').click();
    await sheet(page).getByRole('button', { name: '이준', exact: true }).click();
    await page.keyboard.type('둘.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await row(page, '둘.').locator('.text').click();
    await box(page).fill('');
    await page.locator('.strip').getByRole('button', { name: '태호의 대사로' }).click();
    await page.keyboard.type('다시.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await expect(row(page, '다시.')).toHaveCount(1);
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(page.locator('.rows .row')).toHaveCount(2);
    await expect(row(page, '둘.').locator('.tag', { hasText: '이준' })).toHaveCount(1);
  });

  test('one undo of a new line between two lines with no blank line between them gives back the file as it was', async ({ page }) => {
    await openMd(page, '# 간격\n\n- 스크립트 ID: `gap_t`\n\n---\n\n하나.\n둘.\n');
    await mdWith(page, '하나.\n둘.');
    await row(page, '하나.').locator('.text').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('새.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await mdWith(page, '새.');
    const undoBtn = page.getByRole('button', { name: '되돌리기' });
    await undoBtn.click();
    await expect(page.locator('.rows .row')).toHaveCount(2);
    await expect(undoBtn).toBeDisabled();
    await expect.poll(async () => { const md = await storedMd(page); return md.includes('하나.\n둘.') && !md.includes('새.'); }).toBe(true);
  });

  test('✎N on the only ✎ line, emptied in its box, leaves the next new line in its place', async ({ page }) => {
    await openMd(page, '# 틀\n\n- 스크립트 ID: `frame_t`\n\n---\n\n하나.\n\n✎ 쓸 줄.\n\n둘.\n');
    const next = page.getByRole('button', { name: /^다음 쓸 줄로/ });
    await next.click();
    await box(page).fill('');
    await next.click();
    await expect(page.locator('.rows .row')).toHaveCount(2);
    await tool(page, '지문').click();
    await page.keyboard.type('사이.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await expect(page.locator('.rows .row .text')).toHaveText(['하나.', '사이.', '둘.']);
  });

  test('undo with the box still empty after a speaker change on an emptied line brings the line back in one press', async ({ page }) => {
    await newDoc(page, '하나.');
    await tool(page, '대사').click();
    await sheet(page).getByRole('button', { name: '이준', exact: true }).click();
    await page.keyboard.type('둘.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await row(page, '둘.').locator('.text').click();
    await box(page).fill('');
    await page.locator('.strip').getByRole('button', { name: '태호의 대사로' }).click();
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(page.locator('.rows .row')).toHaveCount(2);
    await expect(row(page, '둘.').locator('.tag', { hasText: '이준' })).toHaveCount(1);
  });

  test('an empty line that was in the file is undone like any other line', async ({ page }) => {
    await openMd(page, '# 빈 줄\n\n- 스크립트 ID: `empty_t`\n\n---\n\n하나.\n\n[연출: ]\n\n둘.\n');
    const undoBtn = page.getByRole('button', { name: '되돌리기' });
    // tapped and left empty, it goes as an emptied line does, and undo brings it back
    const empty = page.locator('.rows .row[data-kind=direction]');
    await empty.locator('.text').click();
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await expect(empty).toHaveCount(0);
    await undoBtn.click();
    await expect(empty).toHaveCount(1);
    // filled after another edit, one undo takes back only the filling
    await row(page, '하나.').locator('.text').click();
    await box(page).fill('하나다.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await empty.locator('.text').click();
    await page.keyboard.type('경보음');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await expect(empty).toContainText('경보음');
    await undoBtn.click();
    await expect(empty).toHaveCount(1);
    await expect(empty).not.toContainText('경보음');
    await expect(row(page, '하나다.')).toHaveCount(1);
  });

  test('✎N on an emptied first ✎ line goes on to the ✎ line right after it', async ({ page }) => {
    await openMd(page, '# 틀\n\n- 스크립트 ID: `frame_t2`\n\n---\n\n✎ 첫 줄.\n\n✎ 둘째 줄.\n\n✎ 셋째 줄.\n');
    const next = page.getByRole('button', { name: /^다음 쓸 줄로/ });
    await next.click();
    await expect(box(page)).toHaveValue('✎ 첫 줄.');
    await box(page).fill('');
    await next.click();
    await expect(box(page)).toHaveValue('✎ 둘째 줄.');
  });

  test('지우기 on an empty new line, or leaving it, gives back the file with its blank lines as they were', async ({ page }) => {
    await openMd(page, '# 간격\n\n- 스크립트 ID: `gap_t2`\n\n---\n\n하나.\n둘.\n\n\n셋.\n');
    await mdWith(page, '둘.\n\n\n셋.');
    const undoBtn = page.getByRole('button', { name: '되돌리기' });
    await row(page, '하나.').locator('.text').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(page.locator('.rows .row')).toHaveCount(4);
    await page.locator('.strip').getByRole('button', { name: '지우기' }).click();
    await expect(page.locator('.rows .row')).toHaveCount(3);
    await expect(undoBtn).toBeDisabled();
    await row(page, '둘.').locator('.text').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(page.locator('.rows .row')).toHaveCount(4);
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await expect(page.locator('.rows .row')).toHaveCount(3);
    await expect(undoBtn).toBeDisabled();
    await page.waitForTimeout(800);
    expect(await storedMd(page)).toContain('하나.\n둘.\n\n\n셋.');
  });

  test('a new empty 메모 taken away gives back the file with its blank lines, and leaves no undo step', async ({ page }) => {
    await openMd(page, '# 메모\n\n- 스크립트 ID: `memo_t`\n\n---\n\n하나.\n둘.\n');
    await mdWith(page, '하나.\n둘.');
    const undoBtn = page.getByRole('button', { name: '되돌리기' });
    const memo = page.locator('.rows .row[data-kind=direction]');
    await row(page, '하나.').locator('.text').click();
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    // Backspace in its empty box
    await tool(page, '지시').click();
    await sheet(page).getByRole('button', { name: /^메모/ }).click();
    await expect(box(page)).toBeFocused();
    await expect(memo).toHaveCount(1);
    await page.keyboard.press('Backspace');
    await expect(memo).toHaveCount(0);
    await expect(box(page)).toHaveValue('하나.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await expect(undoBtn).toBeDisabled();
    // the strip's 지우기
    await tool(page, '지시').click();
    await sheet(page).getByRole('button', { name: /^메모/ }).click();
    await expect(box(page)).toBeFocused();
    await page.locator('.strip').getByRole('button', { name: '지우기' }).click();
    await expect(memo).toHaveCount(0);
    await expect(undoBtn).toBeDisabled();
    await page.waitForTimeout(800);
    expect(await storedMd(page)).toContain('하나.\n둘.');
  });

  test('a new 메모 written in one go goes with one undo, and a line after it with one more', async ({ page }) => {
    await openMd(page, '# 메모\n\n- 스크립트 ID: `memo_t2`\n\n---\n\n하나.\n둘.\n');
    await mdWith(page, '하나.\n둘.');
    const undoBtn = page.getByRole('button', { name: '되돌리기' });
    const memo = page.locator('.rows .row[data-kind=direction]');
    await row(page, '하나.').locator('.text').click();
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await tool(page, '지시').click();
    await sheet(page).getByRole('button', { name: /^메모/ }).click();
    await page.keyboard.type('그림 주문');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await expect(memo).toContainText('그림 주문');
    await undoBtn.click();
    await expect(memo).toHaveCount(0);
    await expect(undoBtn).toBeDisabled();
    // with Enter and a line after it: one press each
    await tool(page, '지시').click();
    await sheet(page).getByRole('button', { name: /^메모/ }).click();
    await page.keyboard.type('그림 주문');
    await page.keyboard.press('Enter');
    await page.keyboard.type('뒤 줄.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await expect(row(page, '뒤 줄.')).toHaveCount(1);
    await undoBtn.click();
    await expect(row(page, '뒤 줄.')).toHaveCount(0);
    await expect(memo).toContainText('그림 주문');
    await undoBtn.click();
    await expect(memo).toHaveCount(0);
    await expect(undoBtn).toBeDisabled();
  });

  test('a new empty 효과음 taken away by 이 줄 지우기 gives back the file, and leaves no undo step', async ({ page }) => {
    await openMd(page, '# 소리\n\n- 스크립트 ID: `sfx_t`\n\n---\n\n**태호:** 하나.\n**이준:** 붙은 줄.\n');
    await mdWith(page, '하나.\n**이준:** 붙은 줄.');
    const undoBtn = page.getByRole('button', { name: '되돌리기' });
    const cue = page.locator('.rows .row[data-kind=direction]');
    await row(page, '하나.').locator('.text').click();
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await tool(page, '지시').click();
    await sheet(page).getByRole('button', { name: /^효과음/ }).click();
    await sheet(page).getByRole('button', { name: '넣기' }).click();
    await expect(cue).toHaveCount(1);
    await cue.locator('.text').click();
    await sheet(page).getByRole('button', { name: '이 줄 지우기' }).click();
    await expect(cue).toHaveCount(0);
    await expect(undoBtn).toBeDisabled();
    await page.waitForTimeout(800);
    expect(await storedMd(page)).toContain('**태호:** 하나.\n**이준:** 붙은 줄.');
  });

  test('an emptied [장면 끝] goes as an emptied line does, and never becomes []', async ({ page }) => {
    await openMd(page, '# 끝\n\n- 스크립트 ID: `end_t5`\n\n---\n\n하나.\n\n[장면 끝]\n');
    const end = page.locator('.rows .row[data-kind=flow]');
    await end.locator('.text').click();
    await box(page).fill('');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await expect(end).toHaveCount(0);
    await page.waitForTimeout(800);
    expect(await storedMd(page)).not.toContain('[]');
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(end).toHaveCount(1);
  });

  test('종류 바꾸기 from 퇴장 to 등장 drops 모두, which 등장 cannot take', async ({ page }) => {
    await openMd(page, '# 퇴장\n\n- 스크립트 ID: `exit_t`\n\n---\n\n하나.\n[퇴장: 모두]\n둘.\n');
    await row(page, '모두').locator('.text').click();
    await sheet(page).locator('.chip', { hasText: /^등장$/ }).click();
    await expect(sheet(page).getByLabel('지시문 글')).toHaveValue('');
  });

  test('종류 바꾸기 to 등장 keeps only the cast names of the value', async ({ page }) => {
    await openMd(page, '# 등장\n\n- 스크립트 ID: `enter_t`\n\n---\n\n[배경: 숙소 공용실, 밤]\n하나.\n');
    await row(page, '숙소 공용실').locator('.text').click();
    await sheet(page).locator('.chip', { hasText: /^등장$/ }).click();
    await expect(sheet(page).getByLabel('지시문 글')).toHaveValue('');
    await sheet(page).getByRole('button', { name: '태호', exact: true }).click();
    await expect(sheet(page).getByLabel('지시문 글')).toHaveValue('태호');
  });

  test('picking the value a row already has keeps what 다시 하기 can bring back', async ({ page }) => {
    await newDoc(page);
    await tool(page, '배경').click();
    await sheet(page).getByRole('button', { name: /숙소 공용실, 밤/ }).click();
    await mdWith(page, '[배경: 숙소 공용실, 밤]');
    await row(page, '앞 줄.').locator('.text').click();
    await box(page).fill('앞 줄이다.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(row(page, '앞 줄.')).toHaveCount(1);
    const redoBtn = page.getByRole('button', { name: '다시 하기' });
    await expect(redoBtn).toBeEnabled();
    await row(page, '숙소 공용실').locator('.text').click();
    await sheet(page).getByRole('button', { name: /숙소 공용실, 밤/ }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(redoBtn).toBeEnabled();
  });

  test('after 이 판으로 되돌리기, an empty line of that 판 is an ordinary line for undo', async ({ page }) => {
    await openMd(page, '# 판\n\n- 스크립트 ID: `ver_t`\n\n---\n\n하나.\n\n[연출: ]\n\n둘.\n');
    await row(page, '하나.').locator('.text').click();
    await box(page).fill('하나다.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await mdWith(page, '하나다.');
    await page.getByRole('button', { name: '대본 정보' }).click();
    await sheet(page).getByRole('button', { name: '이 판으로 되돌리기' }).first().click();
    await expect(row(page, '하나.')).toHaveCount(1);
    const empty = page.locator('.rows .row[data-kind=direction]');
    await empty.locator('.text').click();
    await expect(box(page)).toHaveValue('');
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(row(page, '하나다.')).toHaveCount(1);
    await expect(empty).toHaveCount(1);
  });

  test('after 이 판으로 되돌리기 with a row picked, a tap on a row opens it to write', async ({ page }) => {
    await openMd(page, '# 판\n\n- 스크립트 ID: `ver_t2`\n\n---\n\n하나.\n\n둘.\n');
    await row(page, '하나.').locator('.text').click();
    await box(page).fill('하나다.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await mdWith(page, '하나다.');
    await longPress(page, row(page, '둘.'));
    await expect(page.locator('.rows .row.sel')).toHaveCount(1);
    await page.getByRole('button', { name: '대본 정보' }).click();
    await sheet(page).getByRole('button', { name: '이 판으로 되돌리기' }).first().click();
    await expect(row(page, '하나.')).toHaveCount(1);
    // the picked row went with the old ids: nothing is picked, and a tap writes
    await row(page, '둘.').locator('.text').click();
    await expect(box(page)).toBeFocused();
    await expect(page.locator('.rows .sel')).toHaveCount(0);
  });

  test('a new line that Enter put in an option with no branch, left empty, leaves no empty branch in the file', async ({ page }) => {
    await openMd(page, '# 갈래\n\n- 스크립트 ID: `br_t`\n\n---\n\n**태호:** 앞.\n\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n**태호:** 하나.\n\n**(합류)**\n뒤.\n');
    await mdWith(page, '**(1 선택)**');
    await row(page, '하나.').locator('.text').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(box(page)).toBeFocused();
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await expect(page.locator('.rows textarea')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '되돌리기' })).toBeDisabled();
    await page.waitForTimeout(800);
    const md = await storedMd(page);
    expect(md).toContain('**(1 선택)**');
    expect(md).not.toContain('**(2 선택)**');
  });

  test('다시 하기 with an empty line from the file open redoes, and leaves that line', async ({ page }) => {
    await openMd(page, '# 다시\n\n- 스크립트 ID: `redo_t`\n\n---\n\n하나.\n\n[연출: ]\n');
    await tool(page, '지문').click();
    await page.keyboard.type('새 줄 하나.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await tool(page, '지문').click();
    await page.keyboard.type('새 줄 둘.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    const undoBtn = page.getByRole('button', { name: '되돌리기' });
    await undoBtn.click();
    await undoBtn.click();
    await expect(row(page, '새 줄 하나.')).toHaveCount(0);
    const empty = page.locator('.rows .row[data-kind=direction]');
    await empty.locator('.text').click();
    await expect(box(page)).toHaveValue('');
    await page.getByRole('button', { name: '다시 하기' }).click();
    await expect(row(page, '새 줄 하나.')).toHaveCount(1);
    await expect(empty).toHaveCount(1);
    await expect(page.getByRole('button', { name: '다시 하기' })).toBeEnabled();
  });

  test('after the first line of a branch goes, the next line goes first in that branch, before its scene end', async ({ page }) => {
    await openMd(page, '# 끝\n\n- 스크립트 ID: `end_t`\n\n---\n\n**태호:** 질문.\n\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n**태호:** 하나.\n**태호:** 하나 더.\n[장면 끝]\n\n**(2 선택)**\n**이준:** 둘.\n[장면 끝]\n');
    await row(page, '하나.').first().locator('.text').click();
    await expect(box(page)).toHaveValue('하나.');
    await page.locator('.strip').getByRole('button', { name: '지우기' }).click();
    await tool(page, '지문').click();
    await page.keyboard.type('바꾼 줄.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    const md = await mdWith(page, '바꾼 줄.');
    expect(md).toContain('**(1 선택)**\n바꾼 줄.\n**태호:** 하나 더.');
    expect(md.trimEnd().endsWith('[장면 끝]')).toBe(true);
  });

  test('after 갈래 만들기 and leaving its line empty, the next line goes after the choice, with no branch made again', async ({ page }) => {
    await openMd(page, '# 갈래\n\n- 스크립트 ID: `nb_t`\n\n---\n\n**태호:** 앞.\n\n> **선택지**\n> 1. 가 → 태호 호감도 +1\n> 2. 나\n\n**태호:** 다음 줄.\n');
    await page.locator('.choice .branch').first().getByRole('button', { name: '갈래 만들기' }).click();
    await expect(box(page)).toBeFocused();
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await expect(page.locator('.rows textarea')).toHaveCount(0);
    await tool(page, '지문').click();
    await page.keyboard.type('새 지문.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    const md = await mdWith(page, '새 지문.');
    expect(md).not.toContain('**(1 선택)**');
    expect(md).toContain('새 지문.\n\n**태호:** 다음 줄.');
  });

  test('a line put in after a choice whose paths all end goes before the last branch\'s scene end', async ({ page }) => {
    await openMd(page, '# 끝\n\n- 스크립트 ID: `end_t2`\n\n---\n\n**태호:** 질문.\n\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n**태호:** 하나.\n[장면 끝]\n\n**(2 선택)**\n**이준:** 둘.\n[장면 끝]\n');
    // the choice picked and let go: it is where the next line goes
    await longPress(page, page.locator('.choice-head'));
    await expect(page.locator('.choice.sel')).toHaveCount(1);
    await tool(page, '선택 끝').click();
    await tool(page, '지문').click();
    await page.keyboard.type('새 지문.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    const md = await mdWith(page, '새 지문.');
    expect(md).toContain('**이준:** 둘.\n\n새 지문.\n[장면 끝]');
    expect(md.trimEnd().endsWith('[장면 끝]')).toBe(true);
  });

  test('✎N after 선택지 지우기 goes on from where the option was', async ({ page }) => {
    await openMd(page, '# 틀\n\n- 스크립트 ID: `opt_t`\n\n---\n\n✎ 맨 앞.\n\n> **선택지**\n> 1. 가\n> 2. ✎ 둘째\n> 3. ✎ 셋째\n\n다음.\n');
    await page.locator('.choice .opt', { hasText: '둘째' }).locator('.text').click();
    await page.locator('.strip').getByRole('button', { name: '선택지 지우기' }).click();
    await expect(page.locator('.choice .opt')).toHaveCount(2);
    await page.getByRole('button', { name: /^다음 쓸 줄로/ }).click();
    await expect(page.getByRole('textbox', { name: /선택지 2 고치기/ })).toHaveValue('✎ 셋째');
  });

  test('a line put in with nothing picked, in a script that ends in a choice whose paths all end, goes before the scene end', async ({ page }) => {
    await openMd(page, '# 끝\n\n- 스크립트 ID: `end_t3`\n\n---\n\n**태호:** 하나.\n\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n**태호:** 갈래1.\n[장면 끝]\n\n**(2 선택)**\n**태호:** 갈래2.\n[장면 끝]\n');
    await tool(page, '지문').click();
    await page.keyboard.type('새 줄.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    const md = await mdWith(page, '새 줄.');
    expect(md).toContain('**태호:** 갈래2.\n\n새 줄.\n[장면 끝]');
  });

  test('a line put in, in a file with a further script after this one, goes before this script\'s scene end and its ---', async ({ page }) => {
    await openMd(page, '# 둘\n\n- 스크립트 ID: `two_a`\n\n---\n\n하나.\n\n[장면 끝]\n\n---\n\n## 둘 (`two_b`)\n\n둘.\n[장면 끝]\n');
    await tool(page, '지문').click();
    await page.keyboard.type('새 줄.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    const md = await mdWith(page, '새 줄.');
    expect(md).toContain('하나.\n\n새 줄.\n\n[장면 끝]\n\n---\n\n## 둘');
  });

  test('Enter or a paste in a note after the scene end puts the new lines before the scene end', async ({ page }) => {
    await openMd(page, '# 끝\n\n- 스크립트 ID: `end_t4`\n\n---\n\n**태호:** 하나.\n\n[장면 끝]\n\n[메모: 다음 화]\n');
    const before = (md: string, line: string) => md.indexOf(line) >= 0 && md.indexOf(line) < md.indexOf('[장면 끝]');
    // Enter in the note's box: the new line opens before the scene end
    await row(page, '다음 화').locator('.text').click();
    await expect(box(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.type('둘.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    let md = await mdWith(page, '둘.');
    expect(before(md, '둘.')).toBe(true);
    expect(md.trimEnd().endsWith('[메모: 다음 화]')).toBe(true);
    // lines pasted into the note go there too
    await row(page, '다음 화').locator('.text').click();
    await box(page).evaluate(e => {
      const t = e as HTMLTextAreaElement;
      t.value = '다음 화\n붙인 줄.';
      t.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    md = await mdWith(page, '붙인 줄.');
    expect(before(md, '붙인 줄.')).toBe(true);
    expect(md.indexOf('둘.')).toBeLessThan(md.indexOf('붙인 줄.'));
    expect(md.trimEnd().endsWith('[메모: 다음 화]')).toBe(true);
  });

  test('an empty new line whose own tag sheet is open is not stored', async ({ page }) => {
    await newDoc(page, '하나.');
    await mdWith(page, '하나.');
    await tool(page, '대사').click();
    await sheet(page).getByRole('button', { name: '이준', exact: true }).click();
    await page.locator('.rows .row.editing').getByRole('button', { name: /화자 이준, 바꾸기/ }).click();
    await expect(sheet(page)).toBeVisible();
    // the page hides, as when the phone goes to another app: what is open is stored at once
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(1500);
    expect(await storedMd(page)).not.toContain('이준');
  });

  test('undo after 선택지 지우기 on an option emptied in its box brings back its text', async ({ page }) => {
    await newDoc(page);
    await tool(page, '선택지').click();
    await page.keyboard.type('간다');
    await page.keyboard.press('Enter');
    await page.keyboard.type('안 간다');
    await page.getByRole('textbox', { name: '선택지 2 고치기' }).evaluate(e => (e as HTMLTextAreaElement).blur());
    await mdWith(page, '> 2. 안 간다');
    await page.locator('.choice .opt', { hasText: '안 간다' }).locator('.text').click();
    await page.getByRole('textbox', { name: '선택지 2 고치기' }).fill('');
    await page.locator('.strip').getByRole('button', { name: '선택지 지우기' }).click();
    await expect(page.locator('.choice .opt')).toHaveCount(1);
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(page.locator('.choice .opt', { hasText: '안 간다' })).toHaveCount(1);
  });

  test('a long press then taps pick several lines, and 삭제 takes them away in one undo step', async ({ page }) => {
    await newDoc(page, '하나.');
    for (const t of ['둘.', '셋.']) {
      await tool(page, '지문').click();
      await page.keyboard.type(t);
      await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    }
    await longPress(page, row(page, '하나.'));
    await row(page, '셋.').locator('.text').click();
    await expect(page.locator('.rows .row.sel')).toHaveCount(2);
    await expect(page.locator('.tool.count-sel')).toHaveText('2줄');
    await shot(page, '2026-12-31-select-several');
    await tool(page, '삭제').click();
    await expect(page.locator('.rows .row')).toHaveCount(1);
    await expect(page.locator('.rows .row')).toContainText('둘.');
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(page.locator('.rows .row')).toHaveCount(3);
  });

  test('an emptied 연출 line goes, an empty 효과음 stays as a place to fill', async ({ page }) => {
    await newDoc(page);
    await tool(page, '지시').click();
    await sheet(page).getByRole('button', { name: /^연출/ }).click();
    await expect(box(page)).toBeFocused();
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await tool(page, '지시').click();
    await sheet(page).getByRole('button', { name: /^효과음/ }).click();
    await sheet(page).getByRole('button', { name: '넣기' }).click();
    const md = await mdWith(page, '[효과음: ]');
    expect(md).not.toContain('[연출');
  });

  test('after a choice goes with the line being written in its branch, the next line goes where the choice was', async ({ page }) => {
    await newDoc(page, '하나.');
    await tool(page, '지문').click();
    await page.keyboard.type('둘.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await row(page, '하나.').locator('.text').click();
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await tool(page, '선택지').click();
    await page.keyboard.type('가');
    await page.keyboard.press('Enter');
    await page.keyboard.type('나');
    await page.keyboard.press('Enter');
    await page.keyboard.type('응.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await mdWith(page, '응.');
    await page.locator('.choice-head').click();
    await sheet(page).getByRole('button', { name: '선택지 지우기' }).click();
    await sheet(page).getByRole('button', { name: '지우기', exact: true }).click();
    await expect(page.locator('.choice')).toHaveCount(0);
    await tool(page, '지문').click();
    await page.keyboard.type('새 줄.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    expect(await mdWith(page, '새 줄.')).toContain('하나.\n\n새 줄.\n\n둘.');
  });

  test('after an undo takes a new line away, the next line goes where it was', async ({ page }) => {
    await newDoc(page, '하나.');
    await tool(page, '지문').click();
    await page.keyboard.type('둘.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await row(page, '하나.').locator('.text').click();
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await tool(page, '선택지').click();
    await page.getByRole('textbox', { name: '선택지 1 고치기' }).evaluate(e => (e as HTMLTextAreaElement).blur());
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(page.locator('.choice')).toHaveCount(0);
    await tool(page, '지문').click();
    await page.keyboard.type('새 줄.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    expect(await mdWith(page, '새 줄.')).toContain('하나.\n\n새 줄.\n\n둘.');
  });

  test('lines pasted into an empty 연출 box stay, as narration in its place', async ({ page }) => {
    await newDoc(page);
    await tool(page, '지시').click();
    await sheet(page).getByRole('button', { name: /^연출/ }).click();
    await expect(box(page)).toBeFocused();
    // a paste from a notes app that starts with a line break
    await box(page).evaluate(e => {
      const t = e as HTMLTextAreaElement;
      t.value = '\n태호가 문을 연다.\n이준이 돌아본다.';
      t.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    const md = await mdWith(page, '이준이 돌아본다.');
    expect(md).toContain('앞 줄.\n\n태호가 문을 연다.\n\n이준이 돌아본다.');
    expect(md).not.toContain('[연출');
  });

  test('Backspace in an empty option keeps an option that has branch lines', async ({ page }) => {
    await newDoc(page);
    await tool(page, '선택지').click();
    await page.keyboard.type('가');
    await page.keyboard.press('Enter');
    await page.keyboard.type('나');
    await page.keyboard.press('Enter');
    await page.keyboard.type('응.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await mdWith(page, '응.');
    await page.locator('.choice .opt', { hasText: '가' }).locator('.text').click();
    const opt = page.getByRole('textbox', { name: '선택지 1 고치기' });
    await expect(opt).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await expect(page.locator('.choice .opt')).toHaveCount(2);
    await expect(opt).toBeFocused();
    await page.keyboard.type('다');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('textbox', { name: '선택지 2 고치기' })).toBeFocused();
    await page.getByRole('textbox', { name: '선택지 2 고치기' }).evaluate(e => (e as HTMLTextAreaElement).blur());
    const md = await mdWith(page, '> 1. 다');
    expect(md).toContain('**(1 선택)**\n응.');
  });
});

test.describe('writing a choice and its branches (§4)', () => {
  test('Enter goes from the options through each branch to the line after the join, with the speaker who spoke last', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: '새 대본' }).click();
    await tool(page, '대사').click();
    await sheet(page).getByRole('button', { name: '태호', exact: true }).click();
    await page.keyboard.type('어떻게 할래?');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Backspace');
    await expect(box(page)).toHaveValue('어떻게 할래?');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await tool(page, '선택지').click();
    await page.keyboard.type('간다');
    await page.keyboard.press('Enter');
    await page.keyboard.type('안 간다');
    await page.keyboard.press('Enter');
    // into the first branch, as 태호
    const first = page.locator('.choice .branch').nth(0).locator('.row.editing');
    await expect(first).toHaveCount(1);
    await expect(first.locator('.tag')).toHaveText('태호');
    await page.keyboard.type('좋아.');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    // the empty line went, and the second branch opened
    const second = page.locator('.choice .branch').nth(1).locator('.row.editing');
    await expect(second).toHaveCount(1);
    await shot(page, '2026-12-31-choice-branch-flow');
    // the strip changes who says it, and the box stays open
    await page.locator('.strip').getByRole('button', { name: '이준의 대사로' }).click();
    await expect(box(page)).toBeFocused();
    await expect(second.locator('.tag')).toHaveText('이준');
    await page.keyboard.type('그래?');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    // after the last branch: a line after the join
    await expect(page.locator('.rows > .row.editing')).toHaveCount(1);
    await page.keyboard.type('합류 뒤.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    const md = await mdWith(page, '합류 뒤.');
    expect(md).toContain('**태호:** 어떻게 할래?\n\n> **선택지**\n> 1. 간다\n> 2. 안 간다\n\n**(1 선택)**\n**태호:** 좋아.\n\n**(2 선택)**\n**이준:** 그래?\n\n**(합류)**\n**태호:** 합류 뒤.');
  });

  test('undo in the next branch takes its new line away and brings back no empty line in the branch before', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: '새 대본' }).click();
    await tool(page, '대사').click();
    await sheet(page).getByRole('button', { name: '태호', exact: true }).click();
    await page.keyboard.type('어떻게 할래?');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await tool(page, '선택지').click();
    await page.keyboard.type('간다');
    await page.keyboard.press('Enter');
    await page.keyboard.type('안 간다');
    await page.keyboard.press('Enter');
    await page.keyboard.type('좋아.');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(page.locator('.choice .branch').nth(1).locator('.row.editing')).toHaveCount(1);
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(page.locator('.choice .branch').nth(0).locator('.row')).toHaveCount(1);
    await expect(page.locator('.choice .branch').nth(1).locator('.row')).toHaveCount(0);
    await expect(page.locator('.rows textarea')).toHaveCount(0);
  });

  test('Enter after the last branch opens the line after the join, also in a script with another after it in the file', async ({ page }) => {
    await openMd(page, '# 둘\n\n- 스크립트 ID: `two_c`\n\n---\n\n**태호:** 앞.\n\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n**태호:** 하나.\n\n**(2 선택)**\n**태호:** 둘.\n\n**(합류)**\n\n---\n\n## 둘 (`two_d`)\n\n셋.\n[장면 끝]\n');
    await row(page, '둘.').locator('.text').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(page.locator('.rows > .row.editing')).toHaveCount(1);
    await page.keyboard.type('합류 뒤.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    const md = await mdWith(page, '합류 뒤.');
    expect(md).toContain('**(합류)**\n**태호:** 합류 뒤.');
    expect(md.indexOf('합류 뒤.')).toBeLessThan(md.indexOf('---\n\n## 둘'));
  });

  test('a line opened from a branch button ends picking, so it is never picked or deleted unsaved', async ({ page }) => {
    await openMd(page, '# 갈래\n\n- 스크립트 ID: `pick_t`\n\n---\n\n**태호:** 앞.\n\n> **선택지**\n> 1. 가\n> 2. 나\n\n뒤.\n');
    await longPress(page, row(page, '앞.'));
    await expect(page.locator('.rows .row.sel')).toHaveCount(1);
    await page.locator('.choice .branch').nth(1).getByRole('button', { name: '갈래 만들기' }).click();
    await expect(page.locator('.rows .sel')).toHaveCount(0);
    await page.keyboard.type('새로 쓴 줄');
    // its own name tag opens the speaker sheet, as with nothing picked
    await page.locator('.rows .row.editing .tag').click();
    await expect(sheet(page)).toBeVisible();
    await expect(page.locator('.rows .sel')).toHaveCount(0);
  });

  test('갈래 만들기 starts the branch with the last speaker', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: '새 대본' }).click();
    await tool(page, '대사').click();
    await sheet(page).getByRole('button', { name: '이준', exact: true }).click();
    await page.keyboard.type('골라.');
    await box(page).evaluate(e => (e as HTMLTextAreaElement).blur());
    await tool(page, '선택지').click();
    await page.keyboard.type('가');
    await page.getByRole('textbox', { name: '선택지 1 고치기' }).evaluate(e => (e as HTMLTextAreaElement).blur());
    await page.locator('.choice .branch').nth(1).getByRole('button', { name: '맨 앞에 줄' }).click();
    await expect(page.locator('.choice .branch').nth(1).locator('.row.editing .tag')).toHaveText('이준');
  });
});
