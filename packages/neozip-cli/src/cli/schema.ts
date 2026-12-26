/**
 * Machine-readable schema introspection.
 *
 * Unlike a REST CLI with a Discovery document, NeoZip's commands are described
 * by a hand-authored registry. `neozip schema <command>` emits the accepted
 * `--params` fields, the `--json` payload shape, output shape, and exit codes so
 * an agent can construct calls without scraping `--help`.
 */

export interface SchemaField {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'string[]';
  description: string;
  default?: unknown;
  /** Allowed values, when constrained. */
  enum?: string[];
  /** True when the field is compatible with `--legacy` (InfoZip) output. */
  legacySafe?: boolean;
}

export interface CommandSchema {
  command: string;
  summary: string;
  /** How output is selected for this command. */
  output: string;
  /** `--params` control fields. */
  params: SchemaField[];
  /** `--json` payload fields (omitted for commands without a payload). */
  payload?: SchemaField[];
  /** Notable exit codes for this command. */
  exitCodes: Array<{ code: number; meaning: string }>;
  /** Free-form usage notes for agents. */
  notes?: string[];
}

const NEOZIP_SCHEMA: CommandSchema = {
  command: 'neozip',
  summary: 'Create or update an archive, optionally with blockchain tokenization (default command).',
  output:
    'Human text by default. Pass --format json for a structured result. --dry-run previews without writing.',
  params: [
    { name: 'level', type: 'number', description: 'Compression level 0-9 (0=store).', default: 6, legacySafe: true },
    { name: 'compression', type: 'string', enum: ['zstd', 'deflate'], description: 'Compression algorithm.', default: 'zstd', legacySafe: false },
    { name: 'legacy', type: 'boolean', description: 'Produce an InfoZip/PKZIP-compatible archive (forces deflate/store + PKZIP, disables NeoZip extensions).', default: false, legacySafe: true },
    { name: 'encrypt', type: 'boolean', description: 'Encrypt entries (prompts for password unless password is given).', default: false, legacySafe: true },
    { name: 'password', type: 'string', description: 'Encryption password. Use with care (visible in process list).', legacySafe: true },
    { name: 'encryptionMethod', type: 'string', enum: ['aes256', 'pkzip'], description: 'Encryption method: aes256 = NeoEncrypt (extra 0x024E, default); pkzip = ZipCrypto. --legacy forces pkzip. WinZip AES (method 99) is recognized on extract.', default: 'aes256', legacySafe: false },
    { name: 'blockchain', type: 'boolean', description: 'Enable blockchain tokenization. Incompatible with legacy.', default: false, legacySafe: false },
    { name: 'blockchainTokenService', type: 'boolean', description: 'Add a Token Service timestamp (requires neozip connect). Incompatible with legacy. OpenTimestamps (-ots) was removed in 1.95.', default: false, legacySafe: false },
    { name: 'network', type: 'string', description: 'Blockchain network name (e.g. base-sepolia).', default: 'base-sepolia', legacySafe: false },
    { name: 'recurse', type: 'boolean', description: 'Recurse into directories.', default: false, legacySafe: true },
    { name: 'junkPaths', type: 'boolean', description: 'Store only file names, not directory paths.', default: false, legacySafe: true },
    { name: 'include', type: 'string[]', description: 'Glob patterns to include.', legacySafe: true },
    { name: 'exclude', type: 'string[]', description: 'Glob patterns to exclude.', legacySafe: true },
    { name: 'inMemory', type: 'boolean', description: 'Deprecated no-op; always file/chunked streaming.', default: false, legacySafe: true },
    { name: 'testIntegrity', type: 'boolean', description: 'Test the archive after creation.', default: false, legacySafe: true },
    { name: 'verbose', type: 'boolean', description: 'Verbose output.', default: false, legacySafe: true },
    { name: 'quiet', type: 'boolean', description: 'Suppress output.', default: false, legacySafe: true },
  ],
  payload: [
    { name: 'archive', type: 'string', description: 'Output archive path (positional arg 1).' },
    { name: 'files', type: 'string[]', description: 'Files/directories to add (positional args 2+).' },
    { name: 'include', type: 'string[]', description: 'Glob patterns to include.' },
    { name: 'exclude', type: 'string[]', description: 'Glob patterns to exclude.' },
  ],
  exitCodes: [
    { code: 0, meaning: 'Success' },
    { code: 10, meaning: 'Parameter error' },
    { code: 15, meaning: "Can't write archive" },
    { code: 18, meaning: "Can't find archive" },
    { code: 26, meaning: 'Blockchain configuration error' },
  ],
  notes: [
    'Default command when argv has no extract/list/create verb. Aliases: create, zip.',
    'OpenTimestamps create (-ots) was removed in 1.95; use -ts (Token Service) instead.',
    'Output format is selected with --format json (not --json). --json supplies the payload.',
    'Example: neozip --format json --params \'{"level":9,"legacy":true}\' --json \'{"files":["a.txt","dir/"]}\' out.zip',
  ],
};

