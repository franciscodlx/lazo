import { defineConfig, devices } from '@playwright/test';

const PORT = 7339;
const DATA_DIR = `${process.env['TMPDIR'] ?? '/tmp'}/lazo-e2e-${Date.now()}`;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'pnpm --filter @lazo/shelter e2e:server',
    url: `http://localhost:${PORT}/healthz`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { PORT: String(PORT), DATA_DIR, STAFF_PASSCODE: 'e2e-passcode-123', SHELTER: 'albergue-norte' },
  },
});
