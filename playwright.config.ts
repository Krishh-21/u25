import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests/e2e',
  globalSetup: './tests/e2e/prepare.ts',
  outputDir: './test-results',
  retries: 0,
  workers: 2,
  fullyParallel: false,
  timeout: 45_000,
  expect: { timeout: 6_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    browserName: 'chromium',
    viewport: { width: 1440, height: 960 },
    reducedMotion: 'reduce',
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
    // Member, mail and checkout journeys must not save credentials or private conversations on failure.
    screenshot: 'off',
    trace: 'off',
  },
})
