import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  fullyParallel: true,
  workers: 4,
  timeout: 20_000,
  expect: { timeout: 5_000 },
  forbidOnly: !!process.env.CI,
  globalSetup: './build.js',
  use: { viewport: { width: 1400, height: 800 }, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 800 } } },
    // The engine behind Safari.
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1400, height: 800 } } },
  ],
});