const EXTRACT_SCHEMA: CommandSchema = {
  command: 'extract',
  summary: 'Extract, test, or list an archive (Token Service verify only; no OpenTimestamps).',
  output:
    'Human text by default. Pass --format json for a structured result. --dry-run previews the extraction plan.',
  params: [
    { name: 'exdir', type: 'string', description: 'Extraction directory (zip-slip validated).' },
    { name: 'overwrite', type: 'boolean', description: 'Overwrite existing files.', default: false },
    { name: 'never', type: 'boolean', description: 'Never overwrite existing files.', default: false },
    { name: 'junkPaths', type: 'boolean', description: 'Strip directory paths on extraction.', default: false },
    { name: 'testOnly', type: 'boolean', description: 'Test archive integrity only.', default: false },
    { name: 'listOnly', type: 'boolean', description: 'List archive contents only.', default: false },
    { name: 'preVerify', type: 'boolean', description: 'Verify integrity/blockchain before extracting.', default: false },
    { name: 'password', type: 'string', description: 'Decryption password.' },
    { name: 'include', type: 'string[]', description: 'Glob patterns to include.' },
    { name: 'exclude', type: 'string[]', description: 'Glob patterns to exclude.' },
    { name: 'skipBlockchain', type: 'boolean', description: 'Skip blockchain verification.', default: false },
    { name: 'inMemory', type: 'boolean', description: 'Deprecated no-op; always file/chunked streaming.', default: false },
    { name: 'verbose', type: 'boolean', description: 'Verbose output.', default: false },
    { name: 'quiet', type: 'boolean', description: 'Suppress output.', default: false },
  ],
  payload: [
    { name: 'archive', type: 'string', description: 'Archive path (positional arg 1). With -t/-l/-z, additional positionals are more archives.' },
    { name: 'exdir', type: 'string', description: 'Extraction directory (positional arg 2 or exdir; extraction mode only).' },
    { name: 'filePatterns', type: 'string[]', description: 'Entry name patterns to extract (positional args 3+; extraction mode only).' },
  ],
  exitCodes: [
    { code: 0, meaning: 'Success' },
    { code: 1, meaning: 'Warning (completed with issues)' },
    { code: 9, meaning: 'Files not found' },
    { code: 10, meaning: 'Invalid options' },
    { code: 82, meaning: 'Bad password' },
  ],
  notes: [
    'Aliases: unzip. Preferred over deprecated `neounzip`.',
    'OpenTimestamps is not verified on extract; if META-INF/*.OTS is present, use deprecated `neounzip` or re-stamp with Token Service.',
    'Extraction refuses entries that escape the target directory (zip-slip protection).',
    'Example: neozip extract --format json --params \'{"exdir":"out","overwrite":true}\' archive.zip',
  ],
};

const NEOUNZIP_SCHEMA: CommandSchema = {
  ...EXTRACT_SCHEMA,
  command: 'neounzip',
  summary:
    'DEPRECATED wrapper for extract. Prefer `neozip extract`. Retains OpenTimestamps recognition messaging (verify/upgrade APIs unavailable with neozip-blockchain ≥1.6).',
  params: [
    ...EXTRACT_SCHEMA.params,
    { name: 'otsAutoUpgrade', type: 'boolean', description: 'Deprecated no-op (OTS upgrade APIs removed in neozip-blockchain ≥1.6).', default: false },
    { name: 'otsSkipUpgrade', type: 'boolean', description: 'Deprecated no-op (OTS upgrade APIs removed in neozip-blockchain ≥1.6).', default: false },
  ],
  notes: [
    'Deprecated: use `neozip extract` / `neozip unzip`.',
    'OTS sidecar recognition remains on this binary only; prefer Token Service (-ts) for new archives.',
    'Example: neounzip --format json --params \'{"exdir":"out","overwrite":true}\' archive.zip',
  ],
};

