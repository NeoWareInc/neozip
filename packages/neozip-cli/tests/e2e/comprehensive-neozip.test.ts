import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, removeDir, runCli } from 'neozip-test-kit';
import { expectArchiveCreated, setupSuiteIsolation } from './_helpers';

describe('NeoZip Comprehensive Options', () => {
  setupSuiteIsolation();

  let workDir: string;
  let testDir: string;
  let outDir: string;

  function txtFiles(): string[] {
    return readdirSync(testDir)
      .filter((f) => f.endsWith('.txt'))
      .sort()
      .map((f) => join(testDir, f));
  }

  beforeAll(() => {
    workDir = realpathSync(makeTempDir('neozip-comp-neozip-'));
    testDir = join(workDir, 'test-data');
    outDir = join(workDir, 'output');
    mkdirSync(join(testDir, 'subdir'), { recursive: true });
    mkdirSync(outDir, { recursive: true });

    writeFileSync(join(testDir, 'test1.txt'), 'Test file 1 content\n');
    writeFileSync(join(testDir, 'test2.txt'), 'Test file 2 content\n');
    writeFileSync(join(testDir, 'test3.log'), 'Log file content\n');
    writeFileSync(join(testDir, 'data.json'), '{"test": "data"}\n');
    writeFileSync(join(testDir, 'subdir', 'nested.txt'), 'Nested file\n');
    writeFileSync(join(testDir, 'unix.txt'), 'Line 1\nLine 2\nLine 3\n');
    writeFileSync(join(testDir, 'windows.txt'), 'Line 1\r\nLine 2\r\nLine 3\r\n');
    writeFileSync(join(testDir, 'binary.bin'), Buffer.from([0x00, 0x01, 0x02, 0xff]));
    writeFileSync(
      join(testDir, 'comments.txt'),
      'ARCHIVE: Test archive with comments\ntest1.txt: This is the first test file\ntest2.txt: This is the second test file\n',
    );
  });

  afterAll(() => {
    if (workDir) removeDir(workDir);
  });

  describe('basic options', () => {
    it('Help Display (-h)', () => {
      const res = runCli('neozip', ['-h'], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.output).toContain('Usage:');
      expect(res.output).toContain('Options:');
    });

    it('Version Display (-V)', () => {
      const res = runCli('neozip', ['-V'], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.output).toContain('NeoZip');
      expect(res.output).toMatch(/\d+\.\d+\.\d+/);
    });

    it('Basic Compression (no options)', () => {
      const archive = join(outDir, 'basic.nzip');
      const res = runCli('neozip', [archive, join(testDir, 'test1.txt')], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(res.output).toContain('ZIP archive created');
    });

    it('Verbose Output (-v)', () => {
      const archive = join(outDir, 'verbose.nzip');
      const res = runCli('neozip', ['-v', archive, join(testDir, 'test1.txt')], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(res.output.length).toBeGreaterThan(100);
    });

    it('Quiet Mode (-q)', () => {
      const archive = join(outDir, 'quiet.nzip');
      const res = runCli('neozip', ['-q', archive, join(testDir, 'test1.txt')], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(res.output).not.toContain('Creating:');
    });

    it('Show Files (--show-files)', () => {
      const archive = join(outDir, 'showfiles.nzip');
      const res = runCli('neozip', ['--show-files', archive, ...txtFiles()], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(res.output).toContain('test1.txt');
    });

    it('Debug Mode (--debug)', () => {
      const archive = join(outDir, 'debug.nzip');
      const res = runCli('neozip', ['--debug', archive, join(testDir, 'test1.txt')], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(res.output).toContain('DEBUG:');
    });
  });

  describe('compression options', () => {
    it('Store Only (-0)', () => {
      const archive = join(outDir, 'store.nzip');
      const res = runCli('neozip', ['-0', archive, join(testDir, 'test1.txt')], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(res.output.toLowerCase()).toContain('store');
    });

    it('Compression Level 1 (fastest)', () => {
      const archive = join(outDir, 'level1.nzip');
      const res = runCli('neozip', ['-1', archive, join(testDir, 'test1.txt')], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });

    it('Compression Level 9 (best)', () => {
      const archive = join(outDir, 'level9.nzip');
      const res = runCli('neozip', ['-9', archive, join(testDir, 'test1.txt')], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });

    it('Deflate Compression (--compression deflate)', () => {
      const archive = join(outDir, 'deflate.nzip');
      const res = runCli('neozip', ['--compression', 'deflate', archive, join(testDir, 'test1.txt')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });

    it('Block Size (--block-size)', () => {
      const archive = join(outDir, 'blocksize.nzip');
      const res = runCli('neozip', ['--block-size', '65536', archive, join(testDir, 'test1.txt')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(res.output).toContain('64.0 KB');
    });
  });

  describe('blockchain options (isolated env — no wallet configured)', () => {
    it('Default (no blockchain options)', () => {
      const archive = join(outDir, 'no-blockchain.nzip');
      const res = runCli('neozip', [archive, join(testDir, 'test1.txt')], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(res.output).toContain('disabled');
    });

    it('Enable Blockchain (-b --non-interactive) fails cleanly when unconfigured', () => {
      const archive = join(outDir, 'blockchain.nzip');
      const res = runCli(
        'neozip',
        ['-b', '--non-interactive', archive, join(testDir, 'test1.txt')],
        { cwd: workDir },
      );
      expect(res.code).toBe(10);
      expect(res.stderr).toContain('Token Service connection not ready');
      expect(res.stderr).toContain(
        'Blockchain tokenization (-b) requires Token Service setup via neozip connect (current phase: no_profile).',
      );
      expect(res.stderr).toContain('neozip connect');
      expect(existsSync(archive)).toBe(false);
    });

    it('Blockchain Default (-bd --non-interactive) fails cleanly when unconfigured', () => {
      const archive = join(outDir, 'blockchain-default.nzip');
      const res = runCli(
        'neozip',
        ['-bd', '--non-interactive', archive, join(testDir, 'test1.txt')],
        { cwd: workDir },
      );
      expect(res.code).toBe(10);
      expect(res.stderr).toContain('Token Service connection not ready');
      expect(res.stderr).toContain(
        'Blockchain tokenization (-b) requires Token Service setup via neozip connect (current phase: no_profile).',
      );
      expect(res.stderr).toContain('neozip connect');
      expect(existsSync(archive)).toBe(false);
    });
  });

  describe('encryption options', () => {
    it('Encryption (--encrypt -P)', () => {
      const archive = join(outDir, 'pkzip.nzip');
      const res = runCli(
        'neozip',
        ['--encrypt', '-P', 'test123', archive, join(testDir, 'test1.txt')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });
  });

  describe('filtering options', () => {
    it('Include Pattern (-i)', () => {
      const archive = join(outDir, 'include.nzip');
      const res = runCli('neozip', ['-i', '*.txt', '-r', archive, testDir], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(res.output).toContain('test1.txt');
    });

    it('Exclude Pattern (-x)', () => {
      const archive = join(outDir, 'exclude.nzip');
      const res = runCli('neozip', ['-x', '*.log', '-r', archive, testDir], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      const listed = runCli('neolist', ['-1', archive], { cwd: workDir });
      expect(listed.stdout).not.toContain('.log');
    });

    it('Multiple Include Patterns', () => {
      const archive = join(outDir, 'multi-include.nzip');
      const res = runCli('neozip', ['-i', '*.txt', '-i', '*.json', '-r', archive, testDir], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });

    it('Suffixes Filter (--suffixes)', () => {
      const archive = join(outDir, 'suffixes.nzip');
      const res = runCli(
        'neozip',
        ['--suffixes', '.txt', '--suffixes', '.json', '-r', archive, testDir],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });
  });

  describe('advanced options', () => {
    it('Recursive (-r)', () => {
      const archive = join(outDir, 'recursive.nzip');
      const res = runCli('neozip', ['-r', archive, testDir], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(res.output).toContain('nested.txt');
    });

    it('Junk Paths (-j)', () => {
      const archive = join(outDir, 'junk-paths.nzip');
      const res = runCli('neozip', ['-j', archive, join(testDir, 'subdir', 'nested.txt')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      const listed = runCli('neolist', ['-1', archive], { cwd: workDir });
      expect(listed.stdout.trim()).toBe('nested.txt');
    });

    it('Preserve Permissions (-X)', () => {
      const archive = join(outDir, 'preserve-perms.nzip');
      const res = runCli('neozip', ['-X', archive, join(testDir, 'test1.txt')], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });

    it('Old Timestamp (-o)', () => {
      const archive = join(outDir, 'old-timestamp.nzip');
      const res = runCli('neozip', ['-o', archive, join(testDir, 'test1.txt')], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });

    it('Test Integrity (-T)', () => {
      const archive = join(outDir, 'test-integrity.nzip');
      const res = runCli('neozip', ['-T', archive, join(testDir, 'test1.txt')], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(res.output.toLowerCase()).toContain('integrity');
    });

    it('Temp Path (--temp-path)', () => {
      const archive = join(outDir, 'temp-path.nzip');
      const res = runCli(
        'neozip',
        ['--temp-path', outDir, archive, join(testDir, 'test1.txt')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });

    it('Progress Display (--progress)', () => {
      const archive = join(outDir, 'progress.nzip');
      const res = runCli('neozip', ['--progress', archive, ...txtFiles()], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });
  });

  describe('lineEndings options', () => {
    it('Convert to CRLF (-l/--to-crlf)', () => {
      const archive = join(outDir, 'to-crlf.nzip');
      const res = runCli('neozip', ['--to-crlf', '-j', archive, join(testDir, 'unix.txt')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(runCli('neolist', [archive], { cwd: workDir }).code).toBe(0);
    });

    it('Convert from CRLF (-ll/--from-crlf)', () => {
      const archive = join(outDir, 'from-crlf.nzip');
      const res = runCli('neozip', ['--from-crlf', '-j', archive, join(testDir, 'windows.txt')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(runCli('neolist', [archive], { cwd: workDir }).code).toBe(0);
    });

    it('Binary File (no conversion)', () => {
      const archive = join(outDir, 'binary-noconv.nzip');
      const extractBinDir = join(outDir, 'binary-extracted');
      mkdirSync(extractBinDir, { recursive: true });
      const res = runCli('neozip', ['--to-crlf', '-j', archive, join(testDir, 'binary.bin')], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      const ext = runCli('neounzip', ['-o', archive, extractBinDir], { cwd: workDir });
      expect(ext.code).toBe(0);
      expect(
        readFileSync(join(extractBinDir, 'binary.bin')).equals(Buffer.from([0x00, 0x01, 0x02, 0xff])),
      ).toBe(true);
    });
  });

  describe('links options', () => {
    it('Store Symlinks (-y)', () => {
      const archive = join(outDir, 'symlinks.nzip');
      const res = runCli('neozip', ['-y', archive, ...txtFiles()], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });

    it('Handle Hard Links (-H)', () => {
      const archive = join(outDir, 'hardlinks.nzip');
      const res = runCli('neozip', ['-H', archive, ...txtFiles()], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });
  });

  describe('comments options', () => {
    it('Archive Comment (-z)', () => {
      const archive = join(outDir, 'archive-comment.nzip');
      const res = runCli(
        'neozip',
        ['-z', 'Test archive comment', archive, join(testDir, 'test1.txt')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });

    it('Interactive Comments (-c)', () => {
      const archive = join(outDir, 'interactive-comments.nzip');
      const res = runCli(
        'neozip',
        ['-c', '-j', archive, join(testDir, 'test1.txt')],
        { cwd: workDir, input: 'Interactive comment for test1\n' },
      );
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });

    it('Comment from File (--comment-file)', () => {
      const commentFile = join(outDir, 'file-comments-spec.txt');
      writeFileSync(commentFile, 'test1.txt: Comment for test1\ntest2.txt: Comment for test2\n');
      const archive = join(outDir, 'file-comments.nzip');
      const res = runCli(
        'neozip',
        [
          '-j',
          '--comment-file',
          commentFile,
          archive,
          join(testDir, 'test1.txt'),
          join(testDir, 'test2.txt'),
        ],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(res.output).toContain('File comments applied successfully');
    });
  });

  describe('stdin options', () => {
    it('Read Filenames from stdin (-@)', () => {
      const archive = join(outDir, 'stdin.nzip');
      const filelist = `${join(testDir, 'test1.txt')}\n${join(testDir, 'test2.txt')}\n`;
      const res = runCli('neozip', ['-@', archive], { cwd: workDir, input: filelist });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });
  });

  describe('complex combinations', () => {
    it('Complex: Compression + Encryption + Filtering', () => {
      const archive = join(outDir, 'complex1.nzip');
      const res = runCli(
        'neozip',
        ['-9', '--encrypt', '-P', 'test123', '-i', '*.txt', '-r', archive, testDir],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });

    it('Complex: Recursive + Junk Paths + Verbose', () => {
      const archive = join(outDir, 'complex2.nzip');
      const res = runCli('neozip', ['-r', '-j', '-v', archive, testDir], { cwd: workDir });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });

    it('Complex: Multiple Filters + Line Endings + Debug', () => {
      const archive = join(outDir, 'complex3.nzip');
      const res = runCli(
        'neozip',
        ['-i', '*.txt', '-x', '*.log', '--to-crlf', '--debug', '-r', archive, testDir],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(res.output).toContain('DEBUG:');
    });

    it('Complex: Store Mode + Comments + Integrity Test', () => {
      const archive = join(outDir, 'complex4.nzip');
      const res = runCli(
        'neozip',
        ['-0', '-z', 'Stored archive', '-T', archive, join(testDir, 'test1.txt')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(res.output.toLowerCase()).toContain('store');
    });

    it('Complex: Max Compression + Progress + Show Files', () => {
      const archive = join(outDir, 'complex5.nzip');
      const res = runCli('neozip', ['-9', '--progress', '--show-files', archive, ...txtFiles()], {
        cwd: workDir,
      });
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });

    it('Complex: Encryption + Suffixes + Preserve Perms', () => {
      const archive = join(outDir, 'complex6.nzip');
      const res = runCli(
        'neozip',
        ['--encrypt', '-P', 'test123', '--suffixes', '.txt', '-X', '-r', archive, testDir],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
    });
  });
});
