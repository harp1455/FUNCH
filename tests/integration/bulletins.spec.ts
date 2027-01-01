import { expect, test, type Page } from '@playwright/test';
import { arrive, open, seed, seedPack, seedSave, state, tap, type BaseState, type Btn } from './game';
import { emptyPack, publish, release, serve, SERVER } from './contentServer';
import type { Post } from '../../src/core/bulletins';

const now = Date.parse('2027-01-01T00:00:00+09:00');
const notice: Post = { id: 'a', revision: 'n1', start: now, end: null, title: '새해 업데이트', body: '점검 안내\n<img src=x onerror=alert(1)>', kind: 'notice', pinned: false, popup: false };
const event: Post = { ...notice, id: 'b', revision: 'e1', title: '주말 토벌 안내', kind: 'event', pinned: true, end: now + 60000 };
const files = (posts: Post[]) => ({ ...release('1.0.1', {}).files,
  [SERVER + '/notices.json']: Buffer.from(JSON.stringify({ posts })).toString('base64') });
type View = BaseState & { lobby: { board: Btn & { dot: boolean }; events: { entry: Btn } } };
const entry = async (page: Page) => (await state<View>(page)).lobby.board;
async function start(page: Page, posts: Post[]) {
  await seedPack(page, emptyPack('1.0.1'));
  await seed(page, seedSave({ seenScenes: ['prologue_world', 'ch1_intro'] }));
  await page.addInitScript(t => { window.__funchNow = () => t; }, now);
  await serve(page, files(posts));
  const errors = await open(page, 'scene=Lobby');
  await arrive(page, 'Lobby');
  return errors;
}

test('공지 and 이벤트 안내 are read separately, refreshed in place and do not start a hunt', async ({ page }) => {
  const errors = await start(page, [notice, event, { ...notice, id: 'future', revision: 'x', title: '미공개', start: now + 5000 }]);
  await expect.poll(async () => (await entry(page)).dot).toBe(true);
  await tap(page, (await entry(page)).rect);
  const panel = page.getByRole('dialog', { name: '공지 게시판' });
  await expect(panel.locator('.news-row')).toHaveCount(2);
  await expect(panel.locator('.news-row').first()).toContainText(event.title);
  await panel.getByText('공지사항').click();
  await panel.getByText(notice.title).click();
  await expect(panel.locator('article')).toContainText('<img');
  await expect(panel.locator('img')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await panel.getByText('이벤트 안내').click();
  await panel.getByText(event.title).click();
  await publish(page, files([]));
  await panel.getByText('새로고침').click();
  await expect(panel).toContainText('현재 게시된 글이 없습니다');
  await panel.getByText('닫기').click();
  await expect(panel).toHaveCount(0);
  expect((await entry(page)).dot).toBe(false);
  await tap(page, (await state<View>(page)).lobby.events.entry.rect);
  await arrive(page, 'Event');
  expect(errors).toEqual([]);
});

test('a popup opens once per revision, stays read on restart and accepts new text on resume', async ({ page }) => {
  const post = { ...notice, popup: true };
  const errors = await start(page, [post]);
  const panel = page.locator('#bulletins');
  await expect(panel.locator('h3')).toHaveText(notice.title);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await page.reload();
  await arrive(page, 'Lobby');
  await publish(page, files([{ ...post, revision: 'n2', title: '일정 변경' }]));
  await page.evaluate(() => document.dispatchEvent(new Event('resume')));
  await expect(panel.locator('h3')).toHaveText('일정 변경');
  await panel.getByText('닫기').click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('funch.notices.seen') ?? '[]'))).toEqual(['n1','n2']);
  expect(errors).toEqual([]);
});
