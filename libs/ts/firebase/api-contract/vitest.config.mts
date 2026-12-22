import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../../node_modules/.vite/libs/ts/firebase/api-contract',
  resolve: { tsconfigPaths: true },
  test: {
    name: 'api-contract',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../../../coverage/libs/ts/firebase/api-contract',
      provider: 'istanbul' as const, // same provider as CI's merged run
    },
  },
}));
