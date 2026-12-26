/**
 * `neozip prune` — archives that store parts shared across Office documents
 * and PDFs once, and rebuild every original byte-for-byte (zlib-exact /
 * preflate solid pack). Library: neozip-prune.
 *
 * Verbs: analyze | create | extract | verify | info
 * Format spec: neozip-prune/docs/NEOZIP_PRUNE_FORMAT.md
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  analyzeFiles,
  archiveInfo,
  createPrunedArchive,
  extractPrunedArchive,
  verifyPrunedArchive,
  IntegrityError,
  PRUNE_PART_TYPES,
  type AnalyzeReport,
  type ExtractResult,
  type InputFile,
} from 'neozip-prune';
import { detectOutputFormat, setOutputFormat, isJsonOutput, emitResult, emitError } from '../cli/output';
import { exitAfterFlush } from '../cli/exit';
import { extractAgentInput } from '../cli/params';
import { ValidationError, assertSafeArchiveName, validateSafeOutputDir, rejectControlChars } from '../cli/validate';
import { PRUNE_EXIT_CODES } from '../exit-codes';
import {
  PrunedProofError,
  preflightPrunedProof,
  timestampPrunedArchive,
  tokenizePrunedArchive,
  verifyPrunedProofs,
  type PrunedProofResult,
} from './proofs';
import { pruneMerkleRoot } from 'neozip-prune/blockchain';
import { getSupportedNetworkNames } from 'neozip-blockchain';
import { isSupportedNetwork } from '../neozip/blockchain';

const PRUNE_EXIT = {
  SUCCESS: PRUNE_EXIT_CODES.SUCCESS,
  GENERIC: PRUNE_EXIT_CODES.PRUNE_ERROR,
  INTEGRITY: PRUNE_EXIT_CODES.INTEGRITY_FAILED,
  PARAMETER: PRUNE_EXIT_CODES.PARAMETER_ERROR,
  ARCHIVE_NOT_FOUND: PRUNE_EXIT_CODES.CANT_FIND_ARCHIVE,
} as const;

const EXIT_CODE_NAMES: Record<number, string> = Object.fromEntries(
  Object.entries(PRUNE_EXIT_CODES).map(([name, code]) => [code, name])
);

const VERBS = ['analyze', 'create', 'extract', 'verify', 'info'] as const;
type Verb = (typeof VERBS)[number];

const TOP_PARTS = 15;

/** Exit after a failed prune check, carrying the process exit code. */
class PruneCliError extends Error {
  constructor(
    readonly exitCode: number,
    message: string
  ) {
    super(message);
    this.name = 'PruneCliError';
  }
}

async function exitPrune(code: number, message?: string): Promise<never> {
  if (message) {
    if (isJsonOutput()) {
      emitError({ code: EXIT_CODE_NAMES[code] ?? 'PRUNE_ERROR', exitCode: code, message, app: 'zip' });
    } else {
      console.error(`neozip prune: ${message}`);
    }
  }
  return exitAfterFlush(code);
}

