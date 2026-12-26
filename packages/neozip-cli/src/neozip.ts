#!/usr/bin/env node

/**
 * NEOZIP - Standalone ZIP creation tool with blockchain tokenization
 * Usage: neozip [options] <archive> <files...>
 *
 * Configuration: neozip connect (alias: neozip init) — Token Service account + wallet
 */

// Load environment variables from .env.local (if it exists)
// This allows users to set NEOZIP_NETWORK and other config via .env.local
import * as dotenv from 'dotenv';
import * as path from 'path';
import * as fs from 'fs';

// Try to load .env.local first, then .env as fallback
const envLocalPath = path.join(process.cwd(), '.env.local');
const envPath = path.join(process.cwd(), '.env');

// quiet: true suppresses dotenv's startup banner so it never pollutes
// machine-readable JSON written to stdout.
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath, quiet: true });
} else if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath, quiet: true });
}

import { ZipOptions } from './neozip/types';
import { log, logError, logDebug } from './neozip/utils';
import { readFilenamesFromStdin } from './neozip/user-interaction';
import { createZip, testArchiveIntegrity, upgradeZipForTokenization } from './neozip/createZip';
import { moveFiles, deleteFromArchive } from './neozip/file-operations';
// ConfigSetup is lazy-loaded only when needed (init/config commands)
import { getChainIdByName, getSupportedNetworkNames } from 'neozip-blockchain';
import { bootstrapConnectionContext } from './connection/bootstrap';
import { resolveNetwork } from './connection/core';
import { ZIP_EXIT_CODES, exitZip } from './exit-codes';
import {
  detectOutputFormat,
  setOutputFormat,
  isJsonOutput,
  stripFormatFlag,
  emitResult,
} from './cli/output';
import { extractAgentInput } from './cli/params';
import { assertSafeArchiveName, ValidationError } from './cli/validate';
import { exitAfterFlush } from './cli/exit';
import { handleSchemaCommand } from './cli/schema';

import { APP_VERSION, APP_RELEASE_DATE } from './version';

/**
 * Resolve dynamic import path so ts-node loads .ts and compiled dist loads .js
 */
function resolveScriptPath(jsPath: string): string {
  if (typeof __filename !== 'undefined' && __filename.endsWith('.ts')) {
    return jsPath.replace(/\.js$/, '.ts');
  }
  return jsPath;
}

/**
 * Map an agent-supplied `--params` object onto ZipOptions (whitelisted keys).
 */
function zipParamsToOptions(params: Record<string, unknown>): Partial<ZipOptions> {
  const allowed: Array<keyof ZipOptions> = [
    'verbose', 'quiet', 'level', 'blockchain', 'blockchainTokenService',
    'blockchainDefault', 'blockchainMint', 'network', 'walletPasskey', 'walletKey',
    'compression', 'blockSize', 'encrypt', 'password', 'encryptionMethod', 'exclude',
    'include', 'inMemory', 'recurse', 'junkPaths', 'update', 'freshen', 'move',
    'archiveComment', 'commentFile', 'suffixes', 'debug', 'showFiles', 'toCrlf',
    'fromCrlf', 'preservePerms', 'symlinks', 'hardLinks', 'oldTimestamp', 'tempPath',
    'testIntegrity', 'nonInteractive', 'legacy', 'dryRun',
  ];
  const out: Partial<ZipOptions> = {};
  for (const key of allowed) {
    if (key in params) {
      (out as Record<string, unknown>)[key] = params[key];
    }
  }
  return out;
}

/**
 * Map an agent-supplied `--json` payload onto seed positional args.
 */
function zipPayloadToSeed(payload: Record<string, unknown>): {
  archive?: string;
  files?: string[];
  options?: Partial<ZipOptions>;
} {
  const seed: { archive?: string; files?: string[]; options?: Partial<ZipOptions> } = {};
  if (typeof payload.archive === 'string') seed.archive = payload.archive;
  if (Array.isArray(payload.files)) seed.files = payload.files.map(String);
  const options: Partial<ZipOptions> = {};
  if (Array.isArray(payload.include)) options.include = payload.include.map(String);
  if (Array.isArray(payload.exclude)) options.exclude = payload.exclude.map(String);
  if (Object.keys(options).length > 0) seed.options = options;
  return seed;
}

/**
 * Parse command line arguments
 */
