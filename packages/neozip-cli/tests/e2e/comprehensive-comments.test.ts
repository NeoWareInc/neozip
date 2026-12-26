import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, removeDir, runCli } from 'neozip-test-kit';
import { expectArchiveCreated, setupSuiteIsolation } from './_helpers';

describe('Comments Comprehensive Options (10 checks)', () => {
  setupSuiteIsolation();

  let workDir: string;
  let testDir: string;
  let archiveDir: string;
  let outDir: string;

  beforeAll(() => {
    workDir = realpathSync(makeTempDir('neozip-comp-comments-'));
    testDir = join(workDir, 'test-data');
    archiveDir = join(workDir, 'archives');
    outDir = join(workDir, 'output');
    mkdirSync(testDir, { recursive: true });
    mkdirSync(archiveDir, { recursive: true });
    mkdirSync(outDir, { recursive: true });

    writeFileSync(join(testDir, 'file1.txt'), 'Content of file 1\n');
    writeFileSync(join(testDir, 'file2.txt'), 'Content of file 2\n');
    writeFileSync(join(testDir, 'file3.txt'), 'Content of file 3\n');
    writeFileSync(
      join(testDir, 'comments.txt'),
      'file1.txt: Comment for file1\nfile2.txt: Comment for file2\n',
    );
  });

  afterAll(() => {
    if (workDir) removeDir(workDir);
  });

  describe('NeoZip Comments (3 tests)', () => {
    it('Archive Comment (-z)', () => {
      const archive = join(archiveDir, 'archive-comment.nzip');
      const res = runCli(
        'neozip',
        ['-z', 'This is an archive comment', archive, join(testDir, 'file1.txt')],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(runCli('neolist', [archive], { cwd: workDir }).code).toBe(0);
    });

    it('File Comments from File (--comment-file)', () => {
      const archive = join(archiveDir, 'file-comments.nzip');
      const res = runCli(
        'neozip',
        [
          '-j',
          '--comment-file',
          join(testDir, 'comments.txt'),
          archive,
          join(testDir, 'file1.txt'),
          join(testDir, 'file2.txt'),
        ],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(runCli('neolist', [archive], { cwd: workDir }).code).toBe(0);
    });

    it('Archive Comment + File Comments', () => {
      const archive = join(archiveDir, 'both-comments.nzip');
      const res = runCli(
        'neozip',
        [
          '-j',
          '-z',
          'Archive with file comments',
          '--comment-file',
          join(testDir, 'comments.txt'),
          archive,
          join(testDir, 'file1.txt'),
          join(testDir, 'file2.txt'),
        ],
        { cwd: workDir },
      );
      expect(res.code).toBe(0);
      expectArchiveCreated(archive);
      expect(runCli('neolist', [archive], { cwd: workDir }).code).toBe(0);
    });
  });

  describe('NeoUnzip Comments (2 tests)', () => {
    it('Extract Archive with Comments', () => {
      const archive = join(archiveDir, 'extract-test.nzip');
      expect(
        runCli('neozip', ['-j', '-z', 'Test archive comment', archive, join(testDir, 'file1.txt')], {
          cwd: workDir,
        }).code,
      ).toBe(0);

      const dest = join(outDir, 'extracted');
      const res = runCli('neounzip', ['--skip-blockchain', archive, '-d', dest], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(existsSync(join(dest, 'file1.txt'))).toBe(true);
    });

    it('List Archive Comments (-z)', () => {
      const archive = join(archiveDir, 'list-comment.nzip');
      expect(
        runCli(
          'neozip',
          ['-z', 'Archive comment for listing', archive, join(testDir, 'file1.txt')],
          { cwd: workDir },
        ).code,
      ).toBe(0);

      const res = runCli('neounzip', ['--skip-blockchain', '-z', archive], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.output).toContain('Archive comment for listing');
    });
  });

  describe('NeoList Comments (5 tests)', () => {
    it('Display Archive Comments (default)', () => {
      const archive = join(archiveDir, 'display-comment.nzip');
      expect(
        runCli(
          'neozip',
          ['-z', 'This is an archive comment', archive, join(testDir, 'file1.txt')],
          { cwd: workDir },
        ).code,
      ).toBe(0);

      const res = runCli('neolist', [archive], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('This is an archive comment');
    });

    it('Display File Comments', () => {
      const archive = join(archiveDir, 'file-comments-display.nzip');
      expect(
        runCli(
          'neozip',
          [
            '-j',
            '--comment-file',
            join(testDir, 'comments.txt'),
            archive,
            join(testDir, 'file1.txt'),
            join(testDir, 'file2.txt'),
          ],
          { cwd: workDir },
        ).code,
      ).toBe(0);

      const res = runCli('neolist', [archive], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Comment for file1');
      expect(res.stdout).toContain('Comment for file2');
    });

    it('Suppress Comments (--no-comments)', () => {
      const archive = join(archiveDir, 'suppress-test.nzip');
      expect(
        runCli('neozip', ['-z', 'Archive comment', archive, join(testDir, 'file1.txt')], {
          cwd: workDir,
        }).code,
      ).toBe(0);

      const res = runCli('neolist', ['--no-comments', archive], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).not.toContain('Archive comment');
      expect(res.stdout).toContain('file1.txt');
    });

    it('Comments in JSON Output (-j)', () => {
      const archive = join(archiveDir, 'json-comments.nzip');
      expect(
        runCli(
          'neozip',
          [
            '-j',
            '--comment-file',
            join(testDir, 'comments.txt'),
            archive,
            join(testDir, 'file1.txt'),
            join(testDir, 'file2.txt'),
          ],
          { cwd: workDir },
        ).code,
      ).toBe(0);

      const res = runCli('neolist', ['-j', archive], { cwd: workDir });
      expect(res.code).toBe(0);
      const jsonMatch = res.stdout.match(/\{[\s\S]*\}/);
      expect(jsonMatch).not.toBeNull();
      const parsed = JSON.parse(jsonMatch![0]) as {
        files: Array<{ comment?: string }>;
      };
      expect(parsed.files.some((f) => f.comment?.includes('Comment for'))).toBe(true);
    });

    it('Verbose Comments Display (-v)', () => {
      const archive = join(archiveDir, 'verbose-comments.nzip');
      const createRes = runCli(
        'neozip',
        [
          '-j',
          '-z',
          'Verbose comment test',
          '--comment-file',
          join(testDir, 'comments.txt'),
          archive,
          join(testDir, 'file1.txt'),
          join(testDir, 'file2.txt'),
        ],
        { cwd: workDir },
      );
      expect(createRes.code).toBe(0);
      expectArchiveCreated(archive);

      const res = runCli('neolist', ['-v', archive], { cwd: workDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Length of file comment:');
      expect(res.stdout).toContain('17');

      const defaultRes = runCli('neolist', [archive], { cwd: workDir });
      expect(defaultRes.code).toBe(0);
      expect(defaultRes.stdout).toContain('Verbose comment test');
      expect(defaultRes.stdout).toContain('Comment for file1');
    });
  });
});
