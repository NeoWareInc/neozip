import { copyFileSync, existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, runCli, useTempDir } from 'neozip-test-kit';
import { expectArchiveCreated, setupSuiteIsolation } from './_helpers';

describe('Archive --update (-u) and copyEntry streaming (replaces test-update-option.js & test-copy-entry-streaming.ts)', () => {
  setupSuiteIsolation();
  const makeDir = useTempDir('neozip-update-copy-');

  describe('--update option (replaces test-update-option.js)', () => {
    it('adds new files, updates modified files, and skips unchanged files across sequential -u runs', () => {
      const dir = makeDir();
      const inputDir = join(dir, 'inputs');
      const extractDir = join(dir, 'extracted');
      mkdirSync(inputDir, { recursive: true });
      mkdirSync(extractDir, { recursive: true });

      for (const name of ['file1.txt', 'file2.txt', 'file3.txt', 'file4.txt']) {
        copyFileSync(fixture(`small/test-update/${name}`), join(inputDir, name));
      }

      const archive = join(dir, 'test-update.nzip');
      const f1 = join(inputDir, 'file1.txt');
      const f2 = join(inputDir, 'file2.txt');
      const f3 = join(inputDir, 'file3.txt');
      const f4 = join(inputDir, 'file4.txt');

      // Test 1: Create initial archive with file1, file2, file3
      const createRes = runCli('neozip', ['-j', archive, f1, f2, f3], { cwd: dir });
      expect(createRes.code).toBe(0);
      expectArchiveCreated(archive);
      const list1 = runCli('neolist', [archive], { cwd: dir });
      expect(list1.stdout).toContain('file1.txt');
      expect(list1.stdout).toContain('file2.txt');
      expect(list1.stdout).toContain('file3.txt');

      // Test 2: Update with a new file (file4.txt)
      const addRes = runCli('neozip', ['-u', '-j', archive, f1, f2, f3, f4], { cwd: dir });
      expect(addRes.code).toBe(0);
      const list2 = runCli('neolist', [archive], { cwd: dir });
      expect(list2.stdout).toContain('file4.txt');

      // Test 3: Modify file2.txt with newer mtime and update
      const updatedContent = `${readFileSync(f2, 'utf8')}\nUpdated line!\n`;
      writeFileSync(f2, updatedContent);
      const futureTime = new Date(Date.now() + 10_000);
      utimesSync(f2, futureTime, futureTime);

      const modRes = runCli('neozip', ['-u', '-j', archive, f1, f2, f3, f4], { cwd: dir });
      expect(modRes.code).toBe(0);

      // Extract and verify updated file2.txt
      const extRes = runCli('neounzip', ['-o', archive, extractDir], { cwd: dir });
      expect(extRes.code).toBe(0);
      expect(readFileSync(join(extractDir, 'file2.txt'), 'utf8')).toContain('Updated line!');

      // Test 4: Update when no files changed (all unchanged)
      const noopRes = runCli('neozip', ['-u', '-j', archive, f1, f2, f3, f4], { cwd: dir });
      expect(noopRes.code).toBe(0);
      expect(existsSync(archive)).toBe(true);
    });
  });

  describe('Streaming copyEntry during --update (replaces test-copy-entry-streaming.ts)', () => {
    it('copies unchanged entries verbatim via copyEntry while adding a new file', () => {
      const dir = makeDir();
      const workFiles = join(dir, 'files');
      const extractDir = join(dir, 'extracted');
      mkdirSync(workFiles, { recursive: true });
      mkdirSync(extractDir, { recursive: true });

      const refsPath = join(workFiles, 'references.txt');
      const reportPath = join(workFiles, 'report.md');
      const sourcePath = join(workFiles, 'compress.c');
      copyFileSync(fixture('sample/references.txt'), refsPath);
      copyFileSync(fixture('sample/report.md'), reportPath);
      copyFileSync(fixture('sample/compress.c'), sourcePath);

      const archive = join(dir, 'streaming-copy.nzip');
      const initial = runCli('neozip', ['-j', archive, refsPath, reportPath, sourcePath], {
        cwd: dir,
      });
      expect(initial.code).toBe(0);
      expectArchiveCreated(archive);

      const newFile = join(workFiles, 'new-file.txt');
      writeFileSync(newFile, 'This is a new file added via --update\n');

      const updated = runCli(
        'neozip',
        ['--update', '-j', archive, refsPath, reportPath, sourcePath, newFile],
        { cwd: dir },
      );
      expect(updated.code).toBe(0);

      const listed = runCli('neolist', [archive], { cwd: dir });
      expect(listed.code).toBe(0);
      for (const name of ['references.txt', 'report.md', 'compress.c', 'new-file.txt']) {
        expect(listed.stdout).toContain(name);
      }

      const extracted = runCli('neounzip', ['-o', archive, extractDir], { cwd: dir });
      expect(extracted.code).toBe(0);
      expect(readFileSync(join(extractDir, 'references.txt')).equals(readFileSync(refsPath))).toBe(true);
      expect(readFileSync(join(extractDir, 'report.md')).equals(readFileSync(reportPath))).toBe(true);
      expect(readFileSync(join(extractDir, 'compress.c')).equals(readFileSync(sourcePath))).toBe(true);
      expect(readFileSync(join(extractDir, 'new-file.txt'), 'utf8')).toBe(
        'This is a new file added via --update\n',
      );
    });

    it('re-compresses modified entry while streaming unchanged entries via copyEntry', () => {
      const dir = makeDir();
      const workFiles = join(dir, 'files');
      const extractDir = join(dir, 'extracted');
      mkdirSync(workFiles, { recursive: true });
      mkdirSync(extractDir, { recursive: true });

      const refsPath = join(workFiles, 'references.txt');
      const reportPath = join(workFiles, 'report.md');
      const modFile = join(workFiles, 'mutable.txt');
      copyFileSync(fixture('sample/references.txt'), refsPath);
      copyFileSync(fixture('sample/report.md'), reportPath);
      writeFileSync(modFile, 'Original content\n');

      const archive = join(dir, 'streaming-modify.nzip');
      expect(runCli('neozip', ['-j', archive, refsPath, reportPath, modFile], { cwd: dir }).code).toBe(
        0,
      );

      writeFileSync(modFile, 'Original content\nModified content!\n');
      const future = new Date(Date.now() + 10_000);
      utimesSync(modFile, future, future);

      const updated = runCli('neozip', ['--update', '-j', archive, refsPath, reportPath, modFile], {
        cwd: dir,
      });
      expect(updated.code).toBe(0);

      const extracted = runCli('neounzip', ['-o', archive, extractDir], { cwd: dir });
      expect(extracted.code).toBe(0);
      expect(readFileSync(join(extractDir, 'mutable.txt'), 'utf8')).toContain('Modified content!');
      expect(readFileSync(join(extractDir, 'references.txt')).equals(readFileSync(refsPath))).toBe(true);
    });
  });
});
