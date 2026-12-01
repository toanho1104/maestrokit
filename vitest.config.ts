import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    exclude: ['fixtures/**', 'node_modules/**', 'dist/**'],
    // CLI and git-backed tests spawn processes; Windows runners are slow.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