function showPruneHelp(): void {
  if (isJsonOutput()) return;
  console.log(`
NeoZip prune — store shared Office/PDF/ZIP-container parts once (neozip-prune 1.0)

Usage:
  neozip prune analyze <files...>
  neozip prune create <out.nzip> <files...> [--compression zstd|deflate] [--level N] [--pdf|--no-pdf] [--unpack|--no-unpack] [--threads N] [--max-member-mb N] [--max-inflated-mb N] [--sha256] [--merkle] [--no-verify] [--dry-run] [-ts | -b [-bd | -bm]] [-n NETWORK] [-w KEY]
  neozip prune extract <in.nzip> [-d dir] [entry...]
  neozip prune verify <in.nzip> [--online]
  neozip prune info <in.nzip>

Options:
  --format json       Single JSON object on stdout ({ "ok": true, command: "prune", action, ... })
  --params '<JSON>'   Control options: compression, level, pdf, unpack, threads, maxMemberMb, maxInflatedMb, sha256, merkle, verify, exdir, dryRun, quiet, blockchain, blockchainTokenService, blockchainDefault, blockchainMint, network, nonInteractive, online (timestamp / tokenize also accepted)
  --json '<JSON>'     Payload: { "archive": "out.nzip", "files": ["docs/"], "filePatterns": ["a.docx"] }
  --compression ALG   zstd (default) or deflate — used for plain leftovers, small skeletons, and the manifest
  --level N           Plain-file level (zstd default 7 / 1-22; deflate default 6 / 0-9)
  --pdf / --no-pdf    Part-prune PDF stream bodies (default on; encrypted PDFs stay whole)
  --unpack / --no-unpack  Unpack Deflate/Flate into the solid pack, matchMode 0x04 (default on; --no-unpack = PART_CRC32 / v1)
  --threads N         Preflate worker threads
  --max-member-mb N   Max compressed member size for unpack (default 64)
  --max-inflated-mb N Max inflated size per member (default 256)
  --sha256            Store each file's SHA-256 (Extra Field 0x014E)
  --merkle            Store each file's SHA-256 so an archive Merkle root can be calculated
  --no-verify         Skip restoring each file after create
  --dry-run           create: report shared parts without writing (same as analyze)
  -ts, --timestamp    create: submit the archive Merkle root to the Token Service (META-INF/TS-SUBMIT.NZIP)
  -b, --blockchain    create: tokenize — mint an NFT for the archive Merkle root from your wallet (META-INF/TOKEN.NZIP);
                      an existing token for the same root is offered first (--tokenize is an alias)
  -bd, --blockchain-default  create: with -b, reuse a token you own for this root, else mint (no prompt)
  -bm, --blockchain-mint     create: with -b, always mint a new token
  -n, --network NAME  create: network for -ts / -b (default: your configured network)
  -w, --wallet-key K  create: one-off wallet key override for -b (default: connection store)
  --non-interactive   create: never prompt (reuse an owned token, else mint)
  --online            verify: ask the Token Service / chain to confirm any proof
  -d, --exdir DIR     extract: output directory (default .)
  -q, --quiet         create: only print the summary (progress stays off)

Directories are added recursively. Shared Office/PDF/ODF/EPUB/JAR/APK parts and
unpacked Deflate members are rebuilt byte-for-byte. Every restored file is checked
against its size and CRC-32, and against SHA-256 when that was stored.
Default create writes manifest v3 / matchMode 0x04 (UNPACKED_SOLID). The Merkle root
of a pruned archive is the standard v1 root over each file's rebuilt bytes; proofs are
appended in place. "neozip upgrade", "neozip mint" and neounzip handle pruned archives too.
Standard unzip tools list pruned archives but refuse methods 0xD0 (documents) and 0xD1 (shared parts).

See AGENTS.md and skills/neozip-prune.
`);
}

type PruneCompression = 'zstd' | 'deflate';

interface PruneOptions {
  verb?: Verb;
  archive?: string;
  files: string[];
  /** extract/verify: only these entry names (payload `filePatterns` or trailing positionals). */
  filePatterns: string[];
  compression?: PruneCompression;
  level?: number;
  pdf: boolean;
  unpack: boolean;
  threads?: number;
  maxMemberMb?: number;
  maxInflatedMb?: number;
  sha256: boolean;
  merkle: boolean;
  verify: boolean;
  timestamp: boolean;
  tokenize: boolean;
  /** `-bd`: reuse a token you already own for this root (else mint). `-bm`: always mint. */
  tokenMode?: 'default' | 'mint';
  nonInteractive: boolean;
  online: boolean;
  network?: string;
  walletKey?: string;
  exdir?: string;
  dryRun: boolean;
  quiet: boolean;
  help: boolean;
}

function asStringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
    throw new ValidationError(`${label} must be an array of strings`);
  }
  return value as string[];
}

function parseCompression(raw: unknown): PruneCompression {
  if (raw === 'zstd' || raw === 'deflate') return raw;
  throw new ValidationError(`compression must be zstd or deflate (got ${String(raw)})`);
}

