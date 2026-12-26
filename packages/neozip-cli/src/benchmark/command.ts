/**
 * `neozip benchmark` — time and size a set of files.
 *
 * `run` (the default) measures deflate, zstd, and prune.
 * `prune` is the pruning benchmark: the same files as a plain zstd archive
 * and as a pruned archive, plus how many shared part bytes pruning would remove.
 * Uses neozip-prune 1.0 defaults (PDF stream prune and unpack/solid pack on).
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ZipReaderNode, writeZipFile } from 'neozipkit/node';
import {
  analyzeFiles,
  createPrunedArchive,
  verifyPrunedArchive,
  type AnalyzeReport,
  type CreateResult,
} from 'neozip-prune';
import { detectOutputFormat, emitError, emitResult, isJsonOutput, setOutputFormat } from '../cli/output';
import { exitAfterFlush } from '../cli/exit';
import { extractAgentInput } from '../cli/params';
import { ValidationError, rejectControlChars } from '../cli/validate';

const EXIT = {
  SUCCESS: 0,
  GENERIC: 1,
  INTEGRITY: 2,
  PARAMETER: 10,
} as const;

const ACTIONS = ['run', 'prune'] as const;
type Action = (typeof ACTIONS)[number];

interface BenchFile {
  name: string;
  path: string;
}

interface MethodRow {
  id: 'deflate' | 'zstd' | 'prune';
  label: string;
  archive: string;
  archiveSize: number;
  ratio: number;
  createMs: number;
  testMs: number;
  tested: number;
  level: number;
  prunedItems?: number;
  prunedItemBytes?: number;
  skeletonBytes?: number;
  plainBytes?: number;
  prunableBytes?: number;
}

function exitBench(code: number, message?: string): never {
  if (message) {
    if (isJsonOutput()) {
      const names: Record<number, string> = {
        [EXIT.GENERIC]: 'BENCHMARK_ERROR',
        [EXIT.INTEGRITY]: 'INTEGRITY_FAILED',
        [EXIT.PARAMETER]: 'PARAMETER_ERROR',
      };
      emitError({ code: names[code] ?? 'BENCHMARK_ERROR', exitCode: code, message, app: 'zip' });
    } else {
      console.error(`neozip benchmark: ${message}`);
    }
  }
  process.exit(code);
}

function showHelp(): void {
  if (isJsonOutput()) return;
  console.log(`
NeoZip benchmark — compare archive size and speed

Usage:
  neozip benchmark [run] <files...>
  neozip benchmark prune <files...>

run (default) measures deflate, zstd, and the pruning benchmark.
prune compares a plain zstd archive with neozip prune on the same files
and reports shared part bytes that pruning would store once (Office, PDF,
ODF/EPUB/JAR/APK, with unpack/solid pack on by default).

Options:
  --format json     Single JSON object on stdout
  --params '<JSON>' level (1-22, default 9), out
  --json '<JSON>'   { "files": ["docs/"] }
  --level N         zstd and prune level (deflate uses the same level, at most 9)
  --out DIR         Keep the archives in DIR (default: a temporary directory, removed after)

Directories are added recursively. Create time does not include the verify
pass; test time is a separate read of every file.
`);
}

function expandInputs(paths: readonly string[]): BenchFile[] {
  const out: BenchFile[] = [];
  const add = (name: string, filePath: string) => out.push({ name, path: filePath });
  const walk = (dir: string, root: string) => {
    for (const name of fs.readdirSync(dir).sort()) {
      if (name.startsWith('.')) continue;
      const p = path.join(dir, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p, root);
      else if (st.isFile()) add(path.relative(root, p).split(path.sep).join('/'), p);
    }
  };
  for (const p of paths) {
    rejectControlChars(p, `Input "${p}"`);
    if (!fs.existsSync(p)) throw new ValidationError(`Input not found: ${p}`);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, path.join(p, '..'));
    else add(path.basename(p), p);
  }
  if (out.length === 0) throw new ValidationError('No input files found');
  return out;
}

function parseLevel(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 22) {
    throw new ValidationError(`level must be an integer 1-22 (got ${String(raw)})`);
  }
  return n;
}

interface BenchOptions {
  action: Action;
  files: string[];
  level: number;
  out?: string;
  help: boolean;
}

function parseArgs(argv: string[]): BenchOptions {
  const agent = extractAgentInput(argv);
  const opts: BenchOptions = { action: 'run', files: [], level: 9, help: false };
  const params = agent.params ?? {};
  if (params.level !== undefined) opts.level = parseLevel(params.level);
  if (typeof params.out === 'string') opts.out = params.out;
  const payload = agent.payload ?? {};
  if (payload.files !== undefined) {
    if (!Array.isArray(payload.files) || payload.files.some((v) => typeof v !== 'string')) {
      throw new ValidationError('files must be an array of strings');
    }
    opts.files = payload.files as string[];
  }
  if (payload.action === 'run' || payload.action === 'prune') opts.action = payload.action;

  const positionals: string[] = [];
  for (let i = 0; i < agent.argv.length; i++) {
    const a = agent.argv[i];
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--format') i++;
    else if (a.startsWith('--format=')) continue;
    else if (a === '--level') opts.level = parseLevel(agent.argv[++i]);
    else if (a.startsWith('--level=')) opts.level = parseLevel(a.slice('--level='.length));
    else if (a === '--out') {
      const v = agent.argv[++i];
      if (v === undefined) throw new ValidationError('--out requires a directory');
      opts.out = v;
    } else if (a.startsWith('--out=')) opts.out = a.slice('--out='.length);
    else if (a === '--') {
      positionals.push(...agent.argv.slice(i + 1));
      break;
    } else if (a.startsWith('-')) throw new ValidationError(`Unknown option: ${a}`);
    else positionals.push(a);
  }

  if (positionals[0] === 'run' || positionals[0] === 'prune') {
    opts.action = positionals.shift() as Action;
  }
  if (positionals.length > 0) opts.files = positionals;
  return opts;
}

function msSince(start: bigint): number {
  return Math.round(Number(process.hrtime.bigint() - start) / 1e6);
}

function inputBytes(files: readonly BenchFile[]): number {
  return files.reduce((n, f) => n + fs.statSync(f.path).size, 0);
}

async function timePlain(
  archive: string,
  files: readonly BenchFile[],
  method: 8 | 93,
  level: number
): Promise<{ createMs: number; testMs: number; archiveSize: number; tested: number }> {
  const createStart = process.hrtime.bigint();
  await writeZipFile(
    archive,
    files.map((f) => ({ name: f.name, dataPath: f.path, method, level }))
  );
  const createMs = msSince(createStart);
  const testStart = process.hrtime.bigint();
  const reader = ZipReaderNode.open(archive);
  let tested = 0;
  try {
    for (const entry of reader.entries()) {
      if (entry.name.endsWith('/')) continue;
      reader.readEntry(entry);
      tested++;
    }
  } finally {
    reader.close();
  }
  return { createMs, testMs: msSince(testStart), archiveSize: fs.statSync(archive).size, tested };
}

async function timePrune(
  archive: string,
  files: readonly BenchFile[],
  level: number
): Promise<{ createMs: number; testMs: number; archiveSize: number; tested: number; result: CreateResult }> {
  const createStart = process.hrtime.bigint();
  const result = await createPrunedArchive(
    archive,
    files.map((f) => ({ name: f.name, path: f.path })),
    { compression: 'zstd', level, verify: false }
  );
  const createMs = msSince(createStart);
  const testStart = process.hrtime.bigint();
  const verified = await verifyPrunedArchive(archive);
  const testMs = msSince(testStart);
  if (!verified.ok) {
    const failed = verified.entries.filter((e) => !e.ok).length;
    throw Object.assign(new Error(`${failed} of ${verified.entries.length} files failed verification`), {
      integrity: true,
    });
  }
  return {
    createMs,
    testMs,
    archiveSize: result.archiveSize,
    tested: verified.entries.length,
    result,
  };
}

function ratio(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(2)} s`;
}

function printTable(action: Action, bytes: number, fileCount: number, rows: MethodRow[], report: AnalyzeReport | undefined): void {
  const title = action === 'prune' ? 'pruning benchmark' : 'benchmark';
  console.log(`NeoZip ${title}: ${fileCount} files, ${formatBytes(bytes)}`);
  if (report) {
    console.log(
      `  Part pruning would remove ${formatBytes(report.prunableBytes)}`
    );
  }
  const header = ['method', 'size', 'of input', 'create', 'test'];
  const body = rows.map((r) => [
    r.label,
    formatBytes(r.archiveSize),
    `${r.ratio.toFixed(1)}%`,
    seconds(r.createMs),
    seconds(r.testMs),
  ]);
  const cells = [header, ...body];
  const widths = header.map((_, i) => Math.max(...cells.map((row) => row[i].length)));
  for (let i = 0; i < cells.length; i++) {
    const line = cells[i].map((c, col) => (col === 0 ? c.padEnd(widths[col]) : c.padStart(widths[col]))).join('  ');
    console.log(i === 0 ? `\n${line}\n${widths.map((w) => '-'.repeat(w)).join('  ')}` : line);
  }
  const zstd = rows.find((r) => r.id === 'zstd');
  const prune = rows.find((r) => r.id === 'prune');
  if (zstd && prune) {
    const saved = zstd.archiveSize - prune.archiveSize;
    const pct = zstd.archiveSize > 0 ? ((saved / zstd.archiveSize) * 100).toFixed(1) : '-';
    console.log(
      `\nprune vs zstd: ${formatBytes(Math.abs(saved))} ${saved >= 0 ? 'smaller' : 'larger'} (${pct}% of the zstd archive)`
    );
    console.log(
      `  shared parts: ${prune.prunedItems ?? 0} stored once (${formatBytes(prune.prunedItemBytes ?? 0)})`
    );
  }
}

function pruneSummary(report: AnalyzeReport): Record<string, unknown> {
  return {
    inputBytes: report.inputBytes,
    files: report.files.length,
    prunableBytes: report.prunableBytes,
    byType: report.byType,
  };
}

/** Entry: argv after the `benchmark` token has been removed. */
export async function runNeozipBenchmark(argv: string[] = process.argv.slice(2)): Promise<void> {
  setOutputFormat(detectOutputFormat(argv));
  let opts: BenchOptions;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    exitBench(EXIT.PARAMETER, err instanceof Error ? err.message : String(err));
  }

  if (opts.help) {
    showHelp();
    process.exit(EXIT.SUCCESS);
  }
  if (opts.files.length === 0) {
    showHelp();
    exitBench(EXIT.PARAMETER, `benchmark requires files or directories. Actions: ${ACTIONS.join(' | ')}`);
  }

  let files: BenchFile[];
  try {
    files = expandInputs(opts.files);
  } catch (err) {
    exitBench(
      err instanceof ValidationError ? EXIT.PARAMETER : EXIT.GENERIC,
      err instanceof Error ? err.message : String(err)
    );
  }

  const keep = Boolean(opts.out);
  const outDir = opts.out ? path.resolve(opts.out) : fs.mkdtempSync(path.join(os.tmpdir(), 'neozip-bench-'));
  if (keep && !fs.existsSync(outDir)) {
    exitBench(EXIT.PARAMETER, `Output directory does not exist: ${outDir}`);
  }
  if (keep) fs.mkdirSync(outDir, { recursive: true });
  const cleanup = () => {
    if (!keep) fs.rmSync(outDir, { recursive: true, force: true });
  };

  const bytes = inputBytes(files);
  const deflateLevel = Math.min(opts.level, 9);
  const methods: Array<'deflate' | 'zstd' | 'prune'> = opts.action === 'prune' ? ['zstd', 'prune'] : ['deflate', 'zstd', 'prune'];
  const rows: MethodRow[] = [];

  try {
    const report = opts.action === 'prune' ? analyzeFiles(files) : undefined;
    for (const id of methods) {
      const archive = path.join(outDir, id === 'deflate' ? 'deflate.zip' : id === 'zstd' ? 'zstd.nzip' : 'prune.nzip');
      if (id === 'prune') {
        const timed = await timePrune(archive, files, opts.level);
        rows.push({
          id,
          label: 'prune',
          archive,
          archiveSize: timed.archiveSize,
          ratio: ratio(timed.archiveSize, bytes),
          createMs: timed.createMs,
          testMs: timed.testMs,
          tested: timed.tested,
          level: opts.level,
          prunedItems: timed.result.prunedItems,
          prunedItemBytes: timed.result.prunedItemBytes,
          skeletonBytes: timed.result.skeletonBytes,
          plainBytes: timed.result.plainBytes,
          prunableBytes: report?.prunableBytes,
        });
      } else {
        const level = id === 'deflate' ? deflateLevel : opts.level;
        const timed = await timePlain(archive, files, id === 'deflate' ? 8 : 93, level);
        rows.push({
          id,
          label: id,
          archive,
          archiveSize: timed.archiveSize,
          ratio: ratio(timed.archiveSize, bytes),
          createMs: timed.createMs,
          testMs: timed.testMs,
          tested: timed.tested,
          level,
        });
      }
    }

    const zstd = rows.find((r) => r.id === 'zstd');
    const prune = rows.find((r) => r.id === 'prune');
    const versusZstd =
      zstd && prune
        ? {
            savedBytes: zstd.archiveSize - prune.archiveSize,
            savedPercent: ratio(zstd.archiveSize - prune.archiveSize, zstd.archiveSize),
          }
        : undefined;

    if (isJsonOutput()) {
      emitResult({
        command: 'benchmark',
        action: opts.action,
        pdfPruning: true,
        inputBytes: bytes,
        files: files.length,
        level: opts.level,
        deflateLevel,
        out: keep ? outDir : undefined,
        ...(report ? { analyze: pruneSummary(report) } : {}),
        methods: rows,
        ...(versusZstd ? { versusZstd } : {}),
      });
    } else {
      printTable(opts.action, bytes, files.length, rows, report);
      if (keep) console.log(`\narchives kept in ${outDir}`);
    }
  } catch (err) {
    cleanup();
    const message = err instanceof Error ? err.message : String(err);
    const integrity = typeof err === 'object' && err !== null && (err as { integrity?: boolean }).integrity === true;
    exitBench(integrity ? EXIT.INTEGRITY : EXIT.GENERIC, message);
  } finally {
    cleanup();
  }

  await exitAfterFlush(EXIT.SUCCESS);
}
