import { spawnSync } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';
import { describeCorpus, packageDir, useTempDir } from 'neozip-test-kit';

const PKG = packageDir('neozip-prune');
const TIMEOUT_MS = 30 * 60_000;

describeCorpus('small-business-templates', () => {
  const tempDir = useTempDir('nzd-corpus-gates-');

  test(
    'scripts/corpus.mjs verifies every set and passes its size gates',
    () => {
      expect(existsSync(join(PKG, 'dist', 'archive', 'create.js')), 'run pnpm build first').toBe(
        true
      );
      const res = spawnSync(process.execPath, ['scripts/corpus.mjs'], {
        cwd: PKG,
        env: { ...process.env, PRUNE_CORPUS_OUT: tempDir() },
        encoding: 'utf8',
        timeout: TIMEOUT_MS,
        maxBuffer: 64 * 1024 * 1024,
      });
      expect(res.error).toBeUndefined();
      expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
    },
    TIMEOUT_MS + 60_000
  );
});
