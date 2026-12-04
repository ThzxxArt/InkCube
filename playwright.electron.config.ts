import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/electron',
  globalSetup: './tests/electron/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  reporter: 'line',
  expect: {
    timeout: 10_000,
  },
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
})