const LIST_SCHEMA: CommandSchema = {
  command: 'list',
  summary: 'List the contents of an archive.',
  output:
    'Human text by default. Pass --format json for agent envelope `{ ok: true, … }` via emitResult.',
  params: [
    { name: 'sortBy', type: 'string', enum: ['name', 'size', 'date'], description: 'Sort order.' },
    { name: 'include', type: 'string[]', description: 'Glob patterns to include.' },
    { name: 'exclude', type: 'string[]', description: 'Glob patterns to exclude.' },
    { name: 'noComments', type: 'boolean', description: 'Suppress comments.', default: false },
    { name: 'inMemory', type: 'boolean', description: 'Deprecated no-op; always file/chunked streaming.', default: false },
    { name: 'detectLegacyZstd', type: 'boolean', description: 'Scan for legacy NeoZipKit WASM zstd frames.', default: false },
    { name: 'showMetadata', type: 'boolean', description: 'Show META-INF/* NeoZip metadata entries and parsed JSON contents.', default: false },
    { name: 'verbose', type: 'boolean', description: 'Verbose output.', default: false },
  ],
  exitCodes: [
    { code: 0, meaning: 'Success' },
    { code: 9, meaning: 'Files not found' },
    { code: 10, meaning: 'Invalid options' },
    { code: 82, meaning: 'Password-protected (cannot list)' },
  ],
  notes: [
    'Aliases: ls. Preferred over deprecated `neolist`.',
    'JSON uses the agent envelope `{ ok: true, archive, files, … }`.',
    'OTS filenames may appear in listings; no OTS network verify.',
    'Example: neozip list --format json archive.zip',
  ],
};

const NEOLIST_SCHEMA: CommandSchema = {
  ...LIST_SCHEMA,
  command: 'neolist',
  summary: 'DEPRECATED wrapper for list. Prefer `neozip list`. Legacy `-j`/`--json` keeps the pre-1.95 listing shape (no `{ ok: true }` envelope).',
  output:
    'Human text by default. Pass --format json or legacy -j/--json for JSON (legacy listing shape, no ok envelope).',
  notes: [
    'Deprecated: use `neozip list` / `neozip ls`.',
    'Example: neolist --format json archive.zip',
    'Example: neolist --detect-legacy-zstd archive.zip',
    'Example: neolist -m archive.nzip  (show META-INF metadata)',
  ],
};

