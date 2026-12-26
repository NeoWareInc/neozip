import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, removeDir, runCli } from 'neozip-test-kit';
import { expectArchiveCreated, setupSuiteIsolation } from './_helpers';

describe('NeoUnzip Comprehensive Options', () => {
  setupSuiteIsolation();

  let workDir: string;
  let testDir: string;
  let archiveDir: string;
  let outDir: string;

  function expectExtracted(dir: string, files: string[]): void {
    for (const file of files) {
      expect(existsSync(join(dir, file)), `Expected extracted file: ${join(dir, file)}`).toBe(true);
    }
  }

  beforeAll(() => {
    workDir = realpathSync(makeTempDir('neozip-comp-neounzip-'));
    testDir = join(workDir, 'test-data');
    archiveDir = join(workDir, 'archives');
    outDir = join(workDir, 'output');
    mkdirSync(join(testDir, 'subdir'), { recursive: true });
    mkdirSync(archiveDir, { recursive: true });
    mkdirSync(outDir, { recursive: true });

    writeFileSync(join(testDir, 'file1.txt'), 'File 1 content\n');
    writeFileSync(join(testDir, 'file2.txt'), 'File 2 content\n');
    writeFileSync(join(testDir, 'file3.log'), 'Log content\n');
    writeFileSync(join(testDir, 'data.json'), '{"test": "data"}\n');
    writeFileSync(join(testDir, 'subdir', 'nested.txt'), 'Nested content\n');

    const basic = runCli(
      'neozip',
      ['-j', join(archiveDir, 'basic.nzip'), join(testDir, 'file1.txt'), join(testDir, 'file2.txt')],
      { cwd: workDir },
    );
    expect(basic.code).toBe(0);
    expectArchiveCreated(join(archiveDir, 'basic.nzip'));

    const recursive = runCli('neozip', ['-r', join(archiveDir, 'recursive.nzip'), 'test-data'], {
      cwd: workDir,
    });
    expect(recursive.code).toBe(0);
    expectArchiveCreated(join(archiveDir, 'recursive.nzip'));

    const pkzip = runCli(
      'neozip',
      ['-j', '--encrypt', '-P', 'test123', join(archiveDir, 'pkzip.nzip'), join(testDir, 'file1.txt')],
      { cwd: workDir },
    );
    expect(pkzip.code).toBe(0);
    expectArchiveCreated(join(archiveDir, 'pkzip.nzip'));

    const mixed = runCli(
      'neozip',
      [
        '-j',
        join(archiveDir, 'mixed.nzip'),
        join(testDir, 'file1.txt'),
        join(testDir, 'file2.txt'),
        join(testDir, 'file3.log'),
        join(testDir, 'data.json'),
      ],
      { cwd: workDir },
    );
    expect(mixed.code).toBe(0);
    expectArchiveCreated(join(archiveDir, 'mixed.nzip'));
  });

  afterAll(() => {
    if (workDir) removeDir(workDir);
  });

  describe('basic options', () => {
    it('Help Display (-h)', () => {
      const res = runCli('neounzip', ['-h'], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.output).toContain('Usage:');
      expect(res.output).toContain('Options:');
    });

    it('Version Display (-V)', () => {
      const res = runCli('neounzip', ['-V'], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.output).toContain('NeoUnZip');
      expect(res.output).toMatch(/\d+\.\d+\.\d+/);
    });

    it('Test Mode (-t)', () => {
      const res = runCli('neounzip', ['-t', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.output).toContain('file1.txt');
      expect(existsSync(join(workDir, 'file1.txt'))).toBe(false);
    });

    it('Verbose Output (-v)', () => {
      const res = runCli('neounzip', ['-v', '-t', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.output).toContain('file1.txt');
      expect(res.output.length).toBeGreaterThan(100);
    });

    it('Quiet Mode (-q)', () => {
      const res = runCli('neounzip', ['-q', '-t', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).not.toContain('Archive:');
      expect(res.stdout).not.toContain('extracting:');
    });

    it('Debug Mode (--debug)', () => {
      const res = runCli('neounzip', ['--debug', '-t', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.output).toContain('DEBUG:');
    });

    it('Show Files (--show-files)', () => {
      const res = runCli('neounzip', ['--show-files', '-t', join(archiveDir, 'basic.nzip')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.output).toContain('file1.txt');
    });
  });

  describe('extraction options', () => {
    it('Basic Extraction (no options)', () => {
      const dest = join(outDir, 'extract1');
      const res = runCli('neounzip', [join(archiveDir, 'basic.nzip'), dest], { cwd: workDir });
      expect(res.code).toBe(0);
      expectExtracted(dest, ['file1.txt', 'file2.txt']);
      expect(res.output).toContain('Extraction completed');
    });

    it('Extract to Current Directory', () => {
      const dest = join(outDir, 'extract2');
      mkdirSync(dest, { recursive: true });
      const res = runCli('neounzip', [join(archiveDir, 'basic.nzip')], { cwd: dest });
      expect(res.code).toBe(0);
      const files = readdirSync(dest);
      expect(files).toContain('file1.txt');
      expect(files).toContain('file2.txt');
    });

    it('Overwrite Mode (-o)', () => {
      const dest = join(outDir, 'extract3');
      mkdirSync(dest, { recursive: true });
      writeFileSync(join(dest, 'file1.txt'), 'existing content');
      const res = runCli('neounzip', ['-o', join(archiveDir, 'basic.nzip'), dest], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(readFileSync(join(dest, 'file1.txt'), 'utf8')).toBe('File 1 content\n');
    });

    it('Never Overwrite (-n)', () => {
      const dest = join(outDir, 'extract4');
      mkdirSync(dest, { recursive: true });
      writeFileSync(join(dest, 'file1.txt'), 'existing content');
      const res = runCli('neounzip', ['-n', join(archiveDir, 'basic.nzip'), dest], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(readFileSync(join(dest, 'file1.txt'), 'utf8')).toBe('existing content');
    });

    it('Junk Paths (-j)', () => {
      const dest = join(outDir, 'extract5');
      const res = runCli('neounzip', ['-j', join(archiveDir, 'recursive.nzip'), dest], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(readdirSync(dest)).toContain('nested.txt');
    });

    it('Extract to Specific Directory (-d)', () => {
      const dest = join(outDir, 'extract6');
      const res = runCli('neounzip', ['-d', dest, join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expectExtracted(dest, ['file1.txt', 'file2.txt']);
    });
  });

  describe('verification options', () => {
    it('Skip Blockchain Verification (--skip-blockchain)', () => {
      const res = runCli('neounzip', ['--skip-blockchain', '-t', join(archiveDir, 'basic.nzip')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.output).toContain('No errors detected');
    });

    it('List Only Mode (-l)', () => {
      const res = runCli('neounzip', ['-l', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.output).toContain('file1.txt');
      expect(res.output).toContain('file2.txt');
    });

    it('Comment Only Mode (-z)', () => {
      const res = runCli('neounzip', ['-z', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
    });
  });

  describe('filtering options', () => {
    it('Include Pattern (-i)', () => {
      const dest = join(outDir, 'filter1');
      mkdirSync(dest, { recursive: true });
      const res = runCli('neounzip', ['-i', '*.txt', join(archiveDir, 'mixed.nzip'), dest], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      const files = readdirSync(dest);
      expect(files.some((f) => f.endsWith('.txt'))).toBe(true);
      expect(files.some((f) => f.endsWith('.log'))).toBe(false);
    });

    it('Exclude Pattern (-x)', () => {
      const dest = join(outDir, 'filter2');
      mkdirSync(dest, { recursive: true });
      const res = runCli('neounzip', ['-x', '*.log', join(archiveDir, 'mixed.nzip'), dest], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      const files = readdirSync(dest);
      expect(files.some((f) => f.endsWith('.log'))).toBe(false);
    });

    it('Multiple Patterns', () => {
      const dest = join(outDir, 'filter3');
      mkdirSync(dest, { recursive: true });
      const res = runCli(
        'neounzip',
        ['-i', '*.txt', '-x', 'file2.txt', join(archiveDir, 'mixed.nzip'), dest],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      const files = readdirSync(dest);
      expect(files).toContain('file1.txt');
      expect(files).not.toContain('file2.txt');
    });
  });

  describe('advanced options', () => {
    it('Preserve Permissions (-X)', () => {
      const dest = join(outDir, 'advanced1');
      const res = runCli('neounzip', ['-X', join(archiveDir, 'basic.nzip'), dest], { cwd: workDir });
      expect(res.code).toBe(0);
      expectExtracted(dest, ['file1.txt']);
    });

    it('Handle Symlinks (-y)', () => {
      const dest = join(outDir, 'advanced2');
      const res = runCli('neounzip', ['-y', join(archiveDir, 'basic.nzip'), dest], { cwd: workDir });
      expect(res.code).toBe(0);
      expectExtracted(dest, ['file1.txt']);
    });

    it('Handle Hard Links (-H)', () => {
      const dest = join(outDir, 'advanced3');
      const res = runCli('neounzip', ['-H', join(archiveDir, 'basic.nzip'), dest], { cwd: workDir });
      expect(res.code).toBe(0);
      expectExtracted(dest, ['file1.txt']);
    });

    it('Progress Display (--progress)', () => {
      const dest = join(outDir, 'advanced4');
      const res = runCli('neounzip', ['--progress', join(archiveDir, 'basic.nzip'), dest], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expectExtracted(dest, ['file1.txt']);
    });

    it('Buffer Size (--buffer-size)', () => {
      const dest = join(outDir, 'advanced5');
      const res = runCli('neounzip', ['--buffer-size', '8192', join(archiveDir, 'basic.nzip'), dest], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expectExtracted(dest, ['file1.txt']);
    });

    it('Freshen Only (-f)', () => {
      const dest = join(outDir, 'advanced6');
      mkdirSync(dest, { recursive: true });
      const file1Path = join(dest, 'file1.txt');
      writeFileSync(file1Path, 'old content');
      const oldDate = new Date(Date.now() - 1_000_000);
      utimesSync(file1Path, oldDate, oldDate);

      const res = runCli('neounzip', ['-f', '-o', join(archiveDir, 'basic.nzip'), dest], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(readFileSync(file1Path, 'utf8')).toBe('File 1 content\n');
      expect(existsSync(join(dest, 'file2.txt'))).toBe(false);
    });

    it('Update Only (-u)', () => {
      const dest = join(outDir, 'advanced7');
      mkdirSync(dest, { recursive: true });
      const file1Path = join(dest, 'file1.txt');
      writeFileSync(file1Path, 'old content');
      const oldDate = new Date(Date.now() - 1_000_000);
      utimesSync(file1Path, oldDate, oldDate);

      const res = runCli('neounzip', ['-u', '-o', join(archiveDir, 'basic.nzip'), dest], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expectExtracted(dest, ['file1.txt', 'file2.txt']);
    });
  });

  describe('encryption options', () => {
    it('Decrypt encrypted archive (auto-detect)', () => {
      const dest = join(outDir, 'decrypt2');
      mkdirSync(dest, { recursive: true });
      const res = runCli(
        'neounzip',
        ['--password', 'test123', join(archiveDir, 'pkzip.nzip'), dest],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expectExtracted(dest, ['file1.txt']);
      expect(readFileSync(join(dest, 'file1.txt'), 'utf8')).toBe('File 1 content\n');
    });

    it('Wrong Password (should fail)', () => {
      const dest = join(outDir, 'decrypt3');
      mkdirSync(dest, { recursive: true });
      const extRes = runCli(
        'neounzip',
        ['--password', 'wrongpass', join(archiveDir, 'pkzip.nzip'), dest],
        { cwd: workDir },
      );
      expect(extRes.output.toLowerCase()).toMatch(/password|failed|error|incorrect/);
      expect(existsSync(join(dest, 'file1.txt'))).toBe(false);

      const testRes = runCli(
        'neounzip',
        ['-t', '--password', 'wrongpass', join(archiveDir, 'pkzip.nzip')],
        { cwd: workDir },
      );
      expect(testRes.code).not.toBe(0);
    });
  });

  describe('complex combinations', () => {
    it('Complex: Test + Verbose + Debug', () => {
      const res = runCli('neounzip', ['-t', '-v', '--debug', join(archiveDir, 'basic.nzip')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.output).toContain('DEBUG:');
      expect(res.output).toContain('file1.txt');
    });

    it('Complex: Extract + Filter + Overwrite', () => {
      const dest = join(outDir, 'complex1');
      mkdirSync(dest, { recursive: true });
      const res = runCli(
        'neounzip',
        ['-o', '-i', '*.txt', join(archiveDir, 'mixed.nzip'), dest],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      const files = readdirSync(dest);
      expect(files.some((f) => f.endsWith('.txt'))).toBe(true);
      expect(files.some((f) => f.endsWith('.log'))).toBe(false);
    });

    it('Complex: Decrypt + Filter + Junk Paths', () => {
      const dest = join(outDir, 'complex2');
      mkdirSync(dest, { recursive: true });
      const res = runCli(
        'neounzip',
        ['--password', 'test123', '-j', join(archiveDir, 'pkzip.nzip'), dest],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expectExtracted(dest, ['file1.txt']);
    });

    it('Complex: Skip Blockchain + Progress + Verbose', () => {
      const dest = join(outDir, 'complex3');
      const res = runCli(
        'neounzip',
        ['--skip-blockchain', '--progress', '-v', join(archiveDir, 'recursive.nzip'), dest],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expect(existsSync(join(dest, 'test-data', 'subdir', 'nested.txt'))).toBe(true);
    });

    it('Complex: Test + Exclude + Quiet', () => {
      const res = runCli(
        'neounzip',
        ['-t', '-q', '-x', '*.log', join(archiveDir, 'mixed.nzip')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expect(res.stdout).not.toContain('Archive:');
      expect(res.stdout).not.toContain('extracting:');
    });

    it('Complex: Extract + Never Overwrite + Show Files', () => {
      const dest = join(outDir, 'complex4');
      mkdirSync(dest, { recursive: true });
      writeFileSync(join(dest, 'file1.txt'), 'existing');
      const res = runCli(
        'neounzip',
        ['-n', '--show-files', join(archiveDir, 'basic.nzip'), dest],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expect(readFileSync(join(dest, 'file1.txt'), 'utf8')).toBe('existing');
    });
  });
});