function parseLevel(raw: unknown, compression: PruneCompression = 'zstd'): number {
  const n = Number(raw);
  if (!Number.isInteger(n)) {
    throw new ValidationError(`level must be an integer (got ${String(raw)})`);
  }
  if (compression === 'deflate') {
    if (n < 0 || n > 9) {
      throw new ValidationError(`deflate level must be 0-9 (got ${String(raw)})`);
    }
  } else if (n < 1 || n > 22) {
    throw new ValidationError(`zstd level must be an integer 1-22 (got ${String(raw)})`);
  }
  return n;
}

function parsePruneArgs(argv: string[]): PruneOptions {
  const agent = extractAgentInput(argv);
  const opts: PruneOptions = {
    files: [],
    filePatterns: [],
    pdf: true,
    unpack: true,
    sha256: false,
    merkle: false,
    verify: true,
    timestamp: false,
    tokenize: false,
    nonInteractive: false,
    online: false,
    dryRun: false,
    quiet: false,
    help: false,
  };

  const params = agent.params ?? {};
  if (params.compression !== undefined) opts.compression = parseCompression(params.compression);
  if (params.pdf !== undefined) opts.pdf = params.pdf !== false;
  if (params.unpack !== undefined) opts.unpack = params.unpack !== false;
  if (params.threads !== undefined) opts.threads = Number(params.threads);
  if (params.maxMemberMb !== undefined) opts.maxMemberMb = Number(params.maxMemberMb);
  if (params.maxInflatedMb !== undefined) opts.maxInflatedMb = Number(params.maxInflatedMb);
  if (params.sha256 !== undefined) opts.sha256 = params.sha256 === true;
  if (params.merkle !== undefined) opts.merkle = params.merkle === true;
  if (params.verify !== undefined) opts.verify = params.verify !== false;
  // `blockchain` / `blockchainTokenService` / `blockchainDefault` / `blockchainMint` are the regular
  // `neozip` param names; `tokenize` / `timestamp` stay as the prune-specific spellings.
  if (params.timestamp !== undefined) opts.timestamp = params.timestamp === true;
  if (params.blockchainTokenService === true) opts.timestamp = true;
  if (params.tokenize !== undefined) opts.tokenize = params.tokenize === true;
  if (params.blockchain === true) opts.tokenize = true;
  if (params.blockchainDefault === true && params.blockchainMint === true) {
    throw new ValidationError('blockchainDefault and blockchainMint cannot be combined');
  }
  if (params.blockchainDefault === true) {
    opts.tokenize = true;
    opts.tokenMode = 'default';
  }
  if (params.blockchainMint === true) {
    opts.tokenize = true;
    opts.tokenMode = 'mint';
  }
  if (params.nonInteractive === true) opts.nonInteractive = true;
  if (params.online !== undefined) opts.online = params.online === true;
  if (typeof params.network === 'string') opts.network = params.network;
  if (typeof params.exdir === 'string') opts.exdir = params.exdir;
  if (params.dryRun !== undefined) opts.dryRun = params.dryRun === true;
  if (params.quiet !== undefined) opts.quiet = params.quiet === true;

  const payload = agent.payload ?? {};
  if (payload.archive !== undefined) {
    if (typeof payload.archive !== 'string') throw new ValidationError('archive must be a string');
    opts.archive = payload.archive;
  }
  if (payload.files !== undefined) opts.files = asStringArray(payload.files, 'files');
  if (payload.filePatterns !== undefined) opts.filePatterns = asStringArray(payload.filePatterns, 'filePatterns');
  if (typeof payload.exdir === 'string') opts.exdir = payload.exdir;

  const positionals: string[] = [];
  const args = agent.argv;
  let rawLevel: unknown = params.level;
  let sawBd = false;
  let sawBm = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--format') i++;
    else if (a.startsWith('--format=')) continue;
    else if (a === '--compression') opts.compression = parseCompression(args[++i]);
    else if (a.startsWith('--compression=')) opts.compression = parseCompression(a.slice('--compression='.length));
    else if (a === '--level') rawLevel = args[++i];
    else if (a.startsWith('--level=')) rawLevel = a.slice('--level='.length);
    else if (a === '--pdf') opts.pdf = true;
    else if (a === '--no-pdf') opts.pdf = false;
    else if (a === '--unpack') opts.unpack = true;
    else if (a === '--no-unpack') opts.unpack = false;
    else if (a === '--threads') opts.threads = Number(args[++i]);
    else if (a.startsWith('--threads=')) opts.threads = Number(a.slice('--threads='.length));
    else if (a === '--max-member-mb') opts.maxMemberMb = Number(args[++i]);
    else if (a.startsWith('--max-member-mb=')) opts.maxMemberMb = Number(a.slice('--max-member-mb='.length));
    else if (a === '--max-inflated-mb') opts.maxInflatedMb = Number(args[++i]);
    else if (a.startsWith('--max-inflated-mb=')) opts.maxInflatedMb = Number(a.slice('--max-inflated-mb='.length));
    else if (a === '--sha256') opts.sha256 = true;
    else if (a === '--merkle') opts.merkle = true;
    else if (a === '--no-verify') opts.verify = false;
    else if (a === '-ts' || a === '--timestamp') opts.timestamp = true;
    // Same spellings as `neozip`: -b/--blockchain (also -bt), -bd (reuse your token), -bm (always mint).
    else if (a === '-b' || a === '--blockchain' || a === '-bt' || a === '--blockchain-token' || a === '--tokenize') opts.tokenize = true;
    else if (a === '-bd' || a === '--blockchain-default') {
      opts.tokenize = true;
      sawBd = true;
      opts.tokenMode = 'default';
    } else if (a === '-bm' || a === '--blockchain-mint') {
      opts.tokenize = true;
      sawBm = true;
      opts.tokenMode = 'mint';
    } else if (a === '--non-interactive') opts.nonInteractive = true;
    else if (a === '--online') opts.online = true;
    else if (a === '-n' || a === '--network') opts.network = args[++i];
    else if (a.startsWith('--network=')) opts.network = a.slice('--network='.length);
    else if (a === '-w' || a === '--wallet-key') opts.walletKey = args[++i];
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '-q' || a === '--quiet') opts.quiet = true;
    else if (a === '-d' || a === '--exdir' || a === '--dir') {
      const v = args[++i];
      if (v === undefined) throw new ValidationError(`${a} requires a directory`);
      opts.exdir = v;
    } else if (a === '--') {
      positionals.push(...args.slice(i + 1));
      break;
    } else if (a.startsWith('-')) throw new ValidationError(`Unknown option: ${a}`);
    else positionals.push(a);
  }
  if (rawLevel !== undefined) opts.level = parseLevel(rawLevel, opts.compression ?? 'zstd');
  if (sawBd && sawBm) throw new ValidationError('-bd and -bm cannot be combined');
  if (opts.timestamp && opts.tokenize) {
    throw new ValidationError('-ts (timestamp) and -b (tokenize) cannot be combined; mint a timestamped archive with "neozip mint"');
  }
  if (opts.network !== undefined) {
    if (!opts.network) throw new ValidationError('-n/--network requires a network name');
    if (!isSupportedNetwork(opts.network)) {
      throw new ValidationError(`Unsupported network: "${opts.network}". Supported networks: ${getSupportedNetworkNames().join(', ')}`);
    }
  }

  const verb = positionals.shift();
  if (verb !== undefined) {
    if (!(VERBS as readonly string[]).includes(verb)) {
      throw new ValidationError(`Unknown prune verb '${verb}'. Use: ${VERBS.join(' | ')}`);
    }
    opts.verb = verb as Verb;
  }

  if (opts.verb === 'analyze') {
    if (positionals.length > 0) opts.files = positionals;
  } else if (positionals.length > 0) {
    opts.archive = positionals[0];
    if (positionals.length > 1) {
      if (opts.verb === 'extract' || opts.verb === 'verify') {
        opts.filePatterns = positionals.slice(1);
      } else {
        opts.files = positionals.slice(1);
      }
    }
  }
  return opts;
}

