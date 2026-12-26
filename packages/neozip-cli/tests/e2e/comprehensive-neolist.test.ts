import { mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, removeDir, runCli } from 'neozip-test-kit';
import { expectArchiveCreated, setupSuiteIsolation } from './_helpers';

describe('NeoList Comprehensive Options (44 checks)', () => {
  setupSuiteIsolation();

  let workDir: string;
  let testDir: string;
  let archiveDir: string;

  beforeAll(() => {
    workDir = realpathSync(makeTempDir('neozip-comp-neolist-'));
    testDir = join(workDir, 'test-data');
    archiveDir = join(workDir, 'archives');
    mkdirSync(join(testDir, 'subdir'), { recursive: true });
    mkdirSync(archiveDir, { recursive: true });

    writeFileSync(join(testDir, 'small.txt'), 'Small file\n');
    writeFileSync(join(testDir, 'medium.txt'), `${'M'.repeat(1000)}\n`);
    writeFileSync(join(testDir, 'large.txt'), `${'L'.repeat(10_000)}\n`);
    writeFileSync(join(testDir, 'file1.txt'), 'File 1\n');
    writeFileSync(join(testDir, 'file2.txt'), 'File 2\n');
    writeFileSync(join(testDir, 'data.json'), '{"test": "data"}\n');
    writeFileSync(join(testDir, 'readme.md'), '# README\n');
    writeFileSync(join(testDir, 'test.log'), 'Log entry\n');
    writeFileSync(join(testDir, 'subdir', 'nested.txt'), 'Nested content\n');

    expect(
      runCli(
        'neozip',
        ['-j', join(archiveDir, 'basic.nzip'), join(testDir, 'file1.txt'), join(testDir, 'file2.txt')],
        { cwd: workDir },
      ).code,
    ).toBe(0);
    expectArchiveCreated(join(archiveDir, 'basic.nzip'));

    const mixedInputs = readdirSync(testDir)
      .filter((f) => /\.(txt|json|md|log)$/.test(f))
      .map((f) => join(testDir, f));
    expect(
      runCli('neozip', ['-j', join(archiveDir, 'mixed.nzip'), ...mixedInputs], { cwd: workDir }).code,
    ).toBe(0);
    expectArchiveCreated(join(archiveDir, 'mixed.nzip'));

    expect(
      runCli(
        'neozip',
        [
          '-j',
          join(archiveDir, 'sizes.nzip'),
          join(testDir, 'small.txt'),
          join(testDir, 'medium.txt'),
          join(testDir, 'large.txt'),
        ],
        { cwd: workDir },
      ).code,
    ).toBe(0);
    expectArchiveCreated(join(archiveDir, 'sizes.nzip'));

    expect(
      runCli('neozip', ['-r', join(archiveDir, 'recursive.nzip'), 'test-data'], { cwd: workDir })
        .code,
    ).toBe(0);
    expectArchiveCreated(join(archiveDir, 'recursive.nzip'));

    expect(
      runCli(
        'neozip',
        ['-j', '-z', 'This is an archive comment', join(archiveDir, 'with-comment.nzip'), join(testDir, 'file1.txt')],
        { cwd: workDir },
      ).code,
    ).toBe(0);
    expectArchiveCreated(join(archiveDir, 'with-comment.nzip'));

    const commentFile = join(workDir, 'comments.txt');
    writeFileSync(commentFile, 'file1.txt: Comment for file1\nfile2.txt: Comment for file2\n');
    expect(
      runCli(
        'neozip',
        [
          '-j',
          '--comment-file',
          commentFile,
          join(archiveDir, 'file-comments.nzip'),
          join(testDir, 'file1.txt'),
          join(testDir, 'file2.txt'),
        ],
        { cwd: workDir },
      ).code,
    ).toBe(0);
    expectArchiveCreated(join(archiveDir, 'file-comments.nzip'));

    expect(
      runCli(
        'neozip',
        [
          '-j',
          '--compression',
          'deflate',
          '-9',
          join(archiveDir, 'compressed.nzip'),
          join(testDir, 'large.txt'),
        ],
        { cwd: workDir },
      ).code,
    ).toBe(0);
    expectArchiveCreated(join(archiveDir, 'compressed.nzip'));

    expect(
      runCli('neozip', ['-j', '-0', join(archiveDir, 'stored.nzip'), join(testDir, 'file1.txt')], {
        cwd: workDir,
      }).code,
    ).toBe(0);
    expectArchiveCreated(join(archiveDir, 'stored.nzip'));
  });

  afterAll(() => {
    if (workDir) removeDir(workDir);
  });

  describe('basic options (8 tests)', () => {
    it('Help Display (-h)', () => {
      const res = runCli('neolist', ['-h'], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.output).toContain('Usage:');
      expect(res.output).toContain('Options:');
    });

    it('Extended Help (-h2)', () => {
      const res = runCli('neolist', ['-h2'], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.output).toContain('Extended Help');
      expect(res.output.length).toBeGreaterThan(500);
    });

    it('Version Display (-V)', () => {
      const res = runCli('neolist', ['-V'], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.output).toContain('NeoList');
      expect(res.output).toMatch(/\d+\.\d+\.\d+/);
    });

    it('Default Listing (verbose table)', () => {
      const res = runCli('neolist', [join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('file1.txt');
      expect(res.stdout).toContain('Length');
      expect(res.stdout).toContain('Method');
    });

    it('Quiet Mode (-q)', () => {
      const res = runCli('neolist', ['-q', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout.trim().length).toBeLessThan(50);
    });

    it('Debug Mode (--debug)', () => {
      const res = runCli('neolist', ['--debug', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.output).toContain('DEBUG:');
      expect(res.stdout).toContain('file1.txt');
    });

    it('Non-existent Archive (should error)', () => {
      const res = runCli('neolist', [join(archiveDir, 'nonexistent.nzip')], { cwd: workDir });
      expect(res.code).not.toBe(0);
      expect(res.output.toLowerCase()).toContain('not found');
    });

    it('Invalid Option (should error)', () => {
      const res = runCli('neolist', ['--invalid-option', join(archiveDir, 'basic.nzip')], {
        cwd: workDir,
      });
      expect(res.code).not.toBe(0);
    });
  });

  describe('format options (8 tests)', () => {
    it('Short Format (-s)', () => {
      const res = runCli('neolist', ['-s', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('file1.txt');
      expect(res.stdout).not.toContain('Length');
    });

    it('Unix Format (-u)', () => {
      const res = runCli('neolist', ['-u', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('file1.txt');
      expect(res.stdout.includes('unx') || res.stdout.includes('dos')).toBe(true);
      expect(res.stdout).toMatch(/\d{2}-\w{3}-\d{2}/);
    });

    it('Basic Table (-b)', () => {
      const res = runCli('neolist', ['-b', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('file1.txt');
      expect(res.stdout).toContain('Length');
      expect(res.stdout).not.toContain('Method');
    });

    it('Verbose (-v)', () => {
      const res = runCli('neolist', ['-v', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Central Directory');
      expect(res.stdout).toContain('Version of encoding software');
      expect(res.stdout).toContain('32-bit CRC value');
    });

    it('JSON Output (-j)', () => {
      const res = runCli('neolist', ['-j', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      const jsonMatch = res.stdout.match(/\{[\s\S]*\}/);
      expect(jsonMatch).not.toBeNull();
      const parsed = JSON.parse(jsonMatch![0]) as { files?: unknown[] };
      expect(Array.isArray(parsed.files)).toBe(true);
      expect(parsed.files!.length).toBeGreaterThan(0);
    });

    it('Filenames Only (-1)', () => {
      const res = runCli('neolist', ['-1', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      const lines = res.stdout.trim().split('\n');
      expect(lines).toContain('file1.txt');
      expect(lines).toContain('file2.txt');
      expect(res.stdout).not.toContain('Length');
    });

    it('Filenames with Header (-2)', () => {
      const res = runCli('neolist', ['-2', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('file1.txt');
      expect(res.stdout).toContain('file2.txt');
    });

    it('Decimal Time Format (-T)', () => {
      const res = runCli('neolist', ['-T', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toMatch(/\d{8}\.\d{6}/);
      expect(res.stdout).toContain('file1.txt');
    });
  });

  describe('filtering options (6 tests)', () => {
    it('Include Pattern (-i)', () => {
      const res = runCli('neolist', ['-i', '*.txt', join(archiveDir, 'mixed.nzip')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('.txt');
      expect(res.stdout).not.toContain('.json');
    });

    it('Exclude Pattern (-x)', () => {
      const res = runCli('neolist', ['-x', '*.log', join(archiveDir, 'mixed.nzip')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).not.toContain('.log');
      expect(res.stdout).toContain('.txt');
    });

    it('Multiple Include Patterns', () => {
      const res = runCli(
        'neolist',
        ['-i', '*.txt', '-i', '*.json', join(archiveDir, 'mixed.nzip')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('.txt');
      expect(res.stdout).toContain('.json');
      expect(res.stdout).not.toContain('.md');
    });

    it('Combined Include/Exclude', () => {
      const res = runCli(
        'neolist',
        ['-i', '*.txt', '-x', '*large*', join(archiveDir, 'mixed.nzip')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('file1.txt');
      expect(res.stdout).not.toContain('large.txt');
    });

    it('Case-Insensitive Matching (-C)', () => {
      const res = runCli('neolist', ['-C', '-i', 'FILE*', join(archiveDir, 'basic.nzip')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('file1.txt');
    });

    it('No Matches After Filter', () => {
      const res = runCli('neolist', ['-i', '*.nonexistent', join(archiveDir, 'basic.nzip')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).not.toContain('file1.txt');
    });
  });

  describe('sorting options (3 tests)', () => {
    it('Sort by Name (--sort name)', () => {
      const res = runCli('neolist', ['--sort', 'name', join(archiveDir, 'mixed.nzip')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('file1.txt');
    });

    it('Sort by Size (--sort size)', () => {
      const res = runCli('neolist', ['--sort', 'size', join(archiveDir, 'sizes.nzip')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      const lines = res.stdout.split('\n');
      const largePos = lines.findIndex((l) => l.includes('large.txt'));
      const smallPos = lines.findIndex((l) => l.includes('small.txt'));
      expect(largePos).toBeGreaterThan(0);
      expect(largePos).toBeLessThan(smallPos);
    });

    it('Sort by Date (--sort date)', () => {
      const res = runCli('neolist', ['--sort', 'date', join(archiveDir, 'mixed.nzip')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('file1.txt');
    });
  });

  describe('comments options (4 tests)', () => {
    it('Archive Comment Display (default)', () => {
      const res = runCli('neolist', [join(archiveDir, 'with-comment.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('This is an archive comment');
    });

    it('File Comments Display', () => {
      const res = runCli('neolist', [join(archiveDir, 'file-comments.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Comment for file1');
      expect(res.stdout).toContain('Comment for file2');
    });

    it('Suppress Comments (--no-comments)', () => {
      const res = runCli('neolist', ['--no-comments', join(archiveDir, 'with-comment.nzip')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).not.toContain('This is an archive comment');
      expect(res.stdout).toContain('file1.txt');
    });

    it('Comments in JSON Output', () => {
      const res = runCli('neolist', ['-j', join(archiveDir, 'file-comments.nzip')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      const jsonMatch = res.stdout.match(/\{[\s\S]*\}/);
      expect(jsonMatch).not.toBeNull();
      const parsed = JSON.parse(jsonMatch![0]) as {
        files: Array<{ comment?: string }>;
      };
      expect(parsed.files.some((f) => f.comment?.includes('Comment for'))).toBe(true);
    });
  });

  describe('verbose & compression method detection (8 tests)', () => {
    it('Verbose Central Directory Info', () => {
      const res = runCli('neolist', ['-v', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Central Directory Information');
      expect(res.stdout).toContain('Version of encoding software');
      expect(res.stdout).toContain('Compression Method');
      expect(res.stdout).toContain('32-bit CRC value');
    });

    it('Verbose with Extra Field Data', () => {
      const res = runCli('neolist', ['-v', join(archiveDir, 'recursive.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(
        res.stdout.includes('Extra Field') || res.stdout.includes('Central Directory'),
      ).toBe(true);
    });

    it('Verbose with File Attributes', () => {
      const res = runCli('neolist', ['-v', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Unix File Attributes');
      expect(res.stdout).toContain('MS-DOS File Attributes');
    });

    it('Verbose with Compression Info', () => {
      const res = runCli('neolist', ['-v', join(archiveDir, 'compressed.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Compressed Size');
      expect(res.stdout).toContain('UnCompressed Size');
      expect(res.stdout).toContain('Compression Method');
    });

    it('Verbose with Platform Detection', () => {
      const res = runCli('neolist', ['-v', join(archiveDir, 'basic.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('File system or operating system of origin');
    });

    it('Detect Store Method', () => {
      const res = runCli('neolist', [join(archiveDir, 'stored.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout.toLowerCase()).toContain('stored');
    });

    it('Detect Deflate Method', () => {
      const res = runCli('neolist', [join(archiveDir, 'compressed.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout.toLowerCase()).toContain('defl');
    });

    it('Compression Ratio Display', () => {
      const res = runCli('neolist', [join(archiveDir, 'compressed.nzip')], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toMatch(/\d+%/);
    });
  });

  describe('complex combinations (7 tests)', () => {
    it('Complex: JSON + Filter + Sort', () => {
      const res = runCli(
        'neolist',
        ['-j', '-i', '*.txt', '--sort', 'size', join(archiveDir, 'mixed.nzip')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      const jsonMatch = res.stdout.match(/\{[\s\S]*\}/);
      expect(jsonMatch).not.toBeNull();
      const parsed = JSON.parse(jsonMatch![0]) as { files: Array<{ name: string }> };
      expect(parsed.files.every((f) => f.name.endsWith('.txt'))).toBe(true);
    });

    it('Complex: Unix Format + Sort + Exclude', () => {
      const res = runCli(
        'neolist',
        ['-u', '--sort', 'name', '-x', '*.log', join(archiveDir, 'mixed.nzip')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expect(res.stdout.includes('unx') || res.stdout.includes('dos')).toBe(true);
      expect(res.stdout).not.toContain('.log');
      expect(res.stdout).toContain('.txt');
    });

    it('Complex: Verbose + Debug + No Comments', () => {
      const res = runCli(
        'neolist',
        ['-v', '--debug', '--no-comments', join(archiveDir, 'with-comment.nzip')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expect(res.output).toContain('DEBUG:');
      expect(res.stdout).toContain('Central Directory');
      expect(res.stdout).not.toContain('This is an archive comment');
    });

    it('Complex: Short + Case-Insensitive + Include', () => {
      const res = runCli(
        'neolist',
        ['-s', '-C', '-i', 'FILE*', join(archiveDir, 'basic.nzip')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('file1.txt');
      expect(res.stdout).not.toContain('Length');
    });

    it('Complex: Decimal Time + Include + Exclude', () => {
      const res = runCli(
        'neolist',
        ['-T', '-i', '*.txt', '-x', '*large*', join(archiveDir, 'mixed.nzip')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expect(res.stdout).toMatch(/\d{8}\.\d{6}/);
      expect(res.stdout).not.toContain('large.txt');
      expect(res.stdout).toContain('.txt');
    });

    it('Complex: JSON + Exclude + No Comments + Sort', () => {
      const res = runCli(
        'neolist',
        ['-j', '-x', '*.log', '--no-comments', '--sort', 'name', join(archiveDir, 'mixed.nzip')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      const jsonMatch = res.stdout.match(/\{[\s\S]*\}/);
      expect(jsonMatch).not.toBeNull();
      const parsed = JSON.parse(jsonMatch![0]) as {
        archiveComment?: string;
        files: Array<{ name: string }>;
      };
      expect(parsed.archiveComment).toBeFalsy();
      expect(parsed.files.some((f) => f.name.endsWith('.log'))).toBe(false);
    });

    it('Complex: Filenames Only + Multiple Filters', () => {
      const res = runCli(
        'neolist',
        ['-1', '-i', '*.txt', '-i', '*.json', '-x', '*2*', join(archiveDir, 'mixed.nzip')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      const lines = res.stdout.trim().split('\n');
      expect(lines.some((l) => l.endsWith('.txt'))).toBe(true);
      expect(lines.some((l) => l.includes('file2.txt'))).toBe(false);
    });
  });
});
