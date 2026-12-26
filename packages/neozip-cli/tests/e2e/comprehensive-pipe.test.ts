import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, removeDir, resolveBin, runCli } from 'neozip-test-kit';
import { expectArchiveCreated, setupSuiteIsolation } from './_helpers';

function runNeounzipBytes(args: string[], cwd: string): { code: number; stdout: Buffer; stderr: string } {
  const [cmd, ...prefix] = resolveBin('neounzip');
  const res = spawnSync(cmd, [...prefix, ...args], {
    cwd,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  if (res.error) throw res.error;
  return {
    code: res.status ?? -1,
    stdout: res.stdout ?? Buffer.alloc(0),
    stderr: (res.stderr ?? Buffer.alloc(0)).toString('utf8'),
  };
}

describe('Pipe to Stdout (-p) Comprehensive Tests (19 checks)', () => {
  setupSuiteIsolation();

  let workDir: string;
  let testDir: string;
  let archiveDir: string;
  const binaryBytes = Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe, 0xfd]);

  beforeAll(() => {
    workDir = realpathSync(makeTempDir('neozip-comp-pipe-'));
    testDir = join(workDir, 'test-data');
    archiveDir = join(workDir, 'archives');
    mkdirSync(join(testDir, 'subdir'), { recursive: true });
    mkdirSync(archiveDir, { recursive: true });

    writeFileSync(join(testDir, 'file1.txt'), 'File 1 content\n');
    writeFileSync(join(testDir, 'file2.txt'), 'File 2 content\n');
    writeFileSync(join(testDir, 'file3.log'), 'Log file content\n');
    writeFileSync(join(testDir, 'data.json'), '{"test": "data", "value": 123}\n');
    writeFileSync(join(testDir, 'binary.bin'), binaryBytes);
    writeFileSync(join(testDir, 'large.txt'), `${'A'.repeat(10_000)}\n`);
    writeFileSync(join(testDir, 'subdir', 'nested.txt'), 'Nested file content\n');

    const basicRes = runCli(
      'neozip',
      ['-j', join(archiveDir, 'basic.nzip'), join(testDir, 'file1.txt'), join(testDir, 'file2.txt')],
      { cwd: workDir },
    );
    expect(basicRes.code, `basic.nzip failed: ${basicRes.output}`).toBe(0);
    expectArchiveCreated(join(archiveDir, 'basic.nzip'));

    const mixedFiles = readdirSync(testDir)
      .filter((f) => /\.(txt|log|json)$/.test(f))
      .map((f) => join(testDir, f));
    expect(
      runCli('neozip', ['-j', join(archiveDir, 'mixed.nzip'), ...mixedFiles], { cwd: workDir }).code,
    ).toBe(0);
    expectArchiveCreated(join(archiveDir, 'mixed.nzip'));

    expect(
      runCli('neozip', ['-r', join(archiveDir, 'recursive.nzip'), 'test-data'], { cwd: workDir })
        .code,
    ).toBe(0);
    expectArchiveCreated(join(archiveDir, 'recursive.nzip'));

    expect(
      runCli(
        'neozip',
        [
          '-j',
          '--encrypt',
          '-P',
          'test123',
          join(archiveDir, 'encrypted.nzip'),
          join(testDir, 'file1.txt'),
          join(testDir, 'file2.txt'),
        ],
        { cwd: workDir },
      ).code,
    ).toBe(0);
    expectArchiveCreated(join(archiveDir, 'encrypted.nzip'));

    expect(
      runCli('neozip', ['-j', join(archiveDir, 'binary.nzip'), join(testDir, 'binary.bin')], {
        cwd: workDir,
      }).code,
    ).toBe(0);
    expectArchiveCreated(join(archiveDir, 'binary.nzip'));

    expect(
      runCli('neozip', ['-j', join(archiveDir, 'large.nzip'), join(testDir, 'large.txt')], {
        cwd: workDir,
      }).code,
    ).toBe(0);
    expectArchiveCreated(join(archiveDir, 'large.nzip'));
  });

  afterAll(() => {
    if (workDir) removeDir(workDir);
  });

  describe('basic pipe tests (4 tests)', () => {
    it('Pipe single file without pattern', () => {
      const res = runCli('neounzip', ['-p', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('File 1 content');
      expect(res.stdout).toContain('File 2 content');
    });

    it('Pipe single file with exact pattern', () => {
      const res = runCli('neounzip', ['-p', join(archiveDir, 'basic.nzip'), 'file1.txt'], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('File 1 content');
      expect(res.stdout).not.toContain('File 2 content');
    });

    it('Pipe single file with partial pattern', () => {
      const res = runCli('neounzip', ['-p', join(archiveDir, 'basic.nzip'), 'file1'], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('File 1 content');
    });

    it('Pipe non-existent file (should produce no output)', () => {
      const res = runCli('neounzip', ['-p', join(archiveDir, 'basic.nzip'), 'nonexistent.txt'], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout.trim()).toBe('');
    });
  });

  describe('pattern matching tests (3 tests)', () => {
    it('Pattern matching with wildcard-like behavior', () => {
      const res = runCli('neounzip', ['-p', join(archiveDir, 'mixed.nzip'), 'file'], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('File 1');
      expect(res.stdout).toContain('File 2');
      expect(res.stdout).toContain('Log file');
    });

    it('Pattern matching specific extension', () => {
      const res = runCli('neounzip', ['-p', join(archiveDir, 'mixed.nzip'), '.txt'], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('File 1');
      expect(res.stdout).toContain('File 2');
      expect(res.stdout).not.toContain('Log file');
    });

    it('Pattern matching case sensitivity', () => {
      const res = runCli('neounzip', ['-p', join(archiveDir, 'basic.nzip'), 'FILE1.TXT'], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout.includes('File 1 content') || res.stdout.trim().length === 0).toBe(true);
    });
  });

  describe('multiple files tests (2 tests)', () => {
    it('Pipe multiple files with multiple patterns', () => {
      const res = runCli(
        'neounzip',
        ['-p', join(archiveDir, 'mixed.nzip'), 'file1.txt', 'file2.txt'],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('File 1 content');
      expect(res.stdout).toContain('File 2 content');
    });

    it('Pipe all files from archive', () => {
      const res = runCli('neounzip', ['-p', join(archiveDir, 'mixed.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('File 1 content');
      expect(res.stdout).toContain('File 2 content');
      expect(res.stdout).toContain('Log file');
      expect(res.stdout).toContain('"test"');
    });
  });

  describe('encrypted files tests (3 tests)', () => {
    it('Pipe encrypted file with correct password', () => {
      const res = runCli(
        'neounzip',
        ['-p', '--password', 'test123', join(archiveDir, 'encrypted.nzip'), 'file1.txt'],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('File 1 content');
    });

    it('Pipe encrypted file without password (should fail)', () => {
      const res = runCli(
        'neounzip',
        ['-p', join(archiveDir, 'encrypted.nzip'), 'file1.txt'],
        { cwd: workDir },
      );
      expect(res.code).not.toBe(0);
      expect(res.output.toLowerCase()).toMatch(/password|encrypted|error/);
    });

    it('Pipe encrypted file with wrong password (should fail)', () => {
      const res = runCli(
        'neounzip',
        ['-p', '--password', 'wrongpass', join(archiveDir, 'encrypted.nzip'), 'file1.txt'],
        { cwd: workDir },
      );
      expect(res.code).not.toBe(0);
      expect(res.output.toLowerCase()).toMatch(/password|incorrect|failed|error/);
    });
  });

  describe('filtering tests (3 tests)', () => {
    it('Pipe with include pattern', () => {
      const res = runCli('neounzip', ['-p', '-i', '*.txt', join(archiveDir, 'mixed.nzip')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('File 1');
      expect(res.stdout).toContain('File 2');
      expect(res.stdout).not.toContain('Log file');
      expect(res.stdout).not.toContain('"test"');
    });

    it('Pipe with exclude pattern', () => {
      const res = runCli('neounzip', ['-p', '-x', '*.log', join(archiveDir, 'mixed.nzip')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('File 1');
      expect(res.stdout).toContain('File 2');
      expect(res.stdout).not.toContain('Log file');
      expect(res.stdout).toContain('"test"');
    });

    it('Pipe with include and exclude patterns', () => {
      const res = runCli(
        'neounzip',
        ['-p', '-i', '*.txt', '-x', 'file2.txt', join(archiveDir, 'mixed.nzip')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('File 1 content');
      expect(res.stdout).not.toContain('File 2 content');
    });
  });

  describe('edge cases tests (4 tests)', () => {
    it('Pipe binary file', () => {
      const res = runNeounzipBytes(['-p', join(archiveDir, 'binary.nzip'), 'binary.bin'], workDir);
      expect(res.code).toBe(0);
      expect(res.stdout.equals(binaryBytes)).toBe(true);
    });

    it('Pipe large file', () => {
      const res = runCli('neounzip', ['-p', join(archiveDir, 'large.nzip'), 'large.txt'], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout.length).toBeGreaterThanOrEqual(10_000);
      expect(res.stdout).toContain('A');
    });

    it('Pipe with recursive archive (nested files)', () => {
      const res = runCli('neounzip', ['-p', join(archiveDir, 'recursive.nzip'), 'nested.txt'], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Nested file content');
    });

    it('Pipe with quiet mode (should still output file content)', () => {
      const res = runCli('neounzip', ['-p', '-q', join(archiveDir, 'basic.nzip'), 'file1.txt'], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('File 1 content');
      expect(res.stdout.toLowerCase()).not.toContain('archive:');
    });
  });
});