function parseArgs(
  args: string[],
  seed?: { archive?: string; files?: string[]; options?: Partial<ZipOptions> }
): { archive: string; files: string[]; options: ZipOptions } {
  const options: ZipOptions = {
    verbose: false,
    quiet: false,
    level: 6,
    blockchain: false, // Blockchain disabled by default
    blockchainDefault: false, // Auto-select default option disabled by default
    blockchainMint: false, // Force mint new token disabled by default
    network: 'base-sepolia',
    walletPasskey: undefined,
    compression: 'zstd',
    blockSize: 128 * 1024, // 128KB default
    enableProgress: true,
    junkPaths: false,
    update: false,
    freshen: false,
    move: false,
    interactiveComments: false,
    walletKey: undefined,
    // Seed from agent --params/--json first; explicit CLI flags below override.
    ...(seed?.options ?? {}),
  };

  const files: string[] = seed?.files ? [...seed.files] : [];
  let archive = seed?.archive ?? '';

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    
    switch (arg) {
      case '-h':
        showHelp();
        process.exit(0);
        break;
      case '-h2':
      case '--help-extended':
        showExtendedHelp();
        process.exit(0);
        break;
      case '--help':
        showHelp();
        process.exit(0);
        break;
      case '-V':
      case '--version':
        console.log(`NeoZip Version: ${APP_VERSION} (${APP_RELEASE_DATE})`);
        process.exit(0);
        break;
      case '-v':
      case '--verbose':
        options.verbose = true;
        break;
      case '-q':
      case '--quiet':
        options.quiet = true;
        break;
      case '-0':
        options.level = 0; // Store only (no compression)
        break;
      case '-1':
        options.level = 1; // Fastest compression
        break;
      case '-2':
        options.level = 2;
        break;
      case '-3':
        options.level = 3;
        break;
      case '-4':
        options.level = 4;
        break;
      case '-5':
        options.level = 5;
        break;
      case '-6':
        options.level = 6; // Default compression
        break;
      case '-7':
        options.level = 7;
        break;
      case '-8':
        options.level = 8;
        break;
      case '-9':
        options.level = 9; // Best compression
        break;
      case '-l':
      case '--level':
        const level = parseInt(args[++i]);
        if (isNaN(level) || level < 0 || level > 9) {
          exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR, 'Error: Compression level must be between 0 and 9 (0=store, 1=fastest, 9=best)');
        }
        options.level = level;
        break;
      case '-ts':
      case '--timestamp':
        options.blockchainTokenService = true;
        break;
      case '-bt':
      case '--blockchain-token':
        options.blockchain = true;
        break;
      case '-bd':
      case '--blockchain-default':
        options.blockchain = true;
        options.blockchainDefault = true;
        break;
      case '-bm':
      case '--blockchain-mint':
        options.blockchain = true;
        options.blockchainMint = true;
        break;
      case '-n':
      case '--network':
        const network = args[++i];
        if (getChainIdByName(network) === null) {
          const supportedNetworks = getSupportedNetworkNames();
          console.error(`Error: Unsupported network: "${network}"`);
          console.error(`Supported networks: ${supportedNetworks.join(', ')}`);
          exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
        }
        options.network = network;
        break;
      case '--wallet-key':
        options.walletPasskey = args[++i];
        break;
      case '-b':
      case '--blockchain':
        options.blockchain = true;
        // Tokenization is automatically enabled when blockchain is enabled
        break;
      case '-w':
        options.walletKey = args[++i];
        break;
      case '--compression':
        const compression = args[++i];
        if (compression === 'zstd' || compression === 'deflate') {
          options.compression = compression;
        } else {
          console.error('Error: Compression must be "zstd" or "deflate"');
          exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
        }
        break;
      case '--deflate':
      case '--pkzip-compress':
        options.compression = 'deflate';
        break;
      case '-c':
        // Add one-line comments for files
        options.fileCommentsOnly = true;
        break;
      case '--block-size':
        const blockSize = parseInt(args[++i], 10);
        if (isNaN(blockSize) || blockSize < 1024) {
          console.error('Error: Block size must be at least 1024 bytes');
          exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
        }
        options.blockSize = blockSize;
        break;
      case '--no-progress':
        options.enableProgress = false;
        break;
      case '--progress':
        options.progress = true;
        options.enableProgress = true;
        break;
      case '-e':
      case '--encrypt':
        options.encrypt = true;
        if (!options.encryptionMethod) {
          options.encryptionMethod = 'aes256';
        }
        if (!options.password) {
          options.password = 'PROMPT';
        }
        break;
      case '-P':
      case '--password':
        options.encrypt = true;
        if (!options.encryptionMethod) {
          options.encryptionMethod = 'aes256';
        }
        if (i + 1 < args.length && !args[i + 1].startsWith('-')) {
          options.password = args[++i];
        } else {
          options.password = 'PROMPT';
        }
        break;
      case '-p':
      case '--show-progress':
        options.showFiles = true;
        break;
      case '--aes256':
      case '--aes-256':
        options.encrypt = true;
        options.encryptionMethod = 'aes256';
        if (!options.password) {
          options.password = 'PROMPT';
        }
        break;
      case '--pkzip':
      case '--pkzip-encrypt':
        options.encrypt = true;
        options.encryptionMethod = 'pkzip';
        if (!options.password) {
          options.password = 'PROMPT';
        }
        break;
      case '-x':
      case '--exclude':
        if (!options.exclude) options.exclude = [];
        options.exclude.push(args[++i]);
        break;
      case '-i':
      case '--include':
        if (!options.include) options.include = [];
        options.include.push(args[++i]);
        break;
      case '--in-memory':
        // Deprecated no-op: always file/chunked streaming (aligned with Rust NeoZip).
        console.warn('Warning: --in-memory is deprecated and ignored; NeoZip always uses file/chunked streaming.');
        break;
      case '-r':
      case '--recurse':
        options.recurse = true;
        break;
      case '-j':
      case '--junk-paths':
        options.junkPaths = true;
        break;
      case '-u':
      case '--update':
        options.update = true;
        break;
      case '-f':
      case '--freshen':
        options.freshen = true;
        break;
      case '-m':
      case '--move':
        options.move = true;
        break;
      case '-z':
      case '--archive-comment':
        options.archiveComment = args[++i];
        if (!options.archiveComment) {
          console.error('Error: --archive-comment requires a comment text');
          exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
        }
        break;
      case '--comment-file':
        options.commentFile = args[++i];
        if (!options.commentFile) {
          console.error('Error: --comment-file requires a file path');
          exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
        }
        break;
      case '--interactive-comments':
        options.interactiveComments = true;
        break;
      case '--suffixes':
        if (!options.suffixes) options.suffixes = [];
        options.suffixes.push(args[++i]);
        break;
      case '-d':
        options.delete = true;
        break;
      case '--debug':
        options.debug = true;
        break;
      case '-sf':
      case '--show-files':
        options.showFiles = true;
        break;
      case '-l':
      case '--to-crlf':
        options.toCrlf = true;
        break;
      case '-ll':
      case '--from-crlf':
        options.fromCrlf = true;
        break;
      case '-X':
      case '--preserve-perms':
        options.preservePerms = true;
        break;
      case '-y':
      case '--symlinks':
        options.symlinks = true;
        break;
      case '-H':
      case '--hard-links':
        options.hardLinks = true;
        break;
      case '-o':
      case '--old-timestamp':
        options.oldTimestamp = true;
        break;
      case '--temp-path':
        options.tempPath = args[++i];
        if (!options.tempPath) {
          console.error('Error: --temp-path requires a directory path');
          exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
        }
        break;
      case '-T':
      case '--test-integrity':
        options.testIntegrity = true;
        break;
      case '--non-interactive':
        options.nonInteractive = true;
        break;
      case '--upgrade':
        options.upgrade = true;
        options.blockchain = true; // Upgrade implies blockchain tokenization
        break;
      case '--overwrite':
        options.overwrite = true;
        break;
      case '--legacy':
        options.legacy = true;
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      case '-@':
        options.stdinFilenames = true;
        break;
      default:
        if (arg.startsWith('-')) {
          console.error(`Error: Unknown option ${arg}`);
          showHelp();
          exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
        } else if (!archive) {
          archive = arg;
        } else {
          files.push(arg);
        }
        break;
    }
  }

  // --legacy: produce an InfoZip/PKZIP-compatible archive.
  if (options.legacy) {
    if (
      options.blockchain ||
      options.blockchainTokenService ||
      options.blockchainMint ||
      options.blockchainDefault ||
      options.upgrade
    ) {
      exitZip(
        ZIP_EXIT_CODES.PARAMETER_ERROR,
        'Error: --legacy cannot be combined with blockchain features (-b, -bd, -bm, -ts, --upgrade)'
      );
    }
    // Force standard deflate (or store at level 0); zstd is not InfoZip-compatible.
    if (options.compression !== 'deflate') {
      options.compression = 'deflate';
    }
    // AES-256 is not readable by stock InfoZip unzip; fall back to PKZIP.
    if (options.encrypt && options.encryptionMethod !== 'pkzip') {
      if (!isJsonOutput()) {
        console.error('Warning: --legacy forces PKZIP encryption (AES-256 is not InfoZip-compatible)');
      }
      options.encryptionMethod = 'pkzip';
    }
  }

  if (!archive) {
    console.error('Error: Archive name is required');
    showHelp();
    exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
  }

  // Apply PKZIP-style extension behavior: default to .nzip if no extension
  // If archive name ends with a period, don't add extension (suppress default)
  if (archive.endsWith('.')) {
    // Remove trailing period to get the base name without extension
    archive = archive.slice(0, -1);
  } else {
    // Check if archive has an extension (has a dot followed by at least one character)
    const ext = path.extname(archive);
    if (!ext) {
      // No extension found, add .nzip
      archive = archive + '.nzip';
    }
  }

  // Input hardening: reject control characters / dangerous Unicode in the name.
  try {
    assertSafeArchiveName(archive);
  } catch (err) {
    if (err instanceof ValidationError) {
      exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR, `Error: ${err.message}`);
    }
    throw err;
  }

  // Skip file validation for upgrade mode (only needs archive path)
  if (files.length === 0 && !options.stdinFilenames && !options.upgrade) {
    console.error('Error: At least one file or directory must be specified');
    showHelp();
    exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
  }

  return { archive, files, options };
}

