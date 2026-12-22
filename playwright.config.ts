import { defineConfig, devices } from '@playwright/test';
import { E2E } from './e2e/stack.ts';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'node scripts/e2e-stack.mjs',
    url: `${E2E.portal}/healthz`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
