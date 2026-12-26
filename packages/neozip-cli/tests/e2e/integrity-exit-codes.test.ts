import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildZipBufferSync } from 'neozipkit/node';
import { runCli, useTempDir } from 'neozip-test-kit';
import { setupSuiteIsolation } from './_helpers';

const MERKLE_MISMATCH = 87;

function stampedArchive(content: string, digest: string): Buffer {
  return buildZipBufferSync([
    { name: 'a.txt', data: Buffer.from(content), method: 0 },
    {
      name: 'META-INF/TS-SUBMIT.NZIP',
      data: Buffer.from(JSON.stringify({ digest })),
      method: 0,
    },
  ]);
}

describe('integrity failures give a non-zero exit status', () => {
  setupSuiteIsolation();
  const makeDir = useTempDir('neozip-integrity-exit-');

  it('extract refuses an archive that no longer matches its proof, before writing', () => {
    const dir = makeDir();
    const archive = join(dir, 'tampered.nzip');
    const out = join(dir, 'out');
    writeFileSync(archive, stampedArchive('tampered', 'ab'.repeat(32)));

    const res = runCli('neozip', ['extract', '-o', archive, '-d', out]);
    expect(res.code).toBe(MERKLE_MISMATCH);
    expect(res.output).toContain('does not match the Merkle root');
    expect(existsSync(join(out, 'a.txt'))).toBe(false);

    const preVerified = runCli('neozip', ['extract', '-o', '-T', archive, '-d', out]);
    expect(preVerified.code).toBe(MERKLE_MISMATCH);
    expect(existsSync(join(out, 'a.txt'))).toBe(false);

    const test = runCli('neozip', ['test', archive]);
    expect(test.code).toBe(MERKLE_MISMATCH);

    const forced = runCli('neozip', ['extract', '-o', '--skip-blockchain', archive, '-d', out]);
    expect(forced.code).toBe(0);
    expect(readFileSync(join(out, 'a.txt'), 'utf8')).toBe('tampered');
  });

  it('extract fails when an entry fails its CRC-32', () => {
    const dir = makeDir();
    const archive = join(dir, 'corrupt.zip');
    const zip = Buffer.from(
      buildZipBufferSync([
        { name: 'bad.txt', data: Buffer.from('corrupt me'), method: 0 },
        { name: 'good.txt', data: Buffer.from('fine'), method: 0 },
      ])
    );
    zip[zip.indexOf('corrupt me')] ^= 0xff;
    writeFileSync(archive, zip);

    const res = runCli('neozip', ['extract', '-o', archive, '-d', join(dir, 'out')]);
    expect(res.code).toBe(1);
    expect(res.output).not.toContain('completed successfully');
    expect(readFileSync(join(dir, 'out', 'good.txt'), 'utf8')).toBe('fine');
  });
});
