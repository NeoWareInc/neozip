import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fixture } from 'neozip-test-kit';
import { buildProgram } from '../../src/cli';

const OFFICE = fixture('office');
const DOCX = readdirSync(OFFICE)
  .filter((f) => f.endsWith('.docx'))
  .sort()
  .map((f) => join(OFFICE, f));
const PDF = fixture('pdf/Ch_2025-001.pdf');

async function run(...args: string[]): Promise<string> {
  const lines: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => {
    lines.push(a.join(' '));
  });
  const write = vi
    .spyOn(process.stdout, 'write')
    .mockImplementation((chunk: string | Uint8Array) => {
      lines.push(String(chunk));
      return true;
    });
  try {
    await buildProgram()
      .exitOverride()
      .parseAsync(['node', 'neozip-prune', ...args]);
  } finally {
    log.mockRestore();
    write.mockRestore();
  }
  return lines.join('\n');
}

describe('CLI', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'nzd-cli-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  afterEach(() => {
    process.exitCode = 0;
  });

  test('analyze reports shared parts by type', async () => {
    const notes = join(dir, 'notes.txt');
    writeFileSync(notes, 'plain text');
    const report = JSON.parse(await run('analyze', ...DOCX, PDF, notes, '--json'));
    expect(report.files).toHaveLength(DOCX.length + 2);
    expect(report.files.at(-2).container).toBe('pdf');
    expect(report.files.at(-1).mode).toBe('plain');
    expect(report.byType.style.duplicates).toBeGreaterThan(0);
    expect(report.prunableBytes).toBeGreaterThan(0);
  });

  test('create with deflate, then extract', async () => {
    const notes = join(dir, 'notes.txt');
    writeFileSync(notes, 'plain text that should deflate '.repeat(40));
    const archive = join(dir, 'deflate.nzip');
    await run('create', archive, DOCX[0], DOCX[1], notes, '--compression', 'deflate', '-q');
    expect(await run('verify', archive)).toMatch(/all verified/);
    await run('extract', archive, '-d', join(dir, 'deflate-out'));
    expect(readFileSync(join(dir, 'deflate-out', 'notes.txt')).equals(readFileSync(notes))).toBe(true);
  });

  test('create, info, verify and extract', async () => {
    const archive = join(dir, 'a.nzip');
    await run('create', archive, ...DOCX, PDF, '-q');
    expect(await run('info', archive)).toMatch(/shared parts: \d+ stored once/);
    expect(await run('verify', archive)).toMatch(/all verified/);
    await run('extract', archive, '-d', join(dir, 'out'));
    expect(readFileSync(join(dir, 'out', 'Ch_2025-001.pdf')).equals(readFileSync(PDF))).toBe(true);
    expect(process.exitCode ?? 0).toBe(0);
  });

  test('verify sets a failing exit code when a shared part is missing', async () => {
    const archive = join(dir, 'b.nzip');
    await run('create', archive, ...DOCX, '--no-unpack', '-q');
    const bytes = readFileSync(archive);
    let at = bytes.indexOf('META-INF/PRUNE/ITEMS/');
    while (at >= 0) {
      bytes.write('X', at);
      at = bytes.indexOf('META-INF/PRUNE/ITEMS/', at + 1);
    }
    writeFileSync(archive, bytes);
    expect(await run('verify', archive)).toMatch(/FAIL/);
    expect(process.exitCode).toBe(1);
  });
});
