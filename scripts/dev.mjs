// Everything, as in production but on one machine, each site on its own origin:
//   7331–7333 the three demo places · 7330 the family desk (pinned to the places' keys)
//   7334 Ayuda CDMX, a portal that is not Lazo and finds the places through the desk's directory
// Loads .env (MUSE_API_KEY turns on the site-funded AI router; STAFF_PASSCODE, or dev-passcode-123).
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
// Text messages are production-only, set per place (deploy --sms=<place>): a local run never sends real texts.
for (const key of Object.keys(process.env)) if (/^(SMS_|TWILIO_)/.test(key)) delete process.env[key];
const env = { ...process.env, STAFF_PASSCODE: process.env.STAFF_PASSCODE || 'dev-passcode-123' };
const places = [
  ['albergue-norte', 7331],
  ['hospital-sur', 7332],
  ['puesto-xochimilco', 7333],
];
const children = [];
const run = (args, extra) => {
  const child = spawn('pnpm', args, { env: { ...env, ...extra }, stdio: 'inherit' });
  children.push(child);
};
const healthy = async (port) => {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`http://localhost:${port}/healthz`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Nothing answered on port ${port}`);
};

execFileSync('pnpm', ['--filter', '@lazo/shelter', 'build:site', '--all'], { stdio: 'inherit', env });
for (const [id, port] of places)
  run(['--filter', '@lazo/shelter', 'exec', 'tsx', 'src/main/server.ts'], {
    SHELTER: id,
    PORT: String(port),
  });
await Promise.all(places.map(([, port]) => healthy(port)));
execFileSync('pnpm', ['--filter', '@lazo/desk', 'pin'], { stdio: 'inherit', env });
execFileSync('pnpm', ['--filter', '@lazo/desk', 'build:site'], { stdio: 'inherit', env });
run(['--filter', '@lazo/desk', 'start'], { PORT: '7330' });
await healthy(7330);
execFileSync('pnpm', ['--filter', '@lazo/portal', 'build:site'], { stdio: 'inherit', env });
run(['--filter', '@lazo/portal', 'start'], { PORT: '7334' });
await healthy(7334);
console.log(
  `\nLazo is running. Family desk: http://localhost:7330/  ·  places: :7331 :7332 :7333 (staff: /staff)  ·  Ayuda CDMX portal: http://localhost:7334/\n`,
);
const stop = () => {
  for (const child of children) child.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
