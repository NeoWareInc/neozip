import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveBin, runCli, useTempDir } from 'neozip-test-kit';
import {
  cliPackageVersion,
  expectArchiveCreated,
  setupSuiteIsolation,
} from './_helpers';

describe('installed CLI binaries (replaces test-package.js)', () => {
  setupSuiteIsolation();
  const makeDir = useTempDir('neozip-installed-bins-');

  it('resolves neozip, neounzip, and neolist binaries', () => {
    for (const bin of ['neozip', 'neounzip', 'neolist'] as const) {
      const cmd = resolveBin(bin);
      expect(cmd.length).toBeGreaterThan(0);
    }
  });

  it('reports package.json version across neozip, neounzip, and neolist', () => {
    const expected = cliPackageVersion();
    for (const bin of ['neozip', 'neounzip', 'neolist'] as const) {
      const res = runCli(bin, ['--version']);
      expect(res.code).toBe(0);
      expect(res.stdout).toContain(expected);
    }
  });

  it('displays help text for neozip, neounzip, and neolist', () => {
    for (const bin of ['neozip', 'neounzip', 'neolist'] as const) {
      const res = runCli(bin, ['--help']);
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Usage:');
      expect(res.stdout).toContain('Options:');
    }
  });

  it('completes a create -> list -> extract round trip', () => {
    const dir = realpathSync(makeDir());
    const inputFile = join(dir, 'test.txt');
    const archive = join(dir, 'test.nzip');
    const extractDir = join(dir, 'extracted');
    mkdirSync(extractDir, { recursive: true });
    writeFileSync(inputFile, 'Hello, World!');

    const created = runCli('neozip', ['-j', archive, inputFile], { cwd: dir });
    expect(created.code).toBe(0);
    expectArchiveCreated(archive);

    const listed = runCli('neolist', [archive], { cwd: dir });
    expect(listed.code).toBe(0);
    expect(listed.stdout).toContain('test.txt');

    const extracted = runCli('neounzip', ['-o', '-j', archive, extractDir], { cwd: dir });
    expect(extracted.code).toBe(0);
    const outFile = join(extractDir, 'test.txt');
    expect(existsSync(outFile)).toBe(true);
    expect(readFileSync(outFile, 'utf8')).toBe('Hello, World!');
  });

  it('creates and tests a zstd-compressed archive', () => {
    const dir = realpathSync(makeDir());
    const inputFile = join(dir, 'compress-test.txt');
    const archive = join(dir, 'compressed.nzip');
    writeFileSync(inputFile, 'A'.repeat(1000));

    const created = runCli('neozip', ['--compression', 'zstd', '-j', archive, inputFile], { cwd: dir });
    expect(created.code).toBe(0);
    expectArchiveCreated(archive);

    const tested = runCli('neozip', ['test', archive], { cwd: dir });
    expect(tested.code).toBe(0);
  });

  it('exposes blockchain flags in create help output', () => {
    const res = runCli('neozip', ['create', '--help']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('--blockchain');
    expect(res.stdout).toContain('--timestamp');
  });
});
