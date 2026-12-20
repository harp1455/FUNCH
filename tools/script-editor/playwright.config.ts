import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  use: { ...devices['Pixel 7'], baseURL: 'http://localhost:4317/', trace: 'off', acceptDownloads: true },
  projects: [{ name: 'phone', use: { browserName: 'chromium', viewport: { width: 390, height: 844 } } }],
  webServer: { command: 'npm run preview', url: 'http://localhost:4317/', reuseExistingServer: true, timeout: 30_000 },
});
