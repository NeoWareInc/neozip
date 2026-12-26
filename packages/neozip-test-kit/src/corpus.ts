import { relative } from 'node:path';
import { describe } from 'vitest';
import { externalSet, type ExternalSet } from './core.mjs';

export {
  corpusDir,
  externalCorpusRoot,
  externalSet,
  externalSetNames,
  fixture,
  type ExternalSet,
  type ExternalSetInfo,
} from './core.mjs';

const warned = new Set<string>();

/**
 * `describe` block that runs only when the external set is present. A missing
 * set is skipped with a visible reason instead of silently passing.
 */
export function describeCorpus(name: string, fn: (set: ExternalSet) => void): void {
  const set = externalSet(name);
  if (set.available) {
    describe(`corpus:${name}`, () => fn(set));
    return;
  }
  if (!warned.has(name)) {
    warned.add(name);
    console.warn(
      `[neozip-test-kit] corpus set "${name}" not found at ${relative(process.cwd(), set.dir) || set.dir}; skipping (pnpm corpus:list)`,
    );
  }
  describe.skip(`corpus:${name} (missing: ${set.dir})`, () => fn(set));
}
