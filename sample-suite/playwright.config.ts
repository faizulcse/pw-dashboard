import { defineConfig, devices } from '@playwright/test';

/**
 * Sample suite for developing and demonstrating pw-monitor. Every test builds
 * its page with page.setContent, so no network or app is needed.
 *
 * The credentials below are fake on purpose: pw-monitor must never show them.
 */
export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  fullyParallel: true,
  retries: 1,
  workers: 3,
  timeout: 10_000,
  expect: { timeout: 1_500 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: './playwright-report' }]],
  metadata: {
    testEnv: process.env.TEST_ENV ?? 'local',
    apiToken: 'FAKE-TOKEN-must-not-appear',
  },
  use: {
    baseURL: 'https://fake-user:FAKE-PASSWORD@sample.invalid/app?key=FAKE-KEY',
    httpCredentials: { username: 'fake-user', password: 'FAKE-PASSWORD' },
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 1_500,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'] } },
  ],
});