const PRUNE_SCHEMA: CommandSchema = {
  command: 'prune',
  summary:
    'Archives that store parts shared across Office documents, PDFs, and ZIP containers once and rebuild every original byte-for-byte (neozip-prune 1.0: zlib-exact / preflate solid pack). Verbs: analyze | create | extract | verify | info.',
  output:
    'Human text by default. Pass --format json for `{ ok: true, command: "prune", action, … }`. A failed extract/verify emits `{ ok: false, entries, error }` with exit code 2.',
  params: [
    {
      name: 'compression',
      type: 'string',
      enum: ['zstd', 'deflate'],
      description: 'Algorithm for plain leftovers, small skeletons, and the manifest. Shared parts stay stored as original bytes.',
      default: 'zstd',
    },
    {
      name: 'level',
      type: 'number',
      description: 'Plain-file level (zstd default 7 / 1-22; deflate default 6 / 0-9).',
      default: 7,
    },
    { name: 'pdf', type: 'boolean', description: 'create/analyze: part-prune PDF stream bodies (default true). Encrypted PDFs are stored whole.', default: true },
    { name: 'unpack', type: 'boolean', description: 'create: unpack Deflate/Flate into META-INF/PRUNE/FLATE.NZFP (matchMode 0x04 UNPACKED_SOLID). Default true. false = PART_CRC32 / manifest v1 only.', default: true },
    { name: 'threads', type: 'number', description: 'create: preflate worker threads (default min(8, cpus-1)).' },
    { name: 'maxMemberMb', type: 'number', description: 'create: max compressed member size for unpack, in MiB (default 64).' },
    { name: 'maxInflatedMb', type: 'number', description: 'create: max inflated size per member, in MiB (default 256).' },
    { name: 'verify', type: 'boolean', description: 'create: restore and check every file before the archive replaces the output path.', default: true },
    { name: 'exdir', type: 'string', description: 'extract: output directory (control chars rejected; writes outside it are refused).', default: '.' },
    { name: 'dryRun', type: 'boolean', description: 'create: report shared parts without writing. extract: list entries without writing.', default: false },
    { name: 'sha256', type: 'boolean', description: 'create: store each file SHA-256 in Extra Field 0x014E, the NZP1 header, and the manifest.', default: false },
    { name: 'merkle', type: 'boolean', description: 'create: store each file SHA-256 so an archive Merkle root can be calculated from it.', default: false },
    { name: 'quiet', type: 'boolean', description: 'create: only print the summary (text mode); suppress progress.', default: false },
    { name: 'blockchainTokenService', type: 'boolean', description: 'create: submit the archive Merkle root to the Token Service (META-INF/TS-SUBMIT.NZIP); same as `neozip -ts`. Needs `neozip connect`. Cannot be combined with blockchain. Alias: timestamp.', default: false },
    { name: 'blockchain', type: 'boolean', description: 'create: tokenize — mint an NFT for the archive Merkle root from your wallet (META-INF/TOKEN.NZIP); same as `neozip -b`. Offers an existing token for the same root first. Needs `neozip connect`. Cannot be combined with blockchainTokenService. Alias: tokenize.', default: false },
    { name: 'blockchainDefault', type: 'boolean', description: 'create: with blockchain, reuse a token you own for this root, else mint (same as `-bd`). Implies blockchain.', default: false },
    { name: 'blockchainMint', type: 'boolean', description: 'create: with blockchain, always mint a new token (same as `-bm`). Implies blockchain.', default: false },
    { name: 'nonInteractive', type: 'boolean', description: 'create: never prompt about existing tokens (reuse an owned token, else mint). Always on with --format json.', default: false },
    { name: 'network', type: 'string', description: 'create: network for blockchainTokenService or blockchain (default: your configured network).' },
    { name: 'walletKey', type: 'string', description: 'create: one-off wallet private key for blockchain (default: connection store).' },
    { name: 'online', type: 'boolean', description: 'verify: ask the Token Service / chain to confirm any proof the archive carries.', default: false },
  ],
  payload: [
    { name: 'archive', type: 'string', description: 'Pruned archive path (create: output; extract/verify/info: input). Positional after the verb.' },
    { name: 'files', type: 'string[]', description: 'analyze/create: files or directories to add (directories are recursive).' },
    { name: 'filePatterns', type: 'string[]', description: 'extract/verify: only these entry names (also trailing positionals after the archive).' },
  ],
  exitCodes: [
    { code: 0, meaning: 'Success' },
    { code: 1, meaning: 'Prune error (unreadable input, write failure)' },
    { code: 2, meaning: 'Integrity check failed (size or CRC-32 mismatch, or SHA-256 when it was stored)' },
    { code: 10, meaning: 'Parameter error' },
    { code: 18, meaning: "Can't find archive" },
  ],
  notes: [
    'Default create writes manifest v3 / matchMode 0x04 (UNPACKED_SOLID). Pass unpack:false / --no-unpack for PART_CRC32-only (manifest v1).',
    'Shared parts are matched by (partType, CRC-32) and confirmed in memory by SHA-256. That file digest is written only with sha256 or merkle. PDF streams are part-pruned when pdf is true (default); encrypted PDFs stay whole. ODF, EPUB, JAR/APK/XPI/CRX use the ZIP path.',
    'Stock unzip refuses method 0xD0/0xD1. `neozip extract` rebuilds prune archives automatically; `neozip prune extract` remains available.',
    'Pruned archives can be timestamped (blockchainTokenService, `-ts`) or tokenized (blockchain, `-b`, with `-bd` / `-bm`), using the same flags as `neozip`. The Merkle root is the standard v1 root over each file\'s rebuilt bytes; the proof sidecar is appended in place. `neozip upgrade`, `neozip mint` and `neounzip` work on pruned archives, and `prune verify` reports any proof (JSON `proof`, exit 2 on a mismatch).',
    'Run analyze (or create --dry-run) first to see how much would be saved.',
    'Example: neozip prune create --format json --params \'{"compression":"deflate","level":9}\' --json \'{"archive":"reports.nzip","files":["reports/"]}\'',
    'Example: neozip prune extract --format json --params \'{"exdir":"out"}\' reports.nzip',
  ],
};

const BENCHMARK_SCHEMA: CommandSchema = {
  command: 'benchmark',
  summary:
    'Compare archive size and speed. `run` (default) measures deflate, zstd, and prune. `prune` is the pruning benchmark: plain zstd against a pruned archive of the same files, plus shared part bytes pruning would store once (neozip-prune 1.0 defaults: PDF and unpack on).',
  output:
    'Human text by default. Pass --format json for `{ ok: true, command: "benchmark", action, methods, versusZstd }`.',
  params: [
    {
      name: 'level',
      type: 'number',
      description: 'zstd and prune level, 1-22. Deflate uses the same level capped at 9.',
      default: 9,
    },
    { name: 'out', type: 'string', description: 'Directory to keep the archives. Omitted: a temporary directory is removed after the run.' },
  ],
  payload: [
    { name: 'files', type: 'string[]', description: 'Files or directories to benchmark (directories are recursive).' },
    { name: 'action', type: 'string', enum: ['run', 'prune'], description: 'run measures deflate, zstd, and prune. prune is the pruning benchmark.', default: 'run' },
  ],
  exitCodes: [
    { code: 0, meaning: 'Success' },
    { code: 1, meaning: 'Benchmark error' },
    { code: 2, meaning: 'A created archive failed its test' },
    { code: 10, meaning: 'Parameter error' },
  ],
  notes: [
    'Create time does not include the test pass. Test time is a separate full read of every file.',
    'Prune uses neozip-prune with PDF pruning off. Shared parts are Office ZIP members only.',
    'Example: neozip benchmark prune --format json --json \'{"files":["reports/"]}\'',
    'Example: neozip benchmark --level 9 docs/',
  ],
};

