import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveBin, runCli, useTempDir } from 'neozip-test-kit';
import { expectArchiveCreated, setupSuiteIsolation } from './_helpers';

type CliName = 'neozip' | 'neounzip' | 'neolist';

/**
 * Feed interactive stdin responses step-by-step after prompts appear on stdout/stderr,
 * avoiding readline buffering issues when multiple sequential `rl.question` calls run.
 */
function runInteractive(
  bin: CliName,
  args: string[],
  steps: Array<{ waitFor: RegExp; send: string }>,
  cwd: string,
  timeoutMs = 15_000,
): Promise<{ code: number; stdout: string; stderr: string; output: string }> {
  const [cmd, ...prefix] = resolveBin(bin);
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, [...prefix, ...args], {
      cwd,
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let stepIndex = 0;
    let searchOffset = 0;
    let pendingSend = false;

    const tryAdvance = () => {
      if (pendingSend || stepIndex >= steps.length) return;
      const combined = stdout + stderr;
      const slice = combined.slice(searchOffset);
      const match = slice.match(steps[stepIndex].waitFor);
      if (match && match.index !== undefined) {
        pendingSend = true;
        searchOffset += match.index + match[0].length;
        const payload = steps[stepIndex].send;
        stepIndex += 1;
        setTimeout(() => {
          if (proc.stdin.writable) {
            proc.stdin.write(payload);
            if (stepIndex >= steps.length) {
              proc.stdin.end();
            }
          }
          pendingSend = false;
          tryAdvance();
        }, 30);
      }
    };

    proc.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      tryAdvance();
    });
    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      tryAdvance();
    });

    const timer = setTimeout(() => {
      proc.kill('SIGTERM');
      reject(new Error(`Interactive CLI timed out after ${timeoutMs}ms. Output:\n${stdout}${stderr}`));
    }, timeoutMs);

    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        code: code ?? -1,
        stdout,
        stderr,
        output: stdout + stderr,
      });
    });
  });
}

