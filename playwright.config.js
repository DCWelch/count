import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests', testMatch: 'browser.spec.js', workers: 1, timeout: 60000, expect: { timeout: 15000 },
  use: { baseURL: 'http://127.0.0.1:4173/count/', viewport: { width: 390, height: 844 }, browserName: 'chromium' },
  webServer: { command: 'node tests/server.mjs', url: 'http://127.0.0.1:4173/count/', env: { COUNT_EMULATORS: '1' }, reuseExistingServer: false }
});
