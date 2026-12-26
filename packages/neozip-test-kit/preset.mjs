/**
 * Shared Vitest preset. Plain JavaScript so Node 22.15 can load package
 * vitest.config.mts files. Node 22.15 does not strip TypeScript.
 *
 * Test tiers, selected with `NEOZIP_TEST_TIER` (comma-separated).
 * The default (`unit,integration`) is what `pnpm test` and CI run.
 */

export const TIERS = {
  unit: ['tests/unit/**/*.test.ts', 'tests/browser/**/*.test.ts', 'src/**/*.test.ts'],
  integration: ['tests/integration/**/*.test.ts', 'tests/roundtrip/**/*.test.ts'],
  e2e: ['tests/e2e/**/*.test.ts'],
  corpus: ['tests/corpus/**/*.test.ts'],
  network: ['tests/network/**/*.test.ts'],
};

export function selectedTiers(env = process.env.NEOZIP_TEST_TIER) {
  const raw = (env ?? 'unit,integration').split(',').map((s) => s.trim()).filter(Boolean);
  if (raw.includes('all')) return Object.keys(TIERS);
  for (const t of raw) {
    if (!(t in TIERS)) {
      throw new Error(`Unknown NEOZIP_TEST_TIER "${t}" (expected ${Object.keys(TIERS).join(', ')}, all)`);
    }
  }
  return raw;
}

/** Shared Vitest config for every NeoZip package. */
export function neozipVitestConfig(opts = {}) {
  const include = selectedTiers().flatMap((t) => [...TIERS[t]]);
  return {
    test: {
      name: opts.name,
      environment: 'node',
      globals: true,
      include,
      exclude: ['**/node_modules/**', '**/dist/**'],
      testTimeout: opts.testTimeout ?? 60_000,
      hookTimeout: opts.testTimeout ?? 60_000,
      restoreMocks: true,
      setupFiles: opts.setupFiles,
      passWithNoTests: true,
      coverage: {
        provider: 'v8',
        include: ['src/**/*.ts'],
        exclude: ['src/**/*.test.ts', 'src/test-helpers/**', '**/*.d.ts'],
        reporter: ['text-summary', 'lcov'],
        reportsDirectory: 'coverage',
      },
      ...opts.test,
    },
  };
}
