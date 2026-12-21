import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'site/src/lib/describe.ts'],
      exclude: ['src/main/**'],
      thresholds: { lines: 90, functions: 90, branches: 85 },
    },
  },
});
