import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@maple/firebase/integration-test-utils': path.resolve(
        import.meta.dirname,
        '../../libs/firebase/integration-test-utils/src/index.ts'
      ),
      '@maple/firebase/etsy-test-mock-server': path.resolve(
        import.meta.dirname,
        '../../libs/firebase/etsy-test-mock-server/src/index.ts'
      ),
      '@maple/ts/firebase/api-contract': path.resolve(
        import.meta.dirname,
        '../../libs/ts/firebase/api-contract/src/index.ts'
      ),
      '@maple/ts/firebase/api-types': path.resolve(
        import.meta.dirname,
        '../../libs/ts/firebase/api-types/src/index.ts'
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
    // etsy-inventory-sync waits on triggers across codebases (see
    // TRIGGER_SUITE_TEST_TIMEOUT_MS in integration-test-utils).
    testTimeout: 120000,
    hookTimeout: 30000,
    fileParallelism: false,
    sequence: {
      concurrent: false,
    },
  },
});
