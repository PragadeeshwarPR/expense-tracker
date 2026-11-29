import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['./test/setup.ts'],
    // Integration tests share one MongoDB; run files sequentially to keep databases isolated & simple.
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
