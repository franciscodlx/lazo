// The whole stack for Playwright, on its own ports and temp folders (never the dev build):
//   7336 family desk · 7337 albergue-norte · 7338 hospital-sur · 7339 puesto-xochimilco · 7335 Ayuda CDMX portal
// No model key: the end-to-end tests drive the pages' own forms, which need no AI.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const work = mkdtempSync(join(tmpdir(), 'lazo-e2e-'));
const env = {
  ...process.env,
  MUSE_API_KEY: '',
  // No model, ever: not Muse and not the fallback (ADR 0021), even if the shell exports them.
  LLM_FALLBACK_BASE_URL: '',
  LLM_FALLBACK_API_KEY: '',
  LLM_FALLBACK_MODEL: '',
  STAFF_PASSCODE: 'e2e-passcode-123',
  STAFF_DEMO_PASSCODE: 'e2e-judges-demo',
  LAZO_DESK_ORIGINS: 'http://localhost:7336',
  SITES_DIR: join(work, 'sites'),
  DATA_DIR: join(work, 'data'),
};
const places = [
  ['albergue-norte', 7337],
  ['hospital-sur', 7338],
  ['puesto-xochimilco', 7339],
];
const children = [];
const run = (args, extra) =>
  children.push(spawn('pnpm', args, { env: { ...env, ...extra }, stdio: 'inherit' }));
const healthy = async (port) => {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`http://localhost:${port}/healthz`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Nothing answered on port ${port}`);
};
const quiet = { stdio: ['ignore', 'ignore', 'inherit'], env };

execFileSync('pnpm', ['--filter', '@lazo/shelter', 'build:site', '--all'], quiet);
for (const [id, port] of places) {
  run(['--filter', '@lazo/shelter', 'exec', 'tsx', 'src/main/server.ts'], {
    SHELTER: id,
    PORT: String(port),
    SITE_DIR: join(work, 'sites', id),
    // Families without data (ADR 0020): one place sends texts, through the simulator.
    ...(id === 'hospital-sur'
      ? { SMS_PROVIDER: 'simulator', SMS_FROM: '+525599990000', SMS_DELIVER_EVERY_MS: '500' }
      : {}),
  });
}
await Promise.all(places.map(([, port]) => healthy(port)));
execFileSync('pnpm', ['--filter', '@lazo/desk', 'pin', '--directory', 'e2e'], quiet);
execFileSync('pnpm', ['--filter', '@lazo/desk', 'build:site', '--directory', 'e2e'], {
  ...quiet,
  env: { ...env, SITE_DIR: join(work, 'desk') },
});
run(['--filter', '@lazo/desk', 'start'], { PORT: '7336', SITE_DIR: join(work, 'desk'), DIRECTORY: 'e2e' });
await healthy(7336);
execFileSync('pnpm', ['--filter', '@lazo/portal', 'build:site', '--portal', 'e2e'], {
  ...quiet,
  env: { ...env, SITE_DIR: join(work, 'portal') },
});
run(['--filter', '@lazo/portal', 'start'], { PORT: '7335', SITE_DIR: join(work, 'portal'), PORTAL: 'e2e' });
await healthy(7335);
const stop = () => {
  for (const child of children) child.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