/**
 * Show help information
 */
function showHelp(): void {
  // In JSON mode, never print human help to stdout (keeps stdout pure JSON).
  if (isJsonOutput()) return;
  console.log(`
NeoZip Version: ${APP_VERSION} (${APP_RELEASE_DATE})

Usage: neozip [options] <archive> <files...>
       neozip extract|unzip [options] <archive>   Extract / test (prefer over neounzip)
       neozip list|ls [options] <archive>         List contents (prefer over neolist)
       neozip create|zip [options] <archive> …    Explicit create verb
       neozip prune <verb> …                      BETA: store parts shared across Office documents once
       neozip benchmark [prune] <files…>          Compare deflate, zstd, and prune; prune is the pruning benchmark

Configuration Commands:
  neozip connect [subcommand]  Token Service account setup (alias: neozip init)
  neozip config                Connection dashboard (status, prefs, migrate)
  neozip skills [subcommand]   Install bundled Agent Skills for Claude/Cursor
  neozip schema <command>      Machine-readable command introspection (agents)
  neozip upgrade <archive> [output] [--wait]  Upgrade pending Token Service timestamp to confirmed
  neozip mint <archive> [output]  Mint TimestampProofNFT from confirmed timestamped ZIP

Options:
  -h, --help              Show this help message
  -V, --version           Show version information
  -v, --verbose           Enable verbose output
  -q, --quiet             Suppress output
  -d                      Delete specified files from archive
      --debug             Enable debug output
  -sf, --show-files       Show files as they are processed
  -l, --to-crlf           Convert line endings to CRLF (Windows style)
  -ll, --from-crlf        Convert line endings from CRLF to LF (Unix style)
  -X, --preserve-perms    Preserve file permissions and ownership (UID/GID)
  -y, --symlinks          Store symbolic links as links (don't follow them)
  -H, --hard-links        Handle hard links efficiently (detect and deduplicate)
  -o, --old-timestamp     Make zipfile as old as latest entry
      --temp-path <dir>   Specify temporary file directory
  -T, --test-integrity    Test archive integrity after creation
      --non-interactive   Skip interactive prompts (exit on minting errors)
      --upgrade           Upgrade existing ZIP file for tokenization (add SHA-256 hashes)
      --overwrite         Overwrite input file when upgrading (default: create new file)
      --legacy            Create an InfoZip/PKZIP-compatible archive (deflate/store + PKZIP,
                          no blockchain/zstd; readable by stock unzip)
      --dry-run           Show what would be created without writing the archive
      --format <fmt>      Output format: text (default) or json (machine-readable)
      --params <json>     Provide options as a JSON object (agent input; '-' = stdin)
      --json <json>       Provide payload {archive, files, include, exclude} as JSON ('-' = stdin)
  -@                      Read file names from stdin (one per line)
  -0                      Store only (no compression)
  -1 to -9                Compression level (1=fastest, 9=best, default: 6)
  --level <level>         Compression level (0-9, 0=store, default: 6)
  -b, --blockchain        Enable blockchain operations with tokenization
  -bd, --blockchain-default Auto-select default token option (use existing or mint new)
  -bm, --blockchain-mint  Force mint new token (skip existing token selection)
  -ts, --timestamp        Enable Token Service timestamp (requires neozip connect; -ots removed in 1.95)
  -n, --network <network> Blockchain network (base-sepolia, base-mainnet, default: base-sepolia)
  -w, --wallet-key <key>  Wallet private key (one-off override; default: connection store)
  -c                      Add one-line comments for files
      --compression <alg> Compression algorithm (zstd, deflate, default: zstd)
                          zstd requires Node.js >= 22.15 (native zlib streaming)
      --deflate           Use deflate compression (same as --compression deflate)
      --pkzip-compress    Use deflate compression (same as --compression deflate)
      --block-size <bytes> Block size for streaming (default: 131072)
      --no-progress       Disable progress reporting
      --progress          Enable enhanced progress reporting
  -e, --encrypt           Encrypt files with AES-256 (default). Will prompt for password
  -P, --password [pwd]    Encrypt files with password. Provide password or will prompt
      --aes256            Use AES-256 encryption (default, recommended)
      --pkzip, --pkzip-encrypt  Use legacy PKZIP encryption (weak, for compatibility only)
  -p, --show-progress     Show progress during compression (InfoZip-compatible)
  -x, --exclude <pattern> Exclude files matching pattern (can be used multiple times)
  -i, --include <pattern> Include only files matching pattern (can be used multiple times)
      --suffixes <list>   Don't compress files with these suffixes (can be used multiple times)
  -r, --recurse           Include subdirectories recursively
  -j, --junk-paths        Store only filenames, not directory paths
  -u, --update            Update existing archive (only newer files)
  -f, --freshen           Freshen existing archive (only existing files, no new files)
  -m, --move              Move files into archive (delete originals after compression)
  -z, --archive-comment <text> Set archive comment
      --comment-file <file>     Read comments from file (archive and file comments)
      --interactive-comments    Prompt for comments interactively
      --in-memory               Deprecated no-op (always file/chunked streaming; kept for CLI compatibility)

Arguments:
  <archive>               Output ZIP file name
  <files...>              Files and directories to compress

Examples:
  neozip tests/output/test.nzip file1.txt file2.txt
  neozip tests/output/simple.nzip ./data/
  neozip -r tests/output/recursive.nzip ./project/
`);
}

