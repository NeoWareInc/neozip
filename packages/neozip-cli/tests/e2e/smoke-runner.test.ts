import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, makeTempDir, removeDir, runCli } from 'neozip-test-kit';
import {
  cliPackageVersion,
  expectArchiveCreated,
  hasSystemCommand,
  setupSuiteIsolation,
} from './_helpers';

describe('CLI smoke runner suite (replaces test-runner.js, 20 checks)', () => {
  setupSuiteIsolation();

  let suiteDir: string;
  let sampleArchive: string;
  let sampleDeflateArchive: string;
  let sampleFiles: string[];

  beforeAll(() => {
    suiteDir = realpathSync(makeTempDir('neozip-smoke-runner-'));
    sampleArchive = join(suiteDir, 'sample-archive.nzip');
    sampleDeflateArchive = join(suiteDir, 'sample-deflate.nzip');
    sampleFiles = [
      fixture('sample/references.txt'),
      fixture('sample/novel.txt'),
      fixture('sample/readings.bin'),
      fixture('sample/messages.txt'),
      fixture('sample/report.md'),
      fixture('sample/bitmap.bin'),
    ];
  });

  afterAll(() => {
    if (suiteDir) removeDir(suiteDir);
  });

  describe('Version commands (3 tests)', () => {
    for (const app of ['neozip', 'neounzip', 'neolist'] as const) {
      it(`${app} --version`, () => {
        const expectedVersion = cliPackageVersion();
        const res = runCli(app, ['--version'], { cwd: suiteDir });
        expect(res.code).toBe(0);
        expect(res.stdout).toContain(expectedVersion);
      });
    }
  });

  describe('Help commands (3 tests)', () => {
    for (const app of ['neozip', 'neounzip', 'neolist'] as const) {
      it(`${app} --help`, () => {
        const res = runCli(app, ['--help'], { cwd: suiteDir });
        expect(res.code).toBe(0);
        expect(res.stdout).toContain('Usage:');
        expect(res.stdout).toContain('Options:');
      });
    }
  });

  describe('Basic functionality — Sample Suite (5 tests)', () => {
    it('NeoZip: Sample Suite compression (zstd)', () => {
      const res = runCli('neozip', ['-j', sampleArchive, ...sampleFiles], { cwd: suiteDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(sampleArchive);
      expect(res.stdout).toContain('completed successfully');
    });

    it('NeoZip: Sample Suite compression (deflate)', () => {
      const res = runCli(
        'neozip',
        ['--compression', 'deflate', '-j', sampleDeflateArchive, ...sampleFiles],
        { cwd: suiteDir },
      );
      expect(res.code).toBe(0);
      expectArchiveCreated(sampleDeflateArchive);
      expect(res.stdout).toContain('completed successfully');
      expect(res.stdout).toContain('deflate');
    });

    it('NeoZip: Deflate archive integrity test', (ctx) => {
      const neoTest = runCli('neounzip', ['-t', sampleDeflateArchive], { cwd: suiteDir });
      expect(neoTest.code).toBe(0);
      expect(neoTest.stdout).toContain('No errors detected');

      if (!hasSystemCommand('unzip', ['-v'])) {
        ctx.skip('Info-ZIP unzip binary is not installed on PATH');
        return;
      }
      const unzipRes = spawnSync('unzip', ['-t', sampleDeflateArchive], {
        cwd: suiteDir,
        encoding: 'utf8',
      });
      expect(unzipRes.status).toBe(0);
      expect(unzipRes.stdout).toContain('testing:');
      expect(unzipRes.stdout).toContain('OK');
      expect(unzipRes.stdout).toContain('No errors detected');
    });

    it('NeoList: Sample Suite listing', () => {
      const res = runCli('neolist', [sampleArchive], { cwd: suiteDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('references.txt');
      expect(res.stdout).toContain('novel.txt');
      expect(res.stdout).toContain('readings.bin');
      expect(res.stdout.includes('Length') || res.stdout.includes('Method')).toBe(true);
    });

    it('NeoUnzip: Sample Suite extraction', () => {
      const extractDir = join(suiteDir, 'extracted');
      mkdirSync(extractDir, { recursive: true });
      const res = runCli('neounzip', [sampleArchive, extractDir], { cwd: suiteDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Extraction completed');

      for (const name of ['references.txt', 'novel.txt', 'readings.bin']) {
        const extractedPath = join(extractDir, name);
        expect(existsSync(extractedPath)).toBe(true);
        expect(readFileSync(extractedPath).equals(readFileSync(fixture(`sample/${name}`)))).toBe(true);
      }
    });
  });

  describe('Output formats — Sample Suite (7 tests)', () => {
    const formats = [
      { option: '-1', description: 'Filenames only' },
      { option: '-2', description: 'Filenames with header' },
      { option: '-T', description: 'Decimal time format' },
      { option: '-j', description: 'JSON format' },
      { option: '-s', description: 'Short format' },
      { option: '-u', description: 'Unix format' },
      { option: '-b', description: 'Basic format' },
    ] as const;

    for (const fmt of formats) {
      it(`NeoList: ${fmt.description} (${fmt.option})`, () => {
        const res = runCli('neolist', [fmt.option, sampleArchive], { cwd: suiteDir });
        expect(res.code).toBe(0);
        expect(res.stdout.length).toBeGreaterThan(0);
        expect(
          res.stdout.includes('references.txt') || res.stdout.includes('novel.txt') || res.stdout.includes('readings.bin'),
        ).toBe(true);
      });
    }
  });

  describe('Error handling (2 tests)', () => {
    it('NeoList: Invalid archive error', () => {
      const res = runCli('neolist', [join(suiteDir, 'nonexistent-archive.nzip')], { cwd: suiteDir });
      expect(res.code).not.toBe(0);
      expect(res.stderr.toLowerCase()).toContain('not found');
    });

    it('NeoZip: Missing arguments error', () => {
      const noArgs = runCli('neozip', [], { cwd: suiteDir });
      expect(noArgs.output).toContain('Usage:');

      const createNoFiles = runCli('neozip', ['create'], { cwd: suiteDir });
      expect(createNoFiles.code).not.toBe(0);
      expect(createNoFiles.output).toContain('Usage:');
    });
  });
});
