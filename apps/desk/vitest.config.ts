import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    coverage: {
      provider: 'v8',
      include: [
        'src/**/*.ts',
        'site/src/lib/sweep.ts',
        'site/src/lib/requests.ts',
        'site/src/lib/directory.ts',
      ],
      exclude: ['src/server.ts'],
      thresholds: { lines: 90, functions: 90, branches: 85 },
    },
  },
});