/**
 * Show extended help information (equivalent to InfoZip's -h2)
 */
function showExtendedHelp(): void {
  if (isJsonOutput()) return;
  console.log('Extended Help for NeoZip');
  console.log('');
  console.log('NeoZip is a next-generation ZIP utility that builds upon the strengths of the ZIP format');
  console.log('while incorporating blockchain technology, advanced compression, and modern features.');
  console.log('');
  console.log('Basic command line:');
  console.log('  neozip [options] archive_name file file ...');
  console.log('');
  console.log('Some examples:');
  console.log('  Add file.txt to z.nzip (create z if needed):      neozip z file.txt');
  console.log('  Zip all files in current dir:                     neozip z *');
  console.log('  Zip files in current dir and subdirs also:        neozip -r z .');
  console.log('');
  console.log('Basic modes:');
  console.log(' External modes (selects files from file system):');
  console.log('        add      - add new files/update existing files in archive (default)');
  console.log('  -u    update   - add new files/update existing files only if later date');
  console.log('  -f    freshen  - update existing files only (no files added)');
  console.log(' Internal modes (selects entries in archive):');
  console.log('  -d    delete   - delete files from archive');
  console.log('');
  console.log('Basic options:');
  console.log('  -r        recurse into directories');
  console.log('  -m        after archive created, delete original files (move into archive)');
  console.log('  -j        junk directory names (store just file names)');
  console.log('  -q        quiet operation');
  console.log('  -v        verbose operation');
  console.log('  -c        prompt for one-line comment for each entry');
  console.log('  -z        prompt for comment for archive');
  console.log('  -@        read names to zip from stdin (one path per line)');
  console.log('  -o        make zipfile as old as latest entry');
  console.log('');
  console.log('Syntax:');
  console.log('  The full command line syntax is:');
  console.log('');
  console.log('    neozip [-shortopts ...] [--longopt ...] [zipfile [path path ...]] [-xi list]');
  console.log('');
  console.log('  Any number of short option and long option arguments are allowed');
  console.log('  as well as any number of path arguments for files to zip up.');
  console.log('');
  console.log('Options and Values:');
  console.log('  For short options that take values, use -ovalue or -o value or -o=value');
  console.log('  For long option values, use either --longoption=value or --longoption value');
  console.log('  For example:');
  console.log('    neozip --temp-path=/tmp --exclude pattern pattern zipfile path1 path2');
  console.log('');
  console.log('Wildcards:');
  console.log('  NeoZip supports the following wildcards:');
  console.log('    ?       matches any single character');
  console.log('    *       matches any number of characters, including zero');
  console.log('    [list]  matches char in list (regex), can do range [a-f], all but [!bf]');
  console.log('');
  console.log('Include and Exclude:');
  console.log('  -i pattern pattern ...   include files that match a pattern');
  console.log('  -x pattern pattern ...   exclude files that match a pattern');
  console.log('  Patterns are paths with optional wildcards and match paths as stored in');
  console.log('  archive. Exclude and include lists end at next option, @, or end of line.');
  console.log('');
  console.log('End Of Line Translation (text files only):');
  console.log('  -l        change LF to CR LF (Unix->Windows)');
  console.log('  -ll       change CR LF to LF (Windows->Unix)');
  console.log('  If first buffer read from file contains binary the translation is skipped');
  console.log('');
  console.log('Recursion:');
  console.log('  -r        recurse paths, include files in subdirs:  neozip -r a path path ...');
  console.log('  Use -i and -x with either to include or exclude paths');
  console.log('');
  console.log('Date filtering:');
  console.log('  -t date   exclude before (include files modified on this date and later)');
  console.log('  -tt date  include before (include files modified before date)');
  console.log('  Can use both at same time to set a date range');
  console.log('  Dates are mmddyyyy or yyyy-mm-dd');
  console.log('');
  console.log('Deletion:');
  console.log('  -d        delete files');
  console.log('  Delete archive entries matching internal archive paths in list');
  console.log('    neozip archive -d pattern pattern ...');
  console.log('');
  console.log('Compression:');
  console.log('  -0        store files (no compression)');
  console.log('  -1 to -9  compress fastest to compress best (default is 6)');
  console.log('  --compression <method>  set compression method:');
  console.log('              store   - store without compression, same as option -0');
  console.log('              deflate - original zip deflate, same as -1 to -9');
  console.log('              zstd    - Zstandard compression (default)');
  console.log('              lz4     - LZ4 compression');
  console.log('  --deflate              use deflate compression (same as --compression deflate)');
  console.log('  --pkzip-compress       use deflate compression (same as --compression deflate)');
  console.log('              brotli  - Brotli compression');
  console.log('');
  console.log('Encryption:');
  console.log('  -e, --encrypt        encrypt files (InfoZip-compatible), prompt for password');
  console.log('  -P, --password pswd  encrypt files with password (InfoZip-compatible)');
  console.log('  --pkzip-encrypt      use legacy PKZip 2.0 encryption (same as -e)');
  console.log('');
  console.log('Progress:');
  console.log('  -p, --show-progress  show progress during compression (InfoZip-compatible)');
  console.log('');
  console.log('Blockchain Features:');
  console.log('  -b, --blockchain        enable blockchain tokenization');
  console.log('  -bd, --blockchain-default  auto-select default token option');
  console.log('  -bm, --blockchain-mint  force mint a new token');
  console.log('  -ts, --timestamp        add a Token Service timestamp (requires neozip connect)');
  console.log('  -n, --network <network> specify blockchain network (base-sepolia, base-mainnet, etc.)');
  console.log('  -w, --wallet-key <key>  one-off wallet private key (default: connection store)');
  console.log('');
  console.log('Legacy / InfoZip compatibility:');
  console.log('  --legacy   create a standard ZIP readable by stock InfoZip unzip');
  console.log('             (forces deflate/store + PKZIP, disables zstd and blockchain extensions)');
  console.log('');
  console.log('Agent / automation:');
  console.log('  --format json   emit a machine-readable JSON result on stdout');
  console.log('  --params <json> supply options as a JSON object ("-" reads stdin)');
  console.log('  --json <json>   supply payload {archive, files, include, exclude} ("-" reads stdin)');
  console.log('  --dry-run       resolve and print the plan without writing');
  console.log('  neozip schema neozip   print the machine-readable command schema');
  console.log('');
  console.log('Testing archives:');
  console.log('  -T        test completed archive with neounzip before finalizing');
  console.log('  --test-integrity  same as -T');
  console.log('');
  console.log('Archive Management:');
  console.log('  -o        make zipfile as old as latest entry');
  console.log('  --temp-path <dir>  specify temporary file directory');
  console.log('  --comment-file <file>  add comments from file');
  console.log('');
  console.log('Symbolic Links and Hard Links:');
  console.log('  -y        store symbolic links as links (don\'t follow them)');
  console.log('  -H        handle hard links efficiently (detect and deduplicate)');
  console.log('');
  console.log('File Permissions:');
  console.log('  -X        preserve file permissions and ownership (UID/GID)');
  console.log('');
  console.log('Progress and Verbosity:');
  console.log('  -v        verbose operation');
  console.log('  -q        quiet operation');
  console.log('  --progress show progress bar');
  console.log('  --debug   show debug information');
  console.log('');
  console.log('More option highlights:');
  console.log('  --temp-path <dir>  when creating or updating archive, create the temp archive in');
  console.log('                     dir, which allows using seekable temp file when writing to a');
  console.log('                     write once CD, such archives compatible with more unzips');
  console.log('  --show-files       show files to operate on and exit');
  console.log('  --suffixes <list>  specify file suffixes to compress');
  console.log('  --block-size <size>  set compression block size');
  console.log('');
  console.log('For more information, visit: https://github.com/NeoWareInc/neozip');
  console.log('For detailed API documentation, see: https://docs.neoware.io/neozip');
}