/** Create progress on stderr (stdout stays clean for JSON / summary). */
function makeCreateProgress(quiet: boolean): ((p: { phase: string; ratio?: number; file?: string }) => void) | undefined {
  if (quiet || isJsonOutput()) return undefined;
  let last = 0;
  return (p) => {
    const now = Date.now();
    if (now - last < 100 && p.ratio !== 1) return;
    last = now;
    const pct = p.ratio != null ? ` ${Math.round(p.ratio * 100)}%` : '';
    const file = p.file ? ` ${path.basename(p.file)}` : '';
    process.stderr.write(`\r  ${p.phase}${pct}${file}\x1b[K`);
    if (p.phase === 'verify' && (p.ratio === 1 || p.ratio === undefined)) process.stderr.write('\n');
  };
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function pct(part: number, whole: number): string {
  return whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '-';
}

function table(rows: (string | number)[][]): string {
  const cells = rows.map((r) => r.map(String));
  const widths = cells[0].map((_, i) => Math.max(...cells.map((r) => (r[i] ?? '').length)));
  return cells
    .map((r, ri) => {
      const line = r
        .map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i])))
        .join('  ')
        .trimEnd();
      return ri === 0 ? `${line}\n${widths.map((w) => '-'.repeat(w)).join('  ')}` : line;
    })
    .join('\n');
}

