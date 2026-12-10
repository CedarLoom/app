import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: process.env['CI'] !== undefined,
  // The screenshots are those of CI's Linux runner: other systems render fonts differently, so only CI compares them.
  ignoreSnapshots: process.env['CI'] === undefined,
  // A missing baseline is written beside the test and fails it, so CI's artifact holds it.
  updateSnapshots: 'missing',
  reporter: 'list',
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
  ],
});
