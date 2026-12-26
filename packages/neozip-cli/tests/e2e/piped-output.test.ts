import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, makeTempDir, removeDir, resolveBin, runCli } from 'neozip-test-kit';
import { setupSuiteIsolation } from './_helpers';

/** Linux pipes hold 64 KiB. Filling most of one first makes a result over 8 KiB overflow it. */
const FILL_PIPE = process.platform === 'linux' ? 'head -c 60000 /dev/zero;' : '';
const SKIP_FILL = process.platform === 'linux' ? 'head -c 60000 > /dev/null;' : '';

interface PipedResult {
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * Run a CLI into a shell pipe whose reader starts late: once the CLI has exited,
 * or after 5 seconds if it is waiting for the reader. A CLI that exits without
 * flushing loses everything the pipe could not hold. With `closeEarly`, the reader
 * closes the pipe instead of reading it, while the CLI still has output queued.
 */
function runWithLateReader(workDir: string, bin: string, args: string[], { closeEarly = false } = {}): Promise<PipedResult> {
  const codeFile = join(mkdtempSync(join(workDir, 'late-reader-')), 'code');
  const script = `
    { ${FILL_PIPE} "$@"; echo $? > "$CODE_FILE"; } | {
      i=0; while [ ! -s "$CODE_FILE" ] && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
      ${closeEarly ? '' : `${SKIP_FILL} cat`}
    }`;
  return new Promise((resolve, reject) => {
    const child = spawn('sh', ['-c', script, 'sh', ...resolveBin(bin), ...args], {
      cwd: workDir,
      env: { ...process.env, NO_COLOR: '1', CODE_FILE: codeFile },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', () => resolve({ code: Number(readFileSync(codeFile, 'utf8')), stdout, stderr }));
  });
}

describe.skipIf(process.platform === 'win32')('large output survives a pipe', () => {
  setupSuiteIsolation();

  const wiki = fixture('zipwiki/earnings-2025.zipwiki');
  let workDir: string;

  beforeAll(() => {
    workDir = realpathSync(makeTempDir('neozip-piped-output-'));
    const docs = join(workDir, 'docs');
    mkdirSync(docs);
    for (let i = 0; i < 150; i++) {
      writeFileSync(join(docs, `quarterly-report-with-a-long-name-${i}.txt`), `Report ${i}\n`.repeat(20));
    }
    const created = runCli('neozip', ['prune', 'create', '-q', 'docs.nzip', 'docs'], { cwd: workDir });
    expect(created.code, created.output).toBe(0);

    const damaged = readFileSync(join(workDir, 'docs.nzip'));
    // Flip one byte of the first file's data, which follows the 30-byte local header, name, and extra field.
    damaged[30 + damaged.readUInt16LE(26) + damaged.readUInt16LE(28) + 12] ^= 0xff;
    writeFileSync(join(workDir, 'damaged.nzip'), damaged);
  });

  afterAll(() => {
    if (workDir) removeDir(workDir);
  });

  const json = ['--format', 'json'];
  it.concurrent.each([
    { bin: 'neozip', args: ['prune', 'create', ...json, '-q', 'new.nzip', 'docs'], code: 0 },
    { bin: 'neozip', args: ['prune', 'info', ...json, 'docs.nzip'], code: 0 },
    { bin: 'neozip', args: ['prune', 'verify', ...json, 'damaged.nzip'], code: 2 },
    { bin: 'neozip', args: ['wiki', 'open', wiki, ...json], code: 0 },
    { bin: 'neounzip', args: ['--dry-run', ...json, 'docs.nzip'], code: 0 },
  ])('$bin $args returns complete JSON', async ({ bin, args, code }) => {
    const result = await runWithLateReader(workDir, bin, args);
    expect(result.code, result.stderr).toBe(code);
    expect(result.stdout.length).toBeGreaterThan(8192);
    expect((JSON.parse(result.stdout) as { ok: boolean }).ok).toBe(code === 0);
  }, 60_000);

  it.concurrent('keeps the exit code when the reader closes early', async () => {
    const result = await runWithLateReader(workDir, 'neozip', ['prune', 'verify', ...json, 'damaged.nzip'], { closeEarly: true });
    expect(result.stderr).not.toContain('EPIPE');
    expect(result.code).toBe(2);
  }, 60_000);
});
