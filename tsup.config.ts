import { defineConfig } from 'tsup';

// Two entries so dist/cli.js holds only the Node guard and loads dist/main.js lazily.
export default defineConfig({
  entry: { cli: 'src/cli.ts', main: 'src/main.ts' },
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  splitting: true,
  clean: true,
  sourcemap: false,
  dts: false,
  outDir: 'dist',
});
