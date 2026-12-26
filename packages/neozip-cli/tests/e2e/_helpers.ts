import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  isolateNeozipEnv,
  makeTempDir,
  packageDir,
  removeDir,
  resolveBin,
  type IsolatedEnv,
} from 'neozip-test-kit';

/**
 * Assert that the CLI binaries are built before running E2E tests.
 * Supports both workspace builds (`dist/src/index.js`) and installed
 * tarballs on PATH when `NEOZIP_TEST_BINS=path` is set.
 */
export function assertBuiltBins(): void {
  const usingPath = process.env.NEOZIP_TEST_BINS === 'path';
  const usingOverride = Boolean(process.env.NEOZIP_BIN || process.env.NEOZIP_BIN_NEOZIP);

  if (!usingPath && !usingOverride) {
    const distEntry = join(packageDir('neozip-cli'), 'dist', 'src', 'index.js');
    if (!existsSync(distEntry)) {
      throw new Error(
        `Built CLI entry not found at ${distEntry} — run pnpm --filter neozip-cli build`,
      );
    }
  }

  for (const bin of ['neozip', 'neounzip', 'neolist'] as const) {
    resolveBin(bin);
  }
}

export function cliPackageVersion(): string {
  const pkgPath = join(packageDir('neozip-cli'), 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version: string };
  return pkg.version;
}

/**
 * Isolate NeoZip connection/profile env vars AND `TMPDIR` for the entire suite
 * so developer `~/.neozip` credentials are never read and parallel Vitest workers
 * never collide on `<basename>.tmp.<Date.now()>` in shared `os.tmpdir()`.
 */
export function setupSuiteIsolation(): void {
  let suiteIsolated: IsolatedEnv | undefined;
  let suiteTmpDir: string | undefined;
  let prevTmp: Record<string, string | undefined> = {};

  beforeAll(() => {
    assertBuiltBins();
    suiteIsolated = isolateNeozipEnv();
    suiteTmpDir = realpathSync(makeTempDir('neozip-e2e-tmpdir-'));
    prevTmp = {
      TMPDIR: process.env.TMPDIR,
      TMP: process.env.TMP,
      TEMP: process.env.TEMP,
    };
    process.env.TMPDIR = suiteTmpDir;
    process.env.TMP = suiteTmpDir;
    process.env.TEMP = suiteTmpDir;
  });

  afterAll(() => {
    for (const [k, v] of Object.entries(prevTmp)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    suiteIsolated?.restore();
    suiteIsolated = undefined;
    if (suiteTmpDir) {
      removeDir(suiteTmpDir);
      suiteTmpDir = undefined;
    }
  });
}

export function expectArchiveCreated(archivePath: string): void {
  expect(existsSync(archivePath), `Expected archive to exist: ${archivePath}`).toBe(true);
  expect(statSync(archivePath).size, `Expected archive to be non-empty: ${archivePath}`).toBeGreaterThan(0);
}

export function hasSystemCommand(cmd: string, args: string[] = ['-v']): boolean {
  const res = spawnSync(cmd, args, { stdio: 'pipe' });
  return !res.error;
}
