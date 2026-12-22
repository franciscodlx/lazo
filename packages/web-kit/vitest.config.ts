import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/describe.ts', 'src/verify.ts', 'src/handoff.ts', 'src/agent-args.ts', 'src/i18n.ts'],
      thresholds: { lines: 95, functions: 95, branches: 90 },
    },
  },
});