describe('Interactive stdin user input prompts (replaces test-user-input.ts)', () => {
  setupSuiteIsolation();
  const makeDir = useTempDir('neozip-user-input-');

  function createMultiFileArchive(dir: string): { archive: string; srcDir: string } {
    const srcDir = join(dir, 'src');
    mkdirSync(srcDir, { recursive: true });
    writeFileSync(join(srcDir, 'file1.txt'), 'New file 1 content\n');
    writeFileSync(join(srcDir, 'file2.txt'), 'New file 2 content\n');
    const archive = join(dir, 'multi.nzip');
    const res = runCli(
      'neozip',
      ['-j', archive, join(srcDir, 'file1.txt'), join(srcDir, 'file2.txt')],
      { cwd: dir },
    );
    expect(res.code).toBe(0);
    expectArchiveCreated(archive);
    return { archive, srcDir };
  }

  it('neounzip overwrite prompt: "y" overwrites existing file', () => {
    const dir = realpathSync(makeDir());
    const { archive } = createMultiFileArchive(dir);
    const outDir = join(dir, 'out');
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'file1.txt'), 'Existing file 1');

    const res = runCli('neounzip', [archive, outDir], { cwd: dir, input: 'y\n' });
    expect(res.code).toBe(0);
    expect(readFileSync(join(outDir, 'file1.txt'), 'utf8')).toBe('New file 1 content\n');
    expect(readFileSync(join(outDir, 'file2.txt'), 'utf8')).toBe('New file 2 content\n');
  });

  it('neounzip overwrite prompt: "n" preserves existing file', () => {
    const dir = realpathSync(makeDir());
    const { archive } = createMultiFileArchive(dir);
    const outDir = join(dir, 'out');
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'file1.txt'), 'Existing file 1');

    const res = runCli('neounzip', [archive, outDir], { cwd: dir, input: 'n\n' });
    expect(res.code).toBe(0);
    expect(readFileSync(join(outDir, 'file1.txt'), 'utf8')).toBe('Existing file 1');
    expect(readFileSync(join(outDir, 'file2.txt'), 'utf8')).toBe('New file 2 content\n');
  });

  it('neounzip overwrite prompt: "a" overwrites all remaining files without prompting again', () => {
    const dir = realpathSync(makeDir());
    const { archive } = createMultiFileArchive(dir);
    const outDir = join(dir, 'out');
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'file1.txt'), 'Old 1');
    writeFileSync(join(outDir, 'file2.txt'), 'Old 2');

    const res = runCli('neounzip', [archive, outDir], { cwd: dir, input: 'a\n' });
    expect(res.code).toBe(0);
    expect(readFileSync(join(outDir, 'file1.txt'), 'utf8')).toBe('New file 1 content\n');
    expect(readFileSync(join(outDir, 'file2.txt'), 'utf8')).toBe('New file 2 content\n');
  });

  it('neounzip overwrite prompt: "q" quits extraction cleanly', () => {
    const dir = realpathSync(makeDir());
    const { archive } = createMultiFileArchive(dir);
    const outDir = join(dir, 'out');
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'file1.txt'), 'Old 1');

    const res = runCli('neounzip', [archive, outDir], { cwd: dir, input: 'q\n' });
    expect(res.code).toBe(0);
    expect(readFileSync(join(outDir, 'file1.txt'), 'utf8')).toBe('Old 1');
    expect(existsSync(join(outDir, 'file2.txt'))).toBe(false);
  });

  it('neozip -e prompts for password when -P is omitted, and neounzip prompts for password on extraction', async () => {
    const dir = realpathSync(makeDir());
    const srcFile = join(dir, 'secret.txt');
    writeFileSync(srcFile, 'Interactive password payload\n');
    const archive = join(dir, 'prompted-enc.nzip');

    const created = await runInteractive(
      'neozip',
      ['-e', '-j', archive, srcFile],
      [{ waitFor: /Enter password:/, send: 'promptPass123\n' }],
      dir,
    );
    expect(created.code).toBe(0);
    expectArchiveCreated(archive);

    const badOut = join(dir, 'bad-out');
    mkdirSync(badOut, { recursive: true });
    const badRes = await runInteractive(
      'neounzip',
      ['-P', archive, badOut],
      [{ waitFor: /Enter password:/, send: 'wrongPass\n' }],
      dir,
    );
    expect(existsSync(join(badOut, 'secret.txt'))).toBe(false);
    expect(badRes.output.toLowerCase()).toMatch(/password|failed|error|incorrect/);

    const goodOut = join(dir, 'good-out');
    mkdirSync(goodOut, { recursive: true });
    const goodRes = await runInteractive(
      'neounzip',
      [archive, goodOut, '--password'],
      [{ waitFor: /Enter password:/, send: 'promptPass123\n' }],
      dir,
    );
    expect(goodRes.code).toBe(0);
    expect(readFileSync(join(goodOut, 'secret.txt'), 'utf8')).toBe(
      'Interactive password payload\n',
    );
  });

  it('neozip --interactive-comments reads multi-line archive comment terminated by empty line', async () => {
    const dir = realpathSync(makeDir());
    const srcFile = join(dir, 'doc.txt');
    writeFileSync(srcFile, 'Commented doc\n');
    const archive = join(dir, 'interactive-comment.nzip');

    const created = await runInteractive(
      'neozip',
      ['--interactive-comments', '-j', archive, srcFile],
      [
        {
          waitFor: /Enter archive comment/,
          send: 'Archive line one\nSecond line\n\n',
        },
        {
          waitFor: /Enter comment for doc\.txt:/,
          send: 'Doc file comment\n',
        },
      ],
      dir,
    );
    expect(created.code).toBe(0);
    expectArchiveCreated(archive);

    const listed = runCli('neolist', [archive], { cwd: dir });
    expect(listed.code).toBe(0);
    expect(listed.stdout).toContain('Archive line one');
  });

  it('neozip -c reads per-file comments interactively', async () => {
    const dir = realpathSync(makeDir());
    const f1 = join(dir, 'one.txt');
    const f2 = join(dir, 'two.txt');
    writeFileSync(f1, 'one\n');
    writeFileSync(f2, 'two\n');
    const archive = join(dir, 'per-file-comments.nzip');

    const created = await runInteractive(
      'neozip',
      ['-c', '-j', archive, f1, f2],
      [
        { waitFor: /Enter comment for one\.txt:/, send: 'First comment\n' },
        { waitFor: /Enter comment for two\.txt:/, send: 'Second comment\n' },
      ],
      dir,
    );
    expect(created.code).toBe(0);
    expectArchiveCreated(archive);

    const jsonRes = runCli('neolist', ['-j', archive], { cwd: dir });
    expect(jsonRes.code).toBe(0);
    expect(jsonRes.stdout).toContain('First comment');
    expect(jsonRes.stdout).toContain('Second comment');
  });

  it('neolist never blocks on stdin prompts even for encrypted archives', () => {
    const dir = realpathSync(makeDir());
    const srcFile = join(dir, 'enc.txt');
    writeFileSync(srcFile, 'enc\n');
    const archive = join(dir, 'enc.nzip');
    expect(
      runCli('neozip', ['-e', '-P', 'pass123', '-j', archive, srcFile], { cwd: dir }).code,
    ).toBe(0);

    const listed = runCli('neolist', [archive], { cwd: dir });
    expect(listed.code).toBe(0);
    expect(listed.stdout).toContain('enc.txt');
  });
});
