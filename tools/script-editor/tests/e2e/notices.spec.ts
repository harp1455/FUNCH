import { test, expect } from '@playwright/test';
import type { Board } from '../../../../src/core/bulletins';

test('the notice tab schedules, previews, changes and cancels a post without publishing scripts', async ({ page }) => {
  const key = 'k'.repeat(32);
  const now = Date.parse('2027-01-01T00:00:00+09:00');
  let board: Board = { posts: [], etag: null, now };
  const writes: string[] = [];
  await page.route('https://scripts.test/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    expect(req.headers().authorization).toBe('Bearer ' + key);
    if (req.method() !== 'GET') writes.push(path);
    if (path === '/notices' && req.method() === 'PUT') {
      const e = req.postDataJSON();
      expect(e.base).toBe(board.etag);
      board = { posts: e.remove ? [] : [{ ...e.post, id: 'test', revision: 'r' + writes.length }], etag: String(writes.length), now };
    }
    return route.fulfill({ headers, json: path === '/notices' ? board : { scripts: [], run: null } });
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('./#/settings');
  await page.getByLabel('서버 주소').fill('scripts.test');
  await page.getByLabel('편집 열쇠').fill(key);
  await button('연결하기').click();
  await expect(page.locator('.srv-set [role=status]')).toContainText('연결했습니다');
  await page.goto('./');
  await page.getByRole('link', { name: '공지' }).click();
  await button('새 공지').click();
  await page.getByLabel('분류').selectOption('event');
  await page.getByLabel('제목').fill('주말 토벌');
  await page.getByLabel('본문').fill('주말 일정\n두 번째 줄');
  await page.getByLabel('게시 시각').fill('2027-01-02T10:30');
  await page.getByLabel('종료 시각').fill('2027-01-02T10:00');
  await button('미리보기').click();
  await expect(page.getByRole('alert')).toContainText('뒤여야');
  await page.getByLabel('종료 시각').fill('2027-01-02T12:00');
  await page.getByLabel('목록 상단에 고정').check();
  await page.getByLabel(/로비에서/).check();
  await button('미리보기').click();
  await expect(page.locator('.news-preview')).toContainText('두 번째 줄');
  expect(writes).toEqual([]);
  await button('예약 확정').click();
  await expect(page.locator('.news-editor section')).toContainText('주말 토벌');
  expect(board.posts[0]).toMatchObject({ start: Date.parse('2027-01-02T01:30Z'), kind: 'event', popup: true, pinned: true });
  await button('보기·수정').click();
  await page.getByLabel('제목').fill('일정 변경');
  await button('미리보기').click();
  await button('예약 확정').click();
  await expect(page.locator('.news-editor section')).toContainText('일정 변경');
  await button('예약 취소').click();
  await page.getByRole('dialog').getByRole('button', { name: '예약 취소' }).click();
  await expect(page.getByText('등록된 공지가 없습니다.')).toBeVisible();
  expect(writes).toEqual(['/notices','/notices','/notices']);
});
