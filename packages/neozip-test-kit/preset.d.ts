import type { ViteUserConfig } from 'vitest/config';

/**
 * Test tiers, selected with `NEOZIP_TEST_TIER` (comma-separated).
 * The default (`unit,integration`) is what `pnpm test` and CI run.
 */
export declare const TIERS: {
  readonly unit: readonly ['tests/unit/**/*.test.ts', 'tests/browser/**/*.test.ts', 'src/**/*.test.ts'];
  readonly integration: readonly ['tests/integration/**/*.test.ts', 'tests/roundtrip/**/*.test.ts'];
  readonly e2e: readonly ['tests/e2e/**/*.test.ts'];
  readonly corpus: readonly ['tests/corpus/**/*.test.ts'];
  readonly network: readonly ['tests/network/**/*.test.ts'];
};

export type Tier = keyof typeof TIERS;

export declare function selectedTiers(env?: string): Tier[];

export interface NeozipVitestOptions {
  /** Project name shown in Vitest output; defaults to the package directory name. */
  name?: string;
  testTimeout?: number;
  setupFiles?: string[];
  /** Extra Vitest `test` options merged over the defaults. */
  test?: Record<string, unknown>;
}

/** Shared Vitest config for every NeoZip package. */
export declare function neozipVitestConfig(opts?: NeozipVitestOptions): ViteUserConfig;
