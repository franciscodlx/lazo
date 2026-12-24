// Builds and runs the three demo shelters, each on its own origin (port), as in production:
//   7331 albergue-norte · 7332 hospital-sur · 7333 puesto-xochimilco
// Staff passcode: STAFF_PASSCODE from .env (the same for the three demo shelters), or "dev-passcode-123".
import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

// .env wins; the dev passcode is only a fallback when STAFF_PASSCODE is missing or empty.
if (existsSync('.env')) process.loadEnvFile('.env');
// Text messages are production-only, set per place (deploy --sms=<place>): a local run never sends real texts.
for (const key of Object.keys(process.env)) if (/^(SMS_|TWILIO_)/.test(key)) delete process.env[key];
const staffPasscode = process.env.STAFF_PASSCODE || 'dev-passcode-123';

const shelters = [
  ['albergue-norte', 7331],
  ['hospital-sur', 7332],
  ['puesto-xochimilco', 7333],
];
execFileSync('pnpm', ['--filter', '@lazo/shelter', 'build:site', '--all'], { stdio: 'inherit' });
for (const [id, port] of shelters) {
  const child = spawn('pnpm', ['--filter', '@lazo/shelter', 'exec', 'tsx', 'src/main/server.ts'], {
    env: { ...process.env, STAFF_PASSCODE: staffPasscode, SHELTER: id, PORT: String(port) },
    stdio: 'inherit',
  });
  process.on('exit', () => child.kill());
}
console.log(
  `Staff passcode: ${staffPasscode === 'dev-passcode-123' ? 'dev-passcode-123 (dev default)' : 'from .env'}`,
);
process.on('SIGINT', () => process.exit(0));
