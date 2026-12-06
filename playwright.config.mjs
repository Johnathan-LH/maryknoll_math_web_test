import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60000,
  workers: 1,
  fullyParallel: false,
  reporter: [
    ['list'],
    ['json', { outputFile: 'tests/results/e2e-results.json' }]
  ],
  use: {
    channel: 'chrome',
    baseURL: 'http://127.0.0.1:8787',
    headless: true,
    acceptDownloads: true
  },
  webServer: {
    command: 'node tools/serve.mjs',
    url: 'http://127.0.0.1:8787/',
    reuseExistingServer: !process.env.CI,
    timeout: 15000
  }
});