/**
 * Main function
 */
async function main(): Promise<void> {
  try {
    bootstrapConnectionContext();

    // Parse command line arguments
    const args = process.argv.slice(2);

    // Resolve machine-readable output mode early so error exits are structured.
    setOutputFormat(detectOutputFormat(args));

    // Handle configuration commands first
    if (args.length > 0) {
      const command = args[0];

      // `neozip schema <command>` — machine-readable command introspection
      if (command === 'schema') {
        const code = handleSchemaCommand(args.slice(1));
        process.exit(code);
      }

      // `neozip init` is an alias for `neozip connect`
      if (command === 'init') {
        console.error('Note: neozip init is an alias for neozip connect.\n');
        const { runConnectCommand } = await import(resolveScriptPath('./connect/command.js'));
        const code = await runConnectCommand([]);
        process.exit(code === 0 ? ZIP_EXIT_CODES.SUCCESS : ZIP_EXIT_CODES.BAD_ARCHIVE_FORMAT);
      }

      // Handle `neozip config` — connection dashboard
      if (command === 'config') {
        const { ConfigSetup } = await import(resolveScriptPath('./config/ConfigSetup.js'));
        await ConfigSetup.showAndManage();
      }

      // Handle `neozip connect` — Token Service account setup
      if (command === 'connect') {
        const { runConnectCommand, connectUsage } = await import(resolveScriptPath('./connect/command.js'));
        const connectArgv = args.slice(1);
        if (connectArgv.length === 1 && (connectArgv[0] === '--help' || connectArgv[0] === '-h')) {
          connectUsage();
          process.exit(ZIP_EXIT_CODES.SUCCESS);
        }
        const code = await runConnectCommand(connectArgv);
        process.exit(code === 0 ? ZIP_EXIT_CODES.SUCCESS : ZIP_EXIT_CODES.BAD_ARCHIVE_FORMAT);
      }

      // Handle `neozip skills` — install bundled Agent Skills
      if (command === 'skills') {
        const { runSkillsCommand, skillsUsage } = await import(resolveScriptPath('./skills/command.js'));
        const skillsArgv = args.slice(1);
        if (
          skillsArgv.length === 0 ||
          skillsArgv.includes('--help') ||
          skillsArgv.includes('-h')
        ) {
          skillsUsage();
          process.exit(ZIP_EXIT_CODES.SUCCESS);
        }
        const code = runSkillsCommand(skillsArgv);
        process.exit(code === 0 ? ZIP_EXIT_CODES.SUCCESS : ZIP_EXIT_CODES.PARAMETER_ERROR);
      }

      // Handle `neozip upgrade` - upgrade pending Token Service timestamp to confirmed
      if (command === 'upgrade') {
        const upgradeArgs = args.slice(1);
        let inputPath = '';
        let outputPath: string | undefined;
        let wait = false;
        let verbose = false;
        let debug = false;

        for (let i = 0; i < upgradeArgs.length; i++) {
          const arg = upgradeArgs[i];
          if (arg === '--wait') {
            wait = true;
          } else if (arg === '-v' || arg === '--verbose') {
            verbose = true;
          } else if (arg === '--debug') {
            debug = true;
          } else if (!arg.startsWith('-')) {
            if (!inputPath) {
              inputPath = arg;
            } else if (!outputPath) {
              outputPath = arg;
            }
          }
        }

        if (!inputPath) {
          console.error('Error: neozip upgrade requires an input archive path');
          console.error('   Usage: neozip upgrade <archive> [output] [--wait]');
          exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
        }

        const { upgradeZipForTimestamp } = await import(resolveScriptPath('./neozip/upgradeZip.js'));
        await upgradeZipForTimestamp(inputPath, outputPath, { wait, verbose, debug });
        log('✓ Upgrade completed successfully', { verbose, quiet: false });
        process.exit(ZIP_EXIT_CODES.SUCCESS);
      }

      // Handle `neozip mint` - mint TimestampProofNFT from confirmed timestamped ZIP
      if (command === 'mint') {
        const mintArgs = args.slice(1);
        let inputPath = '';
        let outputPath: string | undefined;
        let walletKey: string | undefined;
        let network: string | undefined;
        let debug = false;

        for (let i = 0; i < mintArgs.length; i++) {
          const arg = mintArgs[i];
          if (arg === '-w' || arg === '--wallet-key') {
            walletKey = mintArgs[++i];
          } else if (arg === '-n' || arg === '--network') {
            network = mintArgs[++i];
          } else if (arg === '--debug') {
            debug = true;
          } else if (!arg.startsWith('-')) {
            if (!inputPath) {
              inputPath = arg;
            } else if (outputPath === undefined) {
              outputPath = arg;
            }
          }
        }

        if (!inputPath) {
          console.error('Error: neozip mint requires an input archive path');
          console.error('   Usage: neozip mint <archive> [output] [-w <wallet-key>] [-n <network>]');
          exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
        }

        const { runMintTimestampProof } = await import(resolveScriptPath('./commands/mintTimestampProof.js'));
        const success = await runMintTimestampProof({
          inputPath,
          outputPath,
          walletKey,
          network,
          debug
        });
        process.exit(success ? ZIP_EXIT_CODES.SUCCESS : ZIP_EXIT_CODES.BAD_ARCHIVE_FORMAT);
      }
    }
    
    // Extract agent input (--params/--json) and strip the --format flag, then
    // parse the remaining argv. Seed values are overridden by explicit flags.
    const agent = extractAgentInput(stripFormatFlag(args));
    const seed: { archive?: string; files?: string[]; options?: Partial<ZipOptions> } = {};
    if (agent.params) seed.options = zipParamsToOptions(agent.params);
    if (agent.payload) {
      const payloadSeed = zipPayloadToSeed(agent.payload);
      if (payloadSeed.archive) seed.archive = payloadSeed.archive;
      if (payloadSeed.files) seed.files = payloadSeed.files;
      if (payloadSeed.options) {
        seed.options = { ...(seed.options ?? {}), ...payloadSeed.options };
      }
    }

    let { archive, files, options } = parseArgs(agent.argv, seed);

    // In JSON mode, suppress decorative human logs so stdout stays pure JSON.
    if (isJsonOutput()) {
      options.quiet = true;
    }

    const networkProvidedViaCLI = args.includes('--network') || args.includes('-n');
    if (!networkProvidedViaCLI) {
      options.network = resolveNetwork(options.network);
    }

    // Handle stdin filenames
    if (options.stdinFilenames) {
      if (files.length > 0) {
        console.error('Error: Cannot specify both files and -@ (stdin filenames)');
        exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
      }
      
      if (options.debug) {
        logDebug('Reading filenames from stdin...', options);
      }
      
      try {
        files = await readFilenamesFromStdin();
        
        if (options.debug) {
          logDebug(`Read ${files.length} filenames from stdin: ${files.join(', ')}`, options);
        }
        
        if (files.length === 0) {
          console.error('Error: No filenames provided via stdin');
          exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
        }
      } catch (error) {
        console.error(`Error reading from stdin: ${error instanceof Error ? error.message : String(error)}`);
        exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
      }
    }

    // Dry-run: resolve and report the plan without writing anything.
    if (options.dryRun) {
      const action = options.delete ? 'delete' : options.upgrade ? 'upgrade' : 'create';
      const plan = {
        command: 'neozip',
        action,
        dryRun: true,
        archive,
        files: options.delete ? undefined : files,
        deleteFiles: options.delete ? files : undefined,
        legacy: !!options.legacy,
        resolvedOptions: {
          level: options.level,
          compression: options.level === 0 ? 'store' : options.compression,
          encrypt: !!options.encrypt,
          encryptionMethod: options.encrypt ? options.encryptionMethod : undefined,
          blockchain: !!options.blockchain,
          blockchainTokenService: !!options.blockchainTokenService,
          network: options.network,
          recurse: !!options.recurse,
          junkPaths: !!options.junkPaths,
          include: options.include,
          exclude: options.exclude,
        },
      };
      if (isJsonOutput()) {
        emitResult(plan);
      } else {
        console.log('Dry run — no archive will be written.');
        console.log(JSON.stringify(plan, null, 2));
      }
      await exitAfterFlush(ZIP_EXIT_CODES.SUCCESS);
    }

    // Handle upgrade operation
    if (options.upgrade) {
      // Validate: upgrade requires exactly one argument (the ZIP file path)
      if (files.length > 0) {
        console.error('Error: --upgrade requires exactly one argument (the ZIP file path)');
        console.error('   Usage: neozip --upgrade <existing-zip-file>');
        exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
      }
      
      if (!archive) {
        console.error('Error: --upgrade requires a ZIP file path');
        console.error('   Usage: neozip --upgrade <existing-zip-file>');
        exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
      }
      
      // Validate input file exists
      if (!fs.existsSync(archive)) {
        exitZip(ZIP_EXIT_CODES.CANT_FIND_ARCHIVE, `Error: ZIP file not found: ${archive}`);
      }
      
      // Call upgrade function
      await upgradeZipForTokenization(archive, options);
      log('✓ Upgrade operation completed successfully', options);
      process.exit(ZIP_EXIT_CODES.SUCCESS);
    }

    // Handle delete operation
    if (options.delete) {
      await deleteFromArchive(archive, files, options);
      log('✓ Delete operation completed successfully', options);
      if (isJsonOutput()) {
        emitResult({ command: 'neozip', action: 'delete', archive, deleteFiles: files });
      }
      return;
    }

    // Create ZIP archive
    const archivedFiles = await createZip(archive, files, options);

    // Move files if requested (delete originals after successful compression)
    if (options.move) {
      await moveFiles(archivedFiles, files, options);
    }

    log('✓ NeoZip completed successfully', options);

    if (isJsonOutput()) {
      let size: number | undefined;
      try {
        size = fs.existsSync(archive) ? fs.statSync(archive).size : undefined;
      } catch {
        size = undefined;
      }
      emitResult({
        command: 'neozip',
        action: 'create',
        archive,
        size,
        fileCount: files.length,
        legacy: !!options.legacy,
        compression: options.level === 0 ? 'store' : options.compression,
        encrypted: !!options.encrypt,
        encryptionMethod: options.encrypt ? options.encryptionMethod : undefined,
        blockchain: !!options.blockchain,
      });
    }

    // Explicitly exit to ensure process terminates (provider cleanup should allow this)
    await exitAfterFlush(ZIP_EXIT_CODES.SUCCESS);

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logError(`Error: ${errorMessage}`);
    
    // Determine appropriate exit code based on error type
    if (errorMessage.includes('ENOENT') || errorMessage.includes('not found')) {
      exitZip(ZIP_EXIT_CODES.CANT_FIND_ARCHIVE, `Error: ${errorMessage}`);
    } else if (errorMessage.includes('EACCES') || errorMessage.includes('permission')) {
      exitZip(ZIP_EXIT_CODES.CANT_WRITE_ARCHIVE, `Error: ${errorMessage}`);
    } else if (errorMessage.includes('ENOSPC') || errorMessage.includes('disk full')) {
      exitZip(ZIP_EXIT_CODES.WRITE_ERROR, `Error: ${errorMessage}`);
    } else if (errorMessage.includes('memory') || errorMessage.includes('allocation')) {
      exitZip(ZIP_EXIT_CODES.MEMORY_ERROR, `Error: ${errorMessage}`);
    } else {
      exitZip(ZIP_EXIT_CODES.CANT_WRITE_ARCHIVE, `Error: ${errorMessage}`);
    }
  }
}

export async function runNeozipCreate(_argv?: string[]): Promise<void> {
  await main();
}

const isDirectRun =
  typeof require !== 'undefined' &&
  typeof module !== 'undefined' &&
  require.main === module;

if (isDirectRun) {
  main().catch(err => {
    console.error('Fatal error:', err);
    exitZip(ZIP_EXIT_CODES.CANT_WRITE_ARCHIVE);
  });
}

export { main, parseArgs, showHelp, showExtendedHelp };