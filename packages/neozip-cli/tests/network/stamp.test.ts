import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, runCli, useTempDir } from 'neozip-test-kit';
import { requireConnectionReady } from '../../src/connection/cli-guidance';
import { assertBuiltBins, expectArchiveCreated } from '../e2e/_helpers';

describe('Token Service timestamp network round-trip (replaces test:stamp)', () => {
  const makeDir = useTempDir('neozip-network-stamp-');

  beforeAll(() => {
    assertBuiltBins();
  });

  it('creates a Token Service timestamped archive (-ts), lists metadata, and verifies via neounzip -t', () => {
    const notReady = requireConnectionReady('Token Service timestamping (-ts)', 'tokenService');
    if (notReady) {
      throw new Error(
        'No Token Service connection configured — run neozip connect before running test:network',
      );
    }

    const dir = realpathSync(makeDir());
    const archive = join(dir, 'stamped.nzip');
    const inputs = [fixture('small/test-sm/file-sm.txt'), fixture('small/test-sm/file-sm2.txt')];

    const created = runCli('neozip', ['-ts', '-j', archive, ...inputs], {
      cwd: dir,
      timeoutMs: 120_000,
    });
    expect(created.code).toBe(0);
    expectArchiveCreated(archive);

    const listed = runCli('neolist', [archive], { cwd: dir });
    expect(listed.code).toBe(0);
    expect(listed.stdout).toContain('file-sm.txt');

    const verified = runCli('neounzip', ['-t', archive], { cwd: dir, timeoutMs: 60_000 });
    expect(verified.code).toBe(0);
  });
});
