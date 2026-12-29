/** Ports and secrets of scripts/e2e-stack.mjs (test-only). */
export const E2E = {
  desk: 'http://localhost:7336',
  portal: 'http://localhost:7335',
  norte: 'http://localhost:7337',
  sur: 'http://localhost:7338',
  xochimilco: 'http://localhost:7339',
  passcode: 'e2e-passcode-123',
  demoPasscode: 'e2e-judges-demo',
} as const;
