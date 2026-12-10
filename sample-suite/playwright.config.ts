import { defineConfig, devices } from '@playwright/test';

/**
 * SLOW_MO=<ms> runs every browser action in slow motion (for watching a run,
 * e.g. with --headed). Timeouts are stretched by the same amount so the
 * tests fail the same way they do at full speed.
 */
const slowMo = Number(process.env.SLOW_MO ?? 0);
const stretch = (ms: number) => (slowMo ? ms + slowMo * 20 : ms);

/**
 * Sample suite for developing and demonstrating pw-dashboard. Every test builds
 * its page with page.setContent, so no network or app is needed.
 *
 * The credentials below are fake on purpose: pw-dashboard must never show them.
 */
export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  fullyParallel: true,
  retries: 1,
  workers: 3,
  timeout: stretch(10_000),
  expect: { timeout: stretch(1_500) },
  reporter: [['list'], ['html', { open: 'never', outputFolder: './playwright-report' }]],
  metadata: {
    testEnv: process.env.TEST_ENV ?? 'local',
    // Shows a variable added in the dashboard's Run dialog on the Configuration page.
    sampleVar: process.env.SAMPLE_VAR ?? 'not set',
    apiToken: 'FAKE-TOKEN-must-not-appear',
  },
  use: {
    baseURL: 'https://fake-user:FAKE-PASSWORD@sample.invalid/app?key=FAKE-KEY',
    httpCredentials: { username: 'fake-user', password: 'FAKE-PASSWORD' },
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: stretch(1_500),
    launchOptions: { slowMo },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'] } },
  ],
});
