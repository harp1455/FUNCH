// The editor app's own update (src/ui/AppUpdate.tsx) with a stand-in for the Android plugin.
import { expect, test, type Page } from '@playwright/test';

const EVIDENCE = new URL('../../../../production/qa/evidence/script-editor/', import.meta.url).pathname;

/** Lets the stand-in's downloads finish (stub with `hold`). */
const finishDownloads = (page: Page) => page.evaluate(() => (window as unknown as { __finish: () => void }).__finish());

type Calls = { downloads: { url: string; sha256: string }[]; installs: number; settings: number };

/** A stand-in updater: installed build `installed`, latest.json naming `latestBuild`, install allowed or not. */
async function stub(page: Page, opts: { installed: number; latestBuild: number; canInstall: boolean; hold?: boolean }) {
  await page.addInitScript(o => {
    const calls = { downloads: [] as { url: string; sha256: string }[], installs: 0, settings: 0 };
    let allowed = o.canInstall;
    const waiting: (() => void)[] = [];
    (window as unknown as { __finish: () => void }).__finish = () => waiting.splice(0).forEach(f => f());
    (window as unknown as { __calls: typeof calls }).__calls = calls;
    (window as unknown as { __editorUpdater: unknown }).__editorUpdater = {
      installedBuild: async () => o.installed,
      canInstall: async () => allowed,
      fetchText: async () => JSON.stringify({ build: o.latestBuild, version: `0.1.${o.latestBuild}`, commit: 'abc1234', apk: `funch-script-editor-${o.latestBuild}.apk`, sha256: 'b'.repeat(64), size: 3_145_728 }),
      download: async (url: string, sha256: string, onProgress: (d: number, t: number) => void) => { calls.downloads.push({ url, sha256 }); onProgress(50, 100); if (o.hold) await new Promise<void>(ok => waiting.push(ok)); onProgress(100, 100); },
      install: async () => { calls.installs++; },
      openInstallSettings: async () => { calls.settings++; allowed = true; },
    };
  }, opts);
}

const calls = (page: Page) => page.evaluate(() => (window as unknown as { __calls: Calls }).__calls);

test('offers a newer build at launch, downloads it and opens the installer', async ({ page }) => {
  await stub(page, { installed: 30, latestBuild: 41, canInstall: true });
  await page.goto('./');
  const sheet = page.getByRole('dialog', { name: '새 버전이 있습니다' });
  await expect(sheet).toContainText('빌드 41 (지금 30)');
  await expect(sheet).toContainText('대본은 그대로 남습니다');
  await page.screenshot({ path: `${EVIDENCE}2026-12-21-update-offer.jpg`, type: 'jpeg', quality: 80 });
  await sheet.getByRole('button', { name: '업데이트' }).click();
  await expect(sheet).toContainText('설치 화면이 열렸습니다');
  const c = await calls(page);
  expect(c.downloads).toEqual([{ url: 'https://github.com/harp1455/FUNCH/releases/download/script-editor-latest/funch-script-editor-41.apk', sha256: 'b'.repeat(64) }]);
  expect(c.installs).toBe(1);
});

test('asks to allow installs first, then installs', async ({ page }) => {
  await stub(page, { installed: 30, latestBuild: 41, canInstall: false });
  await page.goto('./');
  const sheet = page.getByRole('dialog', { name: '새 버전이 있습니다' });
  await sheet.getByRole('button', { name: '업데이트' }).click();
  await expect(sheet).toContainText('출처를 알 수 없는 앱 설치');
  await sheet.getByRole('button', { name: '설정 열기' }).click();
  await sheet.getByRole('button', { name: '다시 시도' }).click();
  await expect(sheet).toContainText('설치 화면이 열렸습니다');
  expect((await calls(page)).installs).toBe(1);
});

test('says nothing when the app is the newest, and the settings check says so', async ({ page }) => {
  await stub(page, { installed: 41, latestBuild: 41, canInstall: true });
  await page.goto('./');
  await page.waitForTimeout(500);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('./#/settings');
  await expect(page.getByText('빌드 41.')).toBeVisible();
  await page.getByRole('button', { name: '업데이트 확인' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${EVIDENCE}2026-12-21-update-settings.jpg`, type: 'jpeg', quality: 80 });
  await page.getByRole('button', { name: '업데이트 확인' }).click();
  await expect(page.locator('.toast')).toHaveText('지금 앱이 최신입니다');
});

test('나중에 during the download ends the update: no installer opens when the download finishes', async ({ page }) => {
  await stub(page, { installed: 30, latestBuild: 41, canInstall: true, hold: true });
  await page.goto('./');
  const sheet = page.getByRole('dialog', { name: '새 버전이 있습니다' });
  await sheet.getByRole('button', { name: '업데이트' }).click();
  await expect(sheet).toContainText('받는 중… 50%');
  await sheet.getByRole('button', { name: '나중에' }).click();
  await expect(sheet).toHaveCount(0);
  await finishDownloads(page);
  await page.waitForTimeout(300);
  expect((await calls(page)).installs).toBe(0);

  // asked for again from the settings, it starts over from the offer
  await page.goto('./#/settings');
  await page.getByRole('button', { name: '업데이트 확인' }).click();
  await sheet.getByRole('button', { name: '업데이트' }).click();
  await expect(sheet).toContainText('받는 중… 50%');
  await finishDownloads(page);
  await expect(sheet).toContainText('설치 화면이 열렸습니다');
  expect((await calls(page)).installs).toBe(1);
});
