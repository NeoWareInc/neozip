import { defineConfig } from 'vitest/config';

// Runs every package's tests in one Vitest process. Tiers are chosen with
// NEOZIP_TEST_TIER (see packages/neozip-test-kit/preset.mjs and docs/TESTING.md).
export default defineConfig({
  test: {
    projects: ['packages/*/vitest.config.mts'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/test-helpers/**', '**/*.d.ts', 'packages/neozip-test-kit/**'],
      reporter: ['text-summary', 'lcov'],
      reportsDirectory: 'coverage',
    },
  },
});
