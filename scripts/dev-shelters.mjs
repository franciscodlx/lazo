// Builds and runs the three demo shelters, each on its own origin (port), as in production:
//   7331 albergue-norte · 7332 hospital-sur · 7333 puesto-xochimilco
// Staff passcode: STAFF_PASSCODE from .env, or "dev-passcode-123".
import { spawn, execFileSync } from 'node:child_process';

const shelters = [
  ['albergue-norte', 7331],
  ['hospital-sur', 7332],
  ['puesto-xochimilco', 7333],
];
execFileSync('pnpm', ['--filter', '@lazo/shelter', 'build:site', '--all'], { stdio: 'inherit' });
for (const [id, port] of shelters) {
  const child = spawn(
    'pnpm',
    ['--filter', '@lazo/shelter', 'exec', 'tsx', '--env-file-if-exists=../../.env', 'src/main/server.ts'],
    {
      env: { STAFF_PASSCODE: 'dev-passcode-123', ...process.env, SHELTER: id, PORT: String(port) },
      stdio: 'inherit',
    },
  );
  process.on('exit', () => child.kill());
}
process.on('SIGINT', () => process.exit(0));
