import { defineConfig } from 'vitest/config';
import { neozipVitestConfig } from 'neozip-test-kit/preset';

export default defineConfig(
  neozipVitestConfig({ name: 'neozip-connect-core', setupFiles: ['./vitest.setup.ts'] })
);