const CONNECT_SCHEMA: CommandSchema = {
  command: 'connect',
  summary: 'Token Service account + wallet setup. Shares ~/.neozip/connection/ with NeoZip Desktop and MCP.',
  output: 'Pass --json on any subcommand for a structured ConnectCliResult.',
  params: [
    { name: 'email', type: 'string', description: 'Account email for register/verify.' },
    { name: 'code', type: 'string', description: 'Verification code.' },
    { name: 'phone', type: 'string', description: 'E.164 phone number for phone verification.' },
    { name: 'connectionId', type: 'string', description: 'Target a specific connection.' },
    { name: 'tokenServiceUrl', type: 'string', description: 'Override the Token Service URL.' },
    { name: 'label', type: 'string', description: 'Friendly label for the connection.' },
    { name: 'network', type: 'string', description: 'Network name for connect fund (e.g. base-sepolia).' },
    { name: 'chain', type: 'number', description: 'Chain id for connect fund (overrides --network).' },
  ],
  exitCodes: [
    { code: 0, meaning: 'Success' },
    { code: 12, meaning: 'Command failed' },
  ],
  notes: [
    'Subcommands: status, register, verify, refresh, fund, membership, phone, wallet, finish, select, rename, dump, settings, migrate, logout, delete, reset.',
    'connect refresh renews an expired access token (silent wallet-signature login, else email OTP).',
    'connect fund [request|status|policy] requests native gas for the Data Wallet from the Token Service funding API. Mainnet (8453) funding is refused.',
    'connect membership [status|checkout|portal] manages the $10/year Stripe membership for billed Token Services (production).',
    'Non-interactive subcommands accept --json for structured output. The bare wizard requires a TTY.',
  ],
};

const REGISTRY: Record<string, CommandSchema> = {
  neozip: NEOZIP_SCHEMA,
  zip: NEOZIP_SCHEMA,
  create: NEOZIP_SCHEMA,
  extract: EXTRACT_SCHEMA,
  unzip: EXTRACT_SCHEMA,
  neounzip: NEOUNZIP_SCHEMA,
  list: LIST_SCHEMA,
  ls: LIST_SCHEMA,
  neolist: NEOLIST_SCHEMA,
  connect: CONNECT_SCHEMA,
  prune: PRUNE_SCHEMA,
  benchmark: BENCHMARK_SCHEMA,
};

/** Look up a command schema by name (case-insensitive, with aliases). */
export function getCommandSchema(command: string): CommandSchema | undefined {
  return REGISTRY[command.toLowerCase()];
}

/** List the canonical introspectable command names. */
export function listSchemaCommands(): string[] {
  return ['neozip', 'extract', 'list', 'neounzip', 'neolist', 'connect', 'prune', 'benchmark'];
}

/**
 * Handle `neozip schema [command]`. Prints JSON to stdout. Returns the process
 * exit code (0 on success, 10 on a bad command name).
 */
export function handleSchemaCommand(args: string[]): number {
  const target = args[0];

  if (!target) {
    const index = {
      ok: true,
      commands: listSchemaCommands(),
      usage: 'neozip schema <neozip|extract|list|neounzip|neolist|connect|prune|benchmark>',
    };
    process.stdout.write(JSON.stringify(index, null, 2) + '\n');
    return 0;
  }

  const schema = getCommandSchema(target);
  if (!schema) {
    process.stdout.write(
      JSON.stringify(
        {
          ok: false,
          error: {
            code: 'UNKNOWN_COMMAND',
            message: `Unknown command "${target}"`,
            commands: listSchemaCommands(),
          },
        },
        null,
        2
      ) + '\n'
    );
    return 10;
  }

  process.stdout.write(JSON.stringify({ ok: true, schema }, null, 2) + '\n');
  return 0;
}