/**
 * Files keep their base name; a directory contributes every file below it,
 * named relative to the directory's parent (same as the neozip-prune CLI).
 */
function expandInputs(paths: readonly string[], exclude?: string): InputFile[] {
  const skip = exclude ? path.resolve(exclude) : undefined;
  const out: InputFile[] = [];
  const add = (name: string, p: string) => {
    if (skip && path.resolve(p) === skip) return;
    out.push({ name, path: p });
  };
  const walk = (dir: string, root: string) => {
    for (const name of fs.readdirSync(dir).sort()) {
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

function requireArchive(opts: PruneOptions, mustExist: boolean): string {
  if (!opts.archive) {
    throw new PruneCliError(PRUNE_EXIT.PARAMETER, `prune ${opts.verb} requires an archive path`);
  }
  const archive = assertSafeArchiveName(opts.archive);
  if (mustExist && !fs.existsSync(archive)) {
    throw new PruneCliError(PRUNE_EXIT.ARCHIVE_NOT_FOUND, `Archive not found: ${archive}`);
  }
  return archive;
}

function requireFiles(opts: PruneOptions): void {
  if (opts.files.length === 0) {
    throw new PruneCliError(PRUNE_EXIT.PARAMETER, `prune ${opts.verb} requires files or directories`);
  }
}

function printAnalyze(report: AnalyzeReport): void {
  const zips = report.files.filter((f) => f.container === 'zip').length;
  const whole = report.files.length - zips;
  console.log(
    `${report.files.length} files, ${formatBytes(report.inputBytes)} (${zips} ZIP containers, ${whole} stored whole)\n`
  );
  const rows: (string | number)[][] = [['part type', 'parts', 'stored', 'duplicates', 'dup bytes', 'dup %']];
  for (const type of PRUNE_PART_TYPES) {
    const t = report.byType[type];
    if (!t) continue;
    rows.push([type, t.parts, formatBytes(t.bytes), t.duplicates, formatBytes(t.duplicateBytes), pct(t.duplicateBytes, t.bytes)]);
  }
  if (rows.length > 1) console.log(table(rows));
  console.log(`\nPart pruning would remove ${formatBytes(report.prunableBytes)} from the documents.`);
  const shared = report.parts.filter((p) => p.duplicates > 0).slice(0, TOP_PARTS);
  if (shared.length > 0) {
    const partRows: (string | number)[][] = [['part', 'files', 'stored', 'duplicates', 'dup bytes']];
    for (const p of shared) {
      partRows.push([p.name, p.count, formatBytes(p.bytes), p.duplicates, formatBytes(p.duplicateBytes)]);
    }
    console.log('\n' + table(partRows));
  }
}

function cmdAnalyze(opts: PruneOptions): void {
  requireFiles(opts);
  const report = analyzeFiles(expandInputs(opts.files), { pdf: opts.pdf });
  if (isJsonOutput()) emitResult({ command: 'prune', action: 'analyze', ...report });
  else printAnalyze(report);
}

async function cmdCreate(opts: PruneOptions): Promise<void> {
  const archive = requireArchive(opts, false);
  requireFiles(opts);
  const inputs = expandInputs(opts.files, archive);

  if (opts.dryRun) {
    const report = analyzeFiles(inputs, { pdf: opts.pdf });
    if (isJsonOutput()) {
      emitResult({ command: 'prune', action: 'create', dryRun: true, archive, ...report });
    } else {
      console.log(`Dry run: ${archive} would not be written.\n`);
      printAnalyze(report);
    }
    return;
  }

  const outDir = path.dirname(path.resolve(archive));
  if (!fs.existsSync(outDir)) {
    throw new PruneCliError(PRUNE_EXIT.PARAMETER, `Output directory does not exist: ${outDir}`);
  }

  const compression = opts.compression ?? 'zstd';
  const wantsProof = opts.timestamp || opts.tokenize;
  if (wantsProof) {
    // Fail before writing anything when the network or connection store cannot support the proof.
    const notReady = preflightPrunedProof(opts.tokenize ? 'token' : 'timestamp', opts);
    if (notReady) throw new PruneCliError(PRUNE_EXIT.PARAMETER, notReady);
  }
  const showProgress = makeCreateProgress(opts.quiet);
  const res = await createPrunedArchive(archive, inputs, {
    verify: opts.verify,
    compression,
    level: opts.level,
    // A proof binds the archive Merkle root, so every file's SHA-256 is stored (as NeoZip Desktop does).
    sha256: opts.sha256 || wantsProof,
    merkle: opts.merkle || wantsProof,
    pdf: opts.pdf,
    unpack: opts.unpack,
    threads: opts.threads,
    maxMemberBytes:
      opts.maxMemberMb != null ? opts.maxMemberMb * 1024 * 1024 : undefined,
    maxInflatedBytes:
      opts.maxInflatedMb != null ? opts.maxInflatedMb * 1024 * 1024 : undefined,
    onProgress: showProgress,
    onEntry:
      isJsonOutput() || opts.quiet
        ? undefined
        : (e) =>
            console.log(
              e.mode === 'parts'
                ? `  ${e.name}  ${formatBytes(e.size)} -> ${formatBytes(e.storedSize)}, ${e.restoredParts?.length ?? 0} shared parts`
                : `  ${e.name}  ${formatBytes(e.size)} -> ${formatBytes(e.storedSize)} plain (${e.reason ?? compression})`
            ),
  });
  if (showProgress) process.stderr.write('\r\x1b[K');

  let proof: PrunedProofResult | undefined;
  if (wantsProof) {
    try {
      const { root } = await pruneMerkleRoot(archive);
      if (!root) throw new PrunedProofError('The archive has no content entries to bind a proof to');
      const proofOptions = {
        network: opts.network,
        walletKey: opts.walletKey,
        merkleRoot: root,
        tokenMode: opts.tokenMode,
        nonInteractive: opts.nonInteractive || isJsonOutput(),
      };
      proof =
        (opts.tokenize
          ? await tokenizePrunedArchive(archive, proofOptions)
          : await timestampPrunedArchive(archive, proofOptions)) ?? undefined;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new PruneCliError(
        PRUNE_EXIT.GENERIC,
        `${archive} was written, but the ${opts.tokenize ? 'token' : 'timestamp'} failed: ${reason}`
      );
    }
  }

  if (isJsonOutput()) {
    emitResult({
      command: 'prune',
      action: 'create',
      archive,
      compression,
      verified: opts.verify,
      ...res,
      manifest: slimManifest(res.manifest),
      ...(proof ? { proof } : {}),
    });
    return;
  }
  console.log(
    `${archive}: ${res.manifest.entries.length} files, ${formatBytes(res.inputBytes)} -> ${formatBytes(res.archiveSize)} (${pct(res.archiveSize, res.inputBytes)})`
  );
  console.log(
    `  format v${res.manifest.version}, matchMode 0x${Number(res.manifest.matchMode).toString(16).padStart(2, '0')}`
  );
  console.log(
    `  shared parts: ${res.prunedItems} stored once (${formatBytes(res.prunedItemBytes)}); skeletons ${formatBytes(res.skeletonBytes)}; plain ${formatBytes(res.plainBytes)}`
  );
  if (proof) {
    console.log(`  Merkle root: ${proof.merkleRoot}`);
    console.log(
      proof.kind === 'token'
        ? `  ${proof.reusedToken ? 'Attached existing token' : 'Tokenized'} on ${proof.network}${proof.tokenId ? ` (token #${proof.tokenId})` : ''}: ${proof.sidecar}`
        : `  Timestamp submitted on ${proof.network}: ${proof.sidecar} (run \`neozip upgrade\` once the batch is confirmed)`
    );
  }
}

const PROOF_FAILURES = new Set(['merkle-mismatch', 'integrity-error', 'invalid-proof', 'incomplete-proof', 'token-invalid', 'unconfirmed']);

async function reportRestore(
  res: ExtractResult,
  action: 'extract' | 'verify',
  archive: string,
  exdir?: string,
  proofs?: Awaited<ReturnType<typeof verifyPrunedProofs>>
): Promise<void> {
  const failed = res.entries.filter((e) => !e.ok).length;
  const proof = proofs && proofs.status !== 'none' ? proofs : undefined;
  const proofFailed = proof ? PROOF_FAILURES.has(proof.status) : false;
  if (isJsonOutput()) {
    if (res.ok) {
      emitResult({
        command: 'prune',
        action,
        archive,
        ...(exdir ? { exdir } : {}),
        ...res,
        ...(proof ? { proof: { kind: proof.kind, status: proof.status, merkle: proof.merkle } } : {}),
      });
    } else {
      process.stdout.write(
        JSON.stringify(
          {
            ok: false,
            command: 'prune',
            action,
            archive,
            entries: res.entries,
            error: {
              code: 'INTEGRITY_FAILED',
              exitCode: PRUNE_EXIT.INTEGRITY,
              message: `${failed} of ${res.entries.length} files failed verification`,
              app: 'unzip',
            },
          },
          null,
          2
        ) + '\n'
      );
    }
  } else {
    for (const e of res.entries) {
      console.log(e.ok ? `  ok    ${e.name} (${formatBytes(e.size)})` : `  FAIL  ${e.name}: ${e.error}`);
    }
    const verb = action === 'extract' ? `extracted to ${exdir}` : 'verified';
    console.log(
      failed === 0
        ? `${archive}: ${verb}, ${res.entries.length} files, all checks passed`
        : `${archive}: ${failed} of ${res.entries.length} files failed`
    );
    if (proof) console.log(`  proof: ${proof.kind} ${proof.status} (Merkle root ${proof.merkle.root ?? 'unknown'})`);
  }
  if (!res.ok || proofFailed) await exitPrune(PRUNE_EXIT.INTEGRITY);
}

function extractOpts(opts: PruneOptions): { entries?: readonly string[] } {
  return opts.filePatterns.length > 0 ? { entries: opts.filePatterns } : {};
}

/**
 * Drop per-part rebuild detail from agent JSON. Full `restoredParts` (offsets,
 * flatePieces, …) routinely exceeds spawn/pipe buffers on multi-file creates;
 * agents need counts and sizes, not the rebuild table.
 */
function slimManifest(manifest: any): any {
  if (!manifest) return manifest;
  const flatePack = manifest.flatePack
    ? {
        storeName: manifest.flatePack.storeName,
        method: manifest.flatePack.method,
        compressedSize: manifest.flatePack.compressedSize,
        uncompressedSize: manifest.flatePack.uncompressedSize,
        chunks: manifest.flatePack.chunks,
      }
    : undefined;
  const entries = Array.isArray(manifest.entries)
    ? manifest.entries.map((e: any) => {
        const { restoredParts, reconBlob, ...rest } = e;
        return {
          ...rest,
          restoredPartCount: Array.isArray(restoredParts) ? restoredParts.length : undefined,
        };
      })
    : manifest.entries;
  return { ...manifest, ...(flatePack ? { flatePack } : {}), entries };
}

async function cmdExtract(opts: PruneOptions): Promise<void> {
  const archive = requireArchive(opts, true);
  const exdir = validateSafeOutputDir(opts.exdir ?? '.', 'Extraction directory');
  const filter = extractOpts(opts);
  if (opts.dryRun) {
    const info = archiveInfo(archive);
    const entries =
      filter.entries && filter.entries.length > 0
        ? info.entries.filter((e) => filter.entries!.includes(e.name))
        : info.entries;
    if (isJsonOutput()) {
      emitResult({
        command: 'prune',
        action: 'extract',
        dryRun: true,
        archive,
        exdir,
        entries: entries.map((e) => ({ name: e.name, size: e.size, pruned: e.pruned })),
      });
    } else {
      console.log(`Dry run: would extract ${entries.length} files from ${archive} to ${exdir}`);
      for (const e of entries) console.log(`  ${e.name} (${formatBytes(e.size)})`);
    }
    return;
  }
  await reportRestore(await extractPrunedArchive(archive, exdir, filter), 'extract', archive, exdir);
}

async function cmdVerify(opts: PruneOptions): Promise<void> {
  const archive = requireArchive(opts, true);
  const res = await verifyPrunedArchive(archive, extractOpts(opts));
  const proofs = res.ok ? await verifyPrunedProofs(archive, { online: opts.online }) : undefined;
  await reportRestore(res, 'verify', archive, undefined, proofs);
}

function cmdInfo(opts: PruneOptions): void {
  const archive = requireArchive(opts, true);
  const info = archiveInfo(archive);
  if (isJsonOutput()) {
    emitResult({ command: 'prune', action: 'info', ...info, manifest: slimManifest(info.manifest) });
    return;
  }
  const m = info.manifest;
  console.log(
    `${archive}: ${formatBytes(info.archiveSize)} holding ${info.entries.length} files, ${formatBytes(info.totalSize)} (${pct(info.archiveSize, info.totalSize)})`
  );
  if (!m) {
    console.log('No META-INF/PRUNE.NZIP: not a pruned archive.');
    return;
  }
  console.log(
    `format ${m.format} v${m.version}, matchMode 0x${Number(m.matchMode).toString(16).padStart(2, '0')}` +
      (m.flatePack ? `, flatePack ${m.flatePack.storeName}` : '') +
      `, written by ${m.tool} at ${m.createdAt}`
  );
  console.log(`shared parts: ${info.prunedItems} stored once, ${formatBytes(info.prunedItemBytes)}`);
  const rows: (string | number)[][] = [['entry', 'size', 'stored', 'mode', 'restored parts']];
  for (const e of info.entries) {
    rows.push([
      e.name,
      formatBytes(e.size),
      formatBytes(e.storedSize),
      e.mode ?? (e.pruned ? '?' : 'plain'),
      e.pruned ? e.restoredParts : '-',
    ]);
  }
  console.log('\n' + table(rows));
}

/** Entry: argv after the `prune` token has been removed. */
export async function runNeozipPrune(argv: string[] = process.argv.slice(2)): Promise<void> {
  setOutputFormat(detectOutputFormat(argv));

  let opts: PruneOptions;
  try {
    opts = parsePruneArgs(argv);
  } catch (err) {
    await exitPrune(PRUNE_EXIT.PARAMETER, err instanceof Error ? err.message : String(err));
    throw err;
  }

  if (opts.help || !opts.verb) {
    showPruneHelp();
    if (!opts.help) await exitPrune(PRUNE_EXIT.PARAMETER, `prune requires a verb: ${VERBS.join(' | ')}`);
    await exitPrune(PRUNE_EXIT.SUCCESS);
  }

  try {
    switch (opts.verb) {
      case 'analyze':
        cmdAnalyze(opts);
        break;
      case 'create':
        await cmdCreate(opts);
        break;
      case 'extract':
        await cmdExtract(opts);
        break;
      case 'verify':
        await cmdVerify(opts);
        break;
      case 'info':
        cmdInfo(opts);
        break;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (err instanceof PruneCliError) await exitPrune(err.exitCode, message);
    if (err instanceof ValidationError) await exitPrune(PRUNE_EXIT.PARAMETER, message);
    if (err instanceof IntegrityError) await exitPrune(PRUNE_EXIT.INTEGRITY, message);
    await exitPrune(PRUNE_EXIT.GENERIC, message);
  }

  await exitPrune(PRUNE_EXIT.SUCCESS);
}
