import { defineConfig, devices } from '@playwright/test';
import { E2E } from './e2e/stack.ts';

/** `pnpm screenshots`: regenerates docs/screenshots/ from the same isolated stack as E2E. */
export default defineConfig({
  testDir: 'e2e-screenshots',
  workers: 1,
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 },
  webServer: {
    command: 'node scripts/e2e-stack.mjs',
    url: `${E2E.desk}/healthz`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
