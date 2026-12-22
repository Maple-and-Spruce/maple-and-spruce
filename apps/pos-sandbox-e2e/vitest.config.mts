import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@maple/firebase/integration-test-utils': path.resolve(
        import.meta.dirname,
        '../../libs/firebase/integration-test-utils/src/index.ts'
      ),
      '@maple/firebase/square': path.resolve(
        import.meta.dirname,
        '../../libs/firebase/square/src/index.ts'
      ),
      '@maple/ts/domain': path.resolve(
        import.meta.dirname,
        '../../libs/ts/domain/src/index.ts'
      ),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    root: path.resolve(import.meta.dirname),
    include: ['src/**/*.spec.ts'],
    setupFiles: ['../../libs/firebase/integration-test-utils/src/lib/setup.ts'],
    // Real Square sandbox round-trips (catalog create, order + payment,
    // customer fetch) plus the two async Firestore-trigger hops are slower
    // than the mock-backed suites — give each test generous headroom.
    testTimeout: 120000,
    fileParallelism: false,
    sequence: {
      concurrent: false,
    },
  },
});
