import { defineConfig } from 'vitest/config';
import { neozipVitestConfig } from 'neozip-test-kit/preset';

export default defineConfig(
  neozipVitestConfig({
    name: 'neozip-cli',
    testTimeout: 120_000,
  }),
);
