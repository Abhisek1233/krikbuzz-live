import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    testTimeout: 20000,
    hookTimeout: 20000,
    include: ['packages/*/test/**/*.test.js', 'apps/*/test/**/*.test.js'],
    fileParallelism: false,
  },
});
