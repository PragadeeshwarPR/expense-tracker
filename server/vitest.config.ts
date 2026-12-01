import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['./test/setup.ts'],
    // Integration tests share one PostgreSQL server (one throw-away database per file); run files sequentially to keep it simple.
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
