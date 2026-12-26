#!/usr/bin/env node

/**
 * NEOUNZIP - Standalone ZIP extraction tool with blockchain tokenization verification
 */

// No environment variables needed for neounzip

import * as fs from 'fs';
import * as path from 'path';
import { Logger } from 'neozipkit';
import ZipkitNode, { ZipDecompressNode } from 'neozipkit/node';
import { ZipkitVerifier, VerificationResult, TOKENIZED_METADATA, getContractConfig } from 'neozip-blockchain';
import { verifyDigest, SUBMIT_METADATA, TIMESTAMP_METADATA } from 'neozip-blockchain/token-service';
import * as readline from 'readline';

import { APP_VERSION, APP_RELEASE_DATE } from './version';
import { UNZIP_EXIT_CODES, exitUnzip } from './exit-codes';
import {
  entryFilenameEquals,
  findEntryByMetaPaths,
  isMetaInfPath,
  TOKEN_NZIP,
  TOKEN_NZIP_LEGACY,
  TS_SUBMIT_NZIP,
  TIMESTAMP_NZIP,
  TS_SUBMIT_OTS,
  TIMESTAMP_OTS,
} from './archive/meta-paths';
import {
  computeContentMerkleRootV1,
  matchDeclaredMerkleRoot,
  warnLegacyMerkleAlgorithm,
} from './archive/merkle';
import { bootstrapConnectionContext, resolveVerifyServerUrl, isDeprecatedZipstampServerUrl, formatDeprecatedZipstampMessage } from './connection/bootstrap';
import { getActiveConnection, readActiveConnectionSecrets } from './connection/core';
import {
  formatTokenReauthGuidance,
  isAccessTokenExpired,
} from './connection/core';
import { ensureFreshTokenServiceToken } from './connection/core';
import {
  detectOutputFormat,
  setOutputFormat,
  isJsonOutput,
  stripFormatFlag,
  emitResult,
} from './cli/output';
import { exitAfterFlush, flushStdio } from './cli/exit';
import { extractAgentInput } from './cli/params';
import { validateSafeOutputDir, ValidationError } from './cli/validate';
import { assertNativeZstdForCompression } from './neozip/native-zstd';
import {
  extractPrunedArchive,
  verifyPrunedArchive,
  PRUNE_METHOD,
} from 'neozip-prune';

interface UnzipOptions {
  dest: string;
  test: boolean;
  skipBlockchain: boolean;
  verbose: boolean;
  quiet: boolean;
  overwrite?: boolean;
  testOnly?: boolean;
  bufferSize?: number;
  enableProgress?: boolean;
  progress?: boolean;
  password?: string;
  askPassword?: boolean;
  debug?: boolean;
  showFiles?: boolean;
  encryptionMethod?: 'pkzip' | 'aes256';
  exclude?: string[];
  include?: string[];
  junkPaths?: boolean;
  never?: boolean;
  exdir?: string;
  preservePerms?: boolean;
  symlinks?: boolean;
  hardLinks?: boolean;
  listOnly?: boolean;
  pipeToStdout?: boolean;
  freshenOnly?: boolean;
  updateOnly?: boolean;
  commentOnly?: boolean;
  // OTS automation options
  otsAutoUpgrade?: boolean;
  otsSkipUpgrade?: boolean;
  // Token Service automation options
  tokenServiceAutoUpgrade?: boolean;
  tokenServiceSkipUpgrade?: boolean;
  inMemory?: boolean;
  // Interactive options
  nonInteractive?: boolean;
  // Pre-verify option
  preVerify?: boolean;
  // Preview the operation without writing anything
  dryRun?: boolean;
}

/**
 * Format bytes for display
 */
function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

/**
 * Pad string to the right
 */
function padRight(s: string, n: number): string {
  return (s + ' '.repeat(n)).slice(0, n);
}

/**
 * Pad string to the left
 */
function padLeft(s: string, n: number): string {
  return ((' '.repeat(n)) + s).slice(-n);
}

/**
 * Convert date to DOS date parts
 */
function toDateParts(date: Date): { date: string; time: string } {
  const year = date.getFullYear();
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const day = date.getDate().toString().padStart(2, '0');
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  
  return {
    date: `${month}-${day}-${year}`,
    time: `${hours}:${minutes}`
  };
}

/**
 * Get method label
 */
function methodLabel(method: string): string {
  switch (method.toLowerCase()) {
    case 'stored': return 'Stored';
    case 'deflate': return 'Deflate';
    case 'deflate64': return 'Deflate64';
    case 'bzip2': return 'BZip2';
    case 'lzma': return 'LZMA';
    case 'ppmd': return 'PPMd';
    case 'zstd': return 'Zstd';
    case 'prune': return 'Prune';
    case 'prune-item': return 'PruneItem';
    default: return method;
  }
}

/**
 * Get method name from method code
 */
function getMethodName(method: number): string {
  switch (method) {
    case 0: return 'stored';
    case 8: return 'deflate';
    case 9: return 'deflate64';
    case 12: return 'bzip2';
    case 14: return 'lzma';
    case 95: return 'ppmd';
    case 93: return 'zstd';  // Z Standard compression
    case 0xd0: return 'prune';  // NZP1 pruned document (NeoZip)
    case 0xd1: return 'prune-item';  // Shared prune part under META-INF/PRUNE/ITEMS/
    default: return `unknown (${method})`;
  }
}

function readPruneRealMethod(extraField?: Buffer | null): number | null {
  if (!extraField || extraField.length < 4) return null;
  for (let i = 0; i + 4 <= extraField.length;) {
    const id = extraField.readUInt16LE(i);
    const len = extraField.readUInt16LE(i + 2);
    if (id === 0x034e && len >= 4 && i + 4 + len <= extraField.length) {
      if (extraField.readUInt8(i + 4) === 1) return extraField.readUInt16LE(i + 6);
    }
    i += 4 + len;
  }
  return null;
}

function formatEntryMethod(entry: {
  cmpMethod: number;
  extraField?: Buffer | null;
  centralExtra?: Buffer | null;
}): string {
  const base = getMethodName(entry.cmpMethod);
  const pretty = (m: string) => {
    switch (m.toLowerCase()) {
      case 'stored': return 'Stored';
      case 'deflate': return 'Deflate';
      case 'zstd': return 'Zstd';
      case 'prune': return 'Prune';
      case 'prune-item': return 'PruneItem';
      default: return methodLabel(m);
    }
  };
  if (entry.cmpMethod !== 0xd0 && entry.cmpMethod !== 0xd1) return pretty(base);
  const real = readPruneRealMethod(entry.extraField ?? entry.centralExtra ?? null);
  return real == null ? pretty(base) : `${pretty(base)}/${pretty(getMethodName(real))}`;
}

/**
 * Logging function that respects quiet mode
 */
function log(message: string, options: UnzipOptions = { dest: '.', test: false, skipBlockchain: false, verbose: false, quiet: false }): void {
  if (!options.quiet) {
    console.log(message);
  }
}

/**
 * Prompt user for overwrite confirmation
 * Returns 'y' for yes, 'n' for no, 'a' for always, 'q' for quit/abort
 */
function promptOverwrite(filename: string): Promise<'y' | 'n' | 'a' | 'q'> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });

    rl.question(`replace ${filename}? [y]es, [n]o, [a]ll, [q]uit: `, (answer: string) => {
      rl.close();
      const lower = answer.toLowerCase().trim();
      if (lower === 'a' || lower === 'all') {
        resolve('a');
      } else if (lower === 'q' || lower === 'quit' || lower === 'abort' || lower === 'c' || lower === 'cancel') {
        resolve('q');
      } else if (lower === 'y' || lower === 'yes' || lower === '') {
        resolve('y');
      } else {
        resolve('n');
      }
    });
  });
}

/**
 * Extract an entry to a Buffer. File-based archives use extractToBuffer();
 * buffer-based archives use extract().
 */
async function extractEntry(zip: ZipkitNode, entry: any, skipBlockchain?: boolean): Promise<Buffer | null> {
  if (isFileBased(zip) && !isBufferBased(zip)) {
    return await zip.extractToBuffer(entry, { skipHashCheck: skipBlockchain });
  }
  return await zip.extract(entry, skipBlockchain);
}

/**
 * Helper function to check if ZIP is file-based
 */
function isFileBased(zip: ZipkitNode): boolean {
  try {
    zip.getFileHandle();
    return true;
  } catch {
    return false;
  }
}

/**
 * Helper function to check if ZIP is buffer-based
 */
function isBufferBased(zip: ZipkitNode): boolean {
  return (zip as any).inBuffer !== undefined && (zip as any).inBuffer !== null;
}

/**
 * Get directory - auto-detects backend (Buffer or File)
 */
async function getDirectory(zip: ZipkitNode, debug?: boolean): Promise<any[]> {
  // Check backend type and use appropriate method
  const bufferBased = isBufferBased(zip);
  const fileBased = isFileBased(zip);
  
  if (bufferBased) {
    // Buffer-based: use synchronous getDirectory()
    return zip.getDirectory(debug) || [];
  } else if (fileBased) {
    // File-based: use getDirectory()
    return await zip.getDirectory(debug) || [];
  } else {
    throw new Error('ZIP file not loaded. Cannot determine backend type.');
  }
}

/**
 * Error logging function (always shows errors)
 */
function logError(message: string): void {
  console.error(message);
}

/**
 * Debug logging function (only shows in debug mode)
 */
function logDebug(message: string, options: UnzipOptions = { dest: '', test: false, skipBlockchain: false, verbose: false, quiet: false }): void {
  if (options.debug && !options.quiet) {
    console.log(`🐛 DEBUG: ${message}`);
  }
}

/**
 * Prompt user for OTS upgrade confirmation
 */


/**
 * Prompt user for action when verification times out
 */
async function promptForTimeoutAction(networkConfig: any, currentRpcIndex: number, nonInteractive: boolean): Promise<'retry' | 'next-rpc' | 'exit'> {
  if (nonInteractive) {
    return 'exit';
  }

  const rpcUrls = networkConfig.rpcUrls || [];
  const hasMoreRpcs = currentRpcIndex + 1 < rpcUrls.length;

  console.log('\n⏱️  Verification timeout occurred');
  console.log(`   Current RPC: ${rpcUrls[currentRpcIndex] || 'unknown'}`);
  if (hasMoreRpcs) {
    console.log(`   ${rpcUrls.length - currentRpcIndex - 1} more RPC URL(s) available`);
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  return new Promise((resolve) => {
    console.log('\nChoose an option:');
    console.log('  1. Retry verification with same RPC');
    if (hasMoreRpcs) {
      console.log('  2. Try next RPC URL');
    }
    console.log('  3. Exit');

    rl.question('Enter your choice (1-3): ', (answer) => {
      rl.close();
      const choice = answer.trim();
      
      if (choice === '1') {
        resolve('retry');
      } else if (choice === '2' && hasMoreRpcs) {
        resolve('next-rpc');
      } else if (choice === '3') {
        resolve('exit');
      } else {
        // Invalid choice, default to exit
        console.log('Invalid choice, exiting...');
        resolve('exit');
      }
    });
  });
}

/**
 * Perform Token Service upgrade on the archive (TS-SUBMIT.NZIP -> TIMESTAMP.NZIP)
 */
async function performTokenServiceUpgrade(archivePath: string): Promise<void> {
  try {
    // Dynamic import: use path without .js for ts-node; tsc emits .js for dist
    // @ts-expect-error TS2835 - node16 requires .js but ts-node resolves .ts from source
    const { upgradeZipForTimestamp } = await import('./neozip/upgradeZip');
    await upgradeZipForTimestamp(archivePath, undefined, { verbose: false, debug: false });
    console.log(' - Upgraded archive saved. Re-run neounzip to extract.');
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.log(` - Upgrade failed: ${msg}`);
  }
}

/**
 * Prompt user for Token Service upgrade confirmation
 */
function promptForTokenServiceUpgrade(archiveName: string): Promise<boolean> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(` - Batch confirmed. Upgrade archive to TIMESTAMP.NZIP? (y/N): `, (answer: string) => {
      rl.close();
      resolve(answer.trim().toLowerCase() === 'y' || answer.trim().toLowerCase() === 'yes');
    });
  });
}

/**
 * Perform OTS upgrade on the archive
 */


/**
 * Prompt user for password (hidden input)
 */
async function promptPassword(question: string): Promise<string> {
  const readline = require('readline');
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });
  
  return new Promise((resolve) => {
    // Hide the password input
    process.stdout.write(question);
    
    // Check if stdin has setRawMode method (Node.js environment)
    if (process.stdin.setRawMode) {
      process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdin.setEncoding('utf8');
      
      let password = '';
      process.stdin.on('data', (char) => {
        const charStr = char.toString();
        
        if (charStr === '\r' || charStr === '\n') {
          // Enter pressed
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write('\n');
          rl.close();
          resolve(password);
        } else if (charStr === '\u0003') {
          // Ctrl+C
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.exit(0);
        } else if (charStr === '\u007f') {
          // Backspace
          if (password.length > 0) {
            password = password.slice(0, -1);
            process.stdout.write('\b \b');
          }
        } else {
          // Regular character
          password += charStr;
          process.stdout.write('*');
        }
      });
    } else {
      // Fallback to regular readline if setRawMode is not available
      rl.question(question, (answer: string) => {
        rl.close();
        resolve(answer.trim());
      });
    }
  });
}

/**
 * Ensure directory exists
 */
function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

/**
 * Extract files to stdout (pipe mode).
 * Returns true if one or more entries failed (password/extract errors).
 */
async function pipeArchive(zip: ZipkitNode, options: UnzipOptions, filePatterns?: string[]): Promise<boolean> {
  const entries = await getDirectory(zip, false);
  let hadFailures = false;
  
  // Filter entries based on file patterns if provided
  let filteredEntries = entries;
  if (filePatterns && filePatterns.length > 0) {
    filteredEntries = entries.filter(entry => {
      const filename = entry.filename || '';
      return filePatterns.some(pattern => {
        // Simple pattern matching - could be enhanced with glob patterns
        return filename.includes(pattern) || filename === pattern;
      });
    });
  }
  
  // Apply include/exclude filtering using ZipkitNode.filterEntries()
  const finalEntries = zip.filterEntries(filteredEntries, {
    include: options.include,
    exclude: options.exclude,
    skipMetadata: true // Skip META-INF/NZIP.TOKEN automatically
  });
  
  for (const entry of finalEntries) {
    const filename = entry.filename || '';
    
    // Skip token metadata
    if (entryFilenameEquals(filename, TOKEN_NZIP, TOKEN_NZIP_LEGACY)) {
      continue;
    }
    
    // Skip directories
    if (entry.isDirectory) {
      continue;
    }
    
    try {
      // Check if file is encrypted
      const isEncrypted = entry.isEncrypted;
      
      let data: Buffer | null = null;
      
      // Handle encrypted files - extractEntry() handles decryption and decompression
      if (isEncrypted && !options.password) {
        process.stderr.write(`neounzip: ${filename}: encrypted file, password required\n`);
        hadFailures = true;
        continue;
      }
      
      // Set password on zip instance for decryption (if provided)
      if (isEncrypted && options.password) {
        (zip as any).password = options.password;
      }
      
      // Use extractEntry which handles both encrypted and non-encrypted files
      // It will decrypt (if password set) and decompress automatically
      try {
        data = await extractEntry(zip, entry, options.skipBlockchain);
        if (!data) {
          if (isEncrypted) {
            process.stderr.write(`neounzip: ${filename}: incorrect password\n`);
          } else {
            process.stderr.write(`neounzip: ${filename}: extraction failed\n`);
          }
          hadFailures = true;
          continue;
        }
      } catch (error) {
        if (isEncrypted) {
          process.stderr.write(`neounzip: ${filename}: decryption failed\n`);
        } else {
          process.stderr.write(`neounzip: ${filename}: extraction failed\n`);
        }
        hadFailures = true;
        continue;
      }
      
      // Write file content to stdout
      if (data) {
        process.stdout.write(data);
      }
      
    } catch (error) {
      process.stderr.write(`neounzip: ${filename}: ${error instanceof Error ? error.message : String(error)}\n`);
      hadFailures = true;
    }
  }

  return hadFailures;
}

/**
 * Display archive comment only
 */
async function showCommentOnly(zip: ZipkitNode, archivePath: string, options: UnzipOptions): Promise<void> {
  // Load the central directory completely to ensure comment is available
  await getDirectory(zip);
  
  // Always show the archive name first
  console.log(`Archive:  ${archivePath}`);
  
  // Get archive comment
  const archiveComment = zip.getZipComment();
  
  if (archiveComment && archiveComment.trim()) {
    // Show the comment after the archive name
    console.log(archiveComment);
  }
  // If no comment, just show the archive name (no additional output)
}

/**
 * List archive contents in table format (using neolist default format)
 */
async function listArchive(zip: ZipkitNode, archivePath: string, options: UnzipOptions): Promise<void> {
  const entries = await getDirectory(zip, false);
  
  // Always show listing output, even in quiet mode
  console.log(`Archive:  ${archivePath}`);
  
  // Detailed verbose format matching neolist default
  const sep = '  ';
  const lengthW = 8, sizeW = 7, cmprW = 4, methodW = 16, dateW = 10, timeW = 5, crcW = 8;
  
  console.log(
    padLeft('Length', lengthW) + sep +
    padRight('Method', methodW) + sep +
    padLeft('Size', sizeW) + ' ' +
    padRight('Cmpr', cmprW) + ' ' +
    padRight('Date', dateW) + ' ' +
    padRight('Time', timeW) + '  ' +
    padRight('CRC-32', crcW) + sep +
    'Name'
  );
  console.log('--------  ----------------  ------- ---- ---------- ----- --------  ----');
  
  let totalLen = 0;
  let totalCmp = 0;
  
  entries.forEach(entry => {
    const unc = entry.uncompressedSize || 0;
    const cmp = entry.compressedSize || 0;
    totalLen += unc;
    totalCmp += cmp;
    const cmpr = unc > 0 ? padRight(String(Math.max(0, Math.round((1 - cmp / unc) * 100))) + '%', cmprW) : padRight('0%', cmprW);
    const modifiedDate = entry.parseDateTime(entry.timeDateDOS) || new Date();
    const { date, time } = toDateParts(modifiedDate);
    const crc = ((entry.crc || 0) >>> 0).toString(16).padStart(8, '0');
    const filename = entry.filename || '';
    
    console.log(
      padLeft(String(unc), lengthW) + sep +
      padRight(formatEntryMethod(entry), methodW) + sep +
      padLeft(String(cmp), sizeW) + ' ' +
      cmpr + ' ' +
      padRight(date, dateW) + ' ' +
      padRight(time, timeW) + '  ' +
      padRight(crc, crcW) + sep +
      filename
    );
    
      // Show file comment below the file entry
    if (entry.comment) {
      console.log(entry.comment);
    }
  });

  console.log('--------  ----------------  ------- ---- ---------- ----- --------  ----');
  const filesCount = entries.length;
  const compressionRatio = totalLen > 0 ? Math.round((1 - totalCmp / totalLen) * 100) : 0;
  console.log(
    padLeft(String(totalLen), lengthW) + '          ' +
    padLeft(String(totalCmp), sizeW) + '      ' +
    padRight(`${compressionRatio}%`, 4) + ' ' +
    padRight(`${filesCount} files`, 0)
  );

  // Show archive comment by default
  const archiveComment = zip.getZipComment();
  if (archiveComment && archiveComment.trim()) {
    console.log(archiveComment);
  }
}

/**
 * Test archive without extracting
 * Merkle root is APPNOTE §6.3 v1 from content payloads (optional archivePath for buffer load).
 */
/** True when the archive contains at least one method-0xD0 (PRUNE) content entry. */
function archiveHasPruneEntries(zip: ZipkitNode): boolean {
  return zip.getDirectory().some((e: any) => {
    if (e.isDirectory) return false;
    const name: string = e.filename ?? e.name ?? '';
    if (typeof name !== 'string' || name.endsWith('/') || isMetaInfPath(name)) return false;
    const method = e.cmpMethod ?? e.method;
    return method === PRUNE_METHOD || method === 0xd0;
  });
}

/** Short summary after per-file lines, e.g. "No errors detected … (12 files tested)." */
function printTestSummary(archivePath: string | undefined, count: number, failures: number): void {
  const target = archivePath ?? 'archive';
  const files = `${count} file${count === 1 ? '' : 's'} tested`;
  if (failures === 0) {
    console.log(`No errors detected in compressed data of ${target} (${files}).`);
  } else {
    console.log(`Errors detected in compressed data of ${target}: ${failures} of ${count} file${count === 1 ? '' : 's'} failed.`);
  }
}

async function testArchive(
  zip: ZipkitNode,
  options: UnzipOptions,
  archivePath?: string
): Promise<{ failures: number; extractionResult: { merkleRoot: string | null; allFilesValid: boolean; failedFiles: string[] } }> {
  if (archivePath && archiveHasPruneEntries(zip)) {
    const res = await verifyPrunedArchive(archivePath);
    const failedFiles = res.entries.filter((e) => !e.ok).map((e) => e.name);
    if (!options.quiet) {
      for (const e of res.entries) {
        console.log(
          e.ok
            ? `    testing: ${e.name}   OK`
            : `    testing: ${e.name}   ${e.error || 'FAILED'}`
        );
      }
      printTestSummary(archivePath, res.entries.length, failedFiles.length);
    }
    return {
      failures: failedFiles.length,
      extractionResult: {
        merkleRoot: null,
        allFilesValid: res.ok,
        failedFiles,
      },
    };
  }

  const entries = await getDirectory(zip, false);
  let failures = 0;
  
  // Set password on zip instance if provided (needed for decryption)
  if (options.password) {
    (zip as any).password = options.password;
  }
  
  // Check if ZIP is file-based or buffer-based
  const fileBased = isFileBased(zip);
  const bufferBased = isBufferBased(zip);
  
  let allFilesValid = true;
  const failedFiles: string[] = [];
  
  for (const entry of entries) {
    const name = entry.filename || '';
    
    // Skip directories
    if (entry.isDirectory) {
      continue;
    }
    
    try {
      if (bufferBased) {
        // Buffer-based: use extract() which performs CRC/SHA checks and returns data in memory
        await extractEntry(zip, entry, options.skipBlockchain);
      } else if (fileBased) {
        // File-based: use testEntry() to validate without extracting to disk
        await zip.testEntry(entry, {
          skipHashCheck: options.skipBlockchain
        });
      } else {
        throw new Error('ZIP file not loaded. Cannot determine backend type.');
      }
      
      // Report success in unzip -t form: "    testing: <file>   OK"
      const encTag = entry.isEncrypted
        ? ((entry as any).aesVersion > 0 ? ' [AES-256]' : ' [PKZIP]')
        : '';
      if (!options.quiet) {
        console.log(`    testing: ${name}   OK${encTag}`);
      }
    } catch (err: any) {
      failures += 1;
      let msg = err?.message || String(err) || 'ERROR';
      
      // Check if entry is encrypted to provide better error messages
      // Check bitFlags for encryption flag (bit 0)
      const isEncrypted = (entry as any).isEncrypted || (entry.bitFlags & 0x01) !== 0;
      
      // Track failed files for merkle root calculation
      const isContentFile = !isMetaInfPath(name) && !entry.isDirectory;
      
      if (isEncrypted) {
        // For encrypted files, decompression errors after decryption usually mean wrong password
        // Check for pako inflate errors which indicate corrupted/decompressed data
        if (msg.includes('CRC32') || msg.includes('INVALID_CRC') || msg.includes('CRC-32') || msg.includes('CRC32 checksum')) {
          msg = 'Incorrect Password';
        } else if (msg.includes('SHA-256') || msg.includes('INVALID_SHA256') || msg.includes('SHA-256 hash')) {
          msg = 'Incorrect Password';
          // Track SHA-256 failure for content files
          if (isContentFile && !options.skipBlockchain) {
            allFilesValid = false;
            failedFiles.push(name);
          }
        } else if (msg.includes('invalid distance') || msg.includes('invalid block type') || 
                   msg.includes('invalid stored block') || msg.includes('invalid code lengths') ||
                   msg.includes('invalid distance code') || msg.includes('deflate') ||
                   msg.includes('inflate') || msg.includes('corrupted')) {
          // These are decompression errors, which for encrypted files usually mean wrong password
          msg = 'Incorrect Password';
        } else if (msg === 'ERROR' || !msg || msg.length === 0) {
          // If we get a generic error on encrypted file, assume password issue
          msg = 'Incorrect Password';
        }
        // Otherwise use the error message as-is for other decryption errors
      } else {
        // For non-encrypted files, provide clearer CRC/SHA error messages
        if (msg.includes('CRC32') || msg.includes('INVALID_CRC') || msg.includes('CRC-32') || msg.includes('CRC32 checksum')) {
          msg = 'CRC-32 failed';
        } else if (msg.includes('SHA-256') || msg.includes('INVALID_SHA256') || msg.includes('SHA-256 hash')) {
          msg = 'SHA-256 failed';
          // Track SHA-256 failure for content files
          if (isContentFile && !options.skipBlockchain) {
            allFilesValid = false;
            failedFiles.push(name);
          }
        }
      }
      
      if (!options.quiet) {
        console.log(`    testing: ${name}   ${msg}`);
      }
    }
  }
  const count = entries.filter((e) => !e.isDirectory).length;
  if (!options.quiet) {
    printTestSummary(archivePath, count, failures);
  }
  
  // APPNOTE §6.3: only compute Merkle root when blockchain verification may follow
  // (avoids decrypt/extract failures spam on plain integrity tests of encrypted archives)
  let merkleRoot: string | null = null;
  if (!options.skipBlockchain && allFilesValid && failures === 0) {
    const hasBlockchainSidecar = entries.some(
      (e) =>
        entryFilenameEquals(e.filename, TOKEN_NZIP, TOKEN_NZIP_LEGACY) ||
        entryFilenameEquals(e.filename, TIMESTAMP_NZIP, TS_SUBMIT_NZIP, TIMESTAMP_OTS, TS_SUBMIT_OTS)
    );
    if (hasBlockchainSidecar) {
      merkleRoot = await computeContentMerkleRootV1(zip, archivePath);
    }
  }
  
  return { 
    failures, 
    extractionResult: { merkleRoot, allFilesValid, failedFiles } 
  };
}

/**
 * Pre-verify archive integrity and blockchain authenticity before extraction
 * Returns success status and any errors
 */
async function preVerifyArchive(
  zip: ZipkitNode,
  archiveName: string,
  options: UnzipOptions
): Promise<{ success: boolean; integrityPassed: boolean; blockchainPassed: boolean; error?: string }> {
  console.log('\n🔍 Pre-verifying archive before extraction...\n');
  
  // Step 1: Test archive integrity (CRC/SHA-256)
  const testResult = await testArchive(zip, options, archiveName);
  
  if (testResult.failures > 0) {
    console.log(`\n❌ Integrity verification failed: ${testResult.failures} file(s) failed CRC/SHA-256 checks`);
    return {
      success: false,
      integrityPassed: false,
      blockchainPassed: false,
      error: `Integrity check failed: ${testResult.failures} file(s) failed verification`
    };
  }
  
  if (!testResult.extractionResult.allFilesValid) {
    console.log(`\n❌ Integrity verification failed: SHA-256 verification failed for one or more files`);
    if (testResult.extractionResult.failedFiles.length > 0) {
      console.log(`   Failed files: ${testResult.extractionResult.failedFiles.join(', ')}`);
    }
    return {
      success: false,
      integrityPassed: false,
      blockchainPassed: false,
      error: `SHA-256 verification failed for: ${testResult.extractionResult.failedFiles.join(', ')}`
    };
  }
  
  console.log('✓ Integrity verification passed (CRC/SHA-256)');
  
  // Step 2: Check for blockchain metadata and verify if present
  const entries = await getDirectory(zip, false);
  const tokenEntry = findEntryByMetaPaths(entries, TOKEN_NZIP, TOKEN_NZIP_LEGACY);
  
  if (!tokenEntry) {
    // No blockchain metadata - integrity check is sufficient
    console.log('✓ No blockchain metadata found - integrity verification sufficient');
    return {
      success: true,
      integrityPassed: true,
      blockchainPassed: true // Not applicable
    };
  }
  
  // Blockchain metadata exists - verify it
  console.log('Blockchain metadata detected - verifying authenticity...');
  
  if (options.skipBlockchain) {
    console.log('⚠️  Blockchain verification skipped by user request');
    return {
      success: true,
      integrityPassed: true,
      blockchainPassed: false // Skipped
    };
  }
  
  // Perform blockchain verification
  // We'll use a modified approach that captures the result
  let verificationSuccess = false;
  let verificationError: string | undefined;
  
  try {
    const verifier = new ZipkitVerifier({
      debug: options.verbose,
      skipHash: options.skipBlockchain
    });
    
    // Extract token metadata
    const fileBased = isFileBased(zip);
    const bufferBased = isBufferBased(zip);
    
    let tokenBuffer: Buffer;
    try {
      if (bufferBased) {
        const tokenBuf: Buffer | null = await extractEntry(zip, tokenEntry);
        if (!tokenBuf) {
          throw new Error('Cannot read token metadata (no data)');
        }
        tokenBuffer = tokenBuf;
      } else if (fileBased) {
        const tmpPath = path.join(require('os').tmpdir(), `neounzip-preverify-${Date.now()}-${tokenEntry.filename?.replace(/[^a-zA-Z0-9]/g, '_') || 'token'}`);
        try {
          await zip.extractToFile(tokenEntry, tmpPath, {
            skipHashCheck: options.skipBlockchain
          });
          tokenBuffer = fs.readFileSync(tmpPath);
          if (fs.existsSync(tmpPath)) {
            fs.unlinkSync(tmpPath);
          }
        } catch (extractErr) {
          if (fs.existsSync(tmpPath)) {
            try {
              fs.unlinkSync(tmpPath);
            } catch {
              // Ignore cleanup errors
            }
          }
          throw extractErr;
        }
      } else {
        throw new Error('ZIP file not loaded. Cannot determine backend type.');
      }
    } catch (err: any) {
      throw new Error(`Cannot read token metadata: ${err.message}`);
    }
    
    // Parse token metadata
    const metadataResult = await verifier.extractTokenMetadata(tokenBuffer);
    if (!metadataResult.success || !metadataResult.metadata) {
      throw new Error(metadataResult.error || 'Failed to parse token metadata');
    }
    
    // Use APPNOTE §6.4 match (v1 preferred, v0 legacy fallback) against declared TOKEN root
    const declaredRoot = metadataResult.metadata.merkleRoot;
    if (!declaredRoot) {
      throw new Error('Token metadata missing merkleRoot');
    }
    const match = await matchDeclaredMerkleRoot(zip, declaredRoot, archiveName);
    if (!match) {
      throw new Error('Failed to match archive Merkle root against token metadata (tried v1 then legacy v0)');
    }
    if (match.security === 'legacy') {
      warnLegacyMerkleAlgorithm('pre-verify');
    }
    const calculatedMerkleRoot = match.root;
    
    // Get network config
    const tokenMetadata = metadataResult.metadata;
    const chainId = tokenMetadata.networkChainId;
    let networkConfig: any = null;
    if (chainId) {
      networkConfig = getContractConfig(chainId);
    } else {
      const networkName = tokenMetadata.network.toLowerCase();
      if (networkName.includes('base sepolia') || networkName === 'base-sepolia') {
        networkConfig = getContractConfig(84532);
      } else if (networkName.includes('base mainnet') || networkName === 'base-mainnet' || networkName === 'base') {
        networkConfig = getContractConfig(8453);
      } else if (networkName.includes('arbitrum sepolia') || networkName === 'arbitrum-sepolia' || (networkName.includes('arbitrum') && networkName.includes('sepolia'))) {
        networkConfig = getContractConfig(421614);
      } else if (networkName.includes('sepolia testnet') || networkName === 'sepolia-testnet' || (networkName.includes('sepolia') && !networkName.includes('base') && !networkName.includes('arbitrum'))) {
        networkConfig = getContractConfig(11155111);
      }
    }
    
    // Perform verification (non-interactive mode for pre-verify)
    const originalNonInteractive = options.nonInteractive;
    options.nonInteractive = true; // Force non-interactive to avoid prompts during pre-verify
    
    let verificationResult: VerificationResult;
    let currentRpcIndex = 0;
    let maxRetries = 3;
    let retryCount = 0;
    
    while (true) {
      try {
        verificationResult = await verifier.verifyToken(
          tokenMetadata,
          calculatedMerkleRoot,
          {
            debug: options.verbose,
            skipHash: options.skipBlockchain
          },
          currentRpcIndex
        );
        
        if (verificationResult.success) {
          verificationSuccess = true;
          break;
        }
        
        // Check if timeout - in pre-verify mode, we'll try next RPC or fail
        const isTimeout = verificationResult.message?.toLowerCase().includes('timeout') || 
                         verificationResult.errorDetails?.errorType === 'CONTRACT_ERROR' &&
                         (verificationResult.message?.includes('timeout') || 
                          verificationResult.message?.includes('Contract call timeout'));
        
        if (isTimeout && networkConfig && currentRpcIndex < networkConfig.rpcUrls.length - 1) {
          // Try next RPC
          currentRpcIndex++;
          retryCount = 0;
          continue;
        } else {
          // No more RPCs or not a timeout - fail
          verificationError = verificationResult.message || 'Blockchain verification failed';
          break;
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        const isTimeout = errorMessage.toLowerCase().includes('timeout');
        
        if (isTimeout && networkConfig && currentRpcIndex < networkConfig.rpcUrls.length - 1) {
          currentRpcIndex++;
          retryCount = 0;
          continue;
        } else {
          verificationError = `Verification error: ${errorMessage}`;
          break;
        }
      }
    }
    
    // Restore original non-interactive setting
    options.nonInteractive = originalNonInteractive;
    
    if (verificationSuccess) {
      console.log('✓ Blockchain verification passed');
      return {
        success: true,
        integrityPassed: true,
        blockchainPassed: true
      };
    } else {
      console.log(`\n❌ Blockchain verification failed: ${verificationError}`);
      return {
        success: false,
        integrityPassed: true,
        blockchainPassed: false,
        error: verificationError
      };
    }
    
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.log(`\n❌ Blockchain verification error: ${errorMsg}`);
    return {
      success: false,
      integrityPassed: true,
      blockchainPassed: false,
      error: errorMsg
    };
  }
}

/**
 * Extract archive to destination
 * Returns APPNOTE §6 Merkle result for blockchain verification
 */
async function extractArchive(
  zip: ZipkitNode,
  destination: string,
  options: UnzipOptions,
  archivePath?: string
): Promise<{ merkleRoot: string | null; allFilesValid: boolean; failedFiles: string[]; aborted?: boolean }> {
  ensureDir(destination);
  
  // Set password on zip instance if provided (needed for decryption)
  if (options.password) {
    (zip as any).password = options.password;
  }
  
  const entries = await getDirectory(zip, false);
  
  // Filter entries using ZipkitNode.filterEntries()
  const filteredEntries = zip.filterEntries(entries, {
    include: options.include,
    exclude: options.exclude,
    skipMetadata: true // Skip META-INF/NZIP.TOKEN automatically
  });
  
  if (options.verbose && (options.include || options.exclude)) {
    log(`File filtering applied:`, options);
    if (options.include) {
      log(`  Include patterns: ${options.include.join(', ')}`, options);
    }
    if (options.exclude) {
      log(`  Exclude patterns: ${options.exclude.join(', ')}`, options);
    }
    log(`  Original files: ${entries.length}, Filtered files: ${filteredEntries.length}`, options);
  }
  
  let totalFiles = 0;
  let totalBytes = 0;
  // Seed from -o / a prior [a]ll in this process so multi-archive runs keep the choice
  // (Info-ZIP: answering [A]ll sets overwrite_all for the rest of the invocation).
  let alwaysOverwrite = !!options.overwrite;

  let processedFiles = 0;
  const totalEntries = filteredEntries.length;
  
  let allFilesValid = true;
  const failedFiles: string[] = [];
  
  for (const entry of filteredEntries) {
    const filename = entry.filename || '';
    
    if (options.debug) {
      logDebug(`Processing entry: ${filename}`, options);
      logDebug(`  Entry size: ${entry.uncompressedSize || 0} bytes`, options);
      logDebug(`  Compressed size: ${entry.compressedSize || 0} bytes`, options);
      logDebug(`  Compression method: ${(entry as any).compressionMethod || 'unknown'}`, options);
      logDebug(`  Is encrypted: ${(entry as any).isEncrypted || false}`, options);
      logDebug(`  CRC32: ${entry.crc || 'unknown'}`, options);
    }
    
    if (options.progress && !options.quiet) {
      log(`📦 Extracting file ${processedFiles + 1}/${totalEntries}: ${filename}`, options);
    }
    
    if (options.showFiles && !options.quiet) {
      log(`extracting: ${filename}`, options);
    }
    
    // Prepare extraction path using ZipkitNode.prepareExtractionPath()
    const outPath = zip.prepareExtractionPath(entry, destination, {
      junkPaths: options.junkPaths
    });

    // Determine if entry should be extracted using ZipkitNode.shouldExtractEntry()
    const shouldExtract = await zip.shouldExtractEntry(entry, outPath, {
      overwrite: options.overwrite || alwaysOverwrite,
      never: options.never,
      freshenOnly: options.freshenOnly,
      updateOnly: options.updateOnly,
      onOverwritePrompt: async (filename: string) => {
        if (options.quiet) {
          return 'n'; // Skip in quiet mode
        }
        const response = await promptOverwrite(filename);
        if (response === 'a') {
          alwaysOverwrite = true;
          // Persist for remaining archives in this neounzip invocation (InfoZip [A]ll).
          options.overwrite = true;
        }
        return response;
      }
    });

    if (!shouldExtract.shouldExtract) {
      if (shouldExtract.reason) {
        if (options.verbose || shouldExtract.reason.includes('abort')) {
          log(shouldExtract.reason, options);
        }
        if (shouldExtract.reason.includes('abort')) {
          return { merkleRoot: null, allFilesValid: false, failedFiles: [], aborted: true }; // User aborted
        }
      }
      continue;
    }

    // Extract entry using ZipkitNode.extractEntryToPath()
    const result = await zip.extractEntryToPath(entry, outPath, {
      skipHashCheck: options.skipBlockchain,
      preserveTimestamps: true, // Always preserve timestamps
      preservePermissions: options.preservePerms || false,
      symlinks: options.symlinks || false,
      hardLinks: options.hardLinks || false,
      onProgress: options.enableProgress ? (entry: any, bytes: number) => {
        // Update progress if needed
        if (options.progress && !options.quiet) {
          // Progress is already shown above
        }
      } : undefined
    });
    
    if (result.success) {
      totalFiles++;
      totalBytes += result.bytesExtracted;
      const hasSha = (entry as any).sha256 ? true : false;
      const suffix = hasSha ? (options.skipBlockchain ? ' (SHA-256 skipped)' : ' (SHA-256 OK)') : '';
      const encTag = entry.isEncrypted
        ? ((entry as any).aesVersion > 0 ? ' [AES-256]' : ' [PKZIP]')
        : '';
      if (options.verbose) log(`extracting: ${filename} (${result.bytesExtracted} bytes)${suffix}${encTag}`, options);
      else log(`extracting: ${filename}${suffix}${encTag}`, options);
    } else {
      log(`error: ${filename} (${result.error || 'unknown error'})`, options);
      
      // Any entry that could not be written or verified fails the extraction
      allFilesValid = false;
      failedFiles.push(filename);
    }
    
    processedFiles++;
  }

  if (totalFiles > 0) {
    log(`\n✅ Extraction completed: ${totalFiles} files, ${formatBytes(totalBytes)} extracted`, options);
  }
  
  // APPNOTE §6.3 v1 Merkle root for blockchain verify (content payloads)
  let merkleRoot: string | null = null;
  if (!options.skipBlockchain && allFilesValid) {
    merkleRoot = await computeContentMerkleRootV1(zip, archivePath);
  }
  
  return { merkleRoot, allFilesValid, failedFiles };
}

/**
 * Check offline that the archive content still matches the Merkle root recorded in each
 * proof sidecar (APPNOTE §7.5), so a tampered archive is refused before anything is written.
 *
 * @returns The sidecar whose root does not match, or null when all match, none exist, or
 *   the content cannot be hashed (extraction then reports the failing entries itself)
 */
async function findProofMismatch(
  zip: ZipkitNode,
  archivePath: string,
  options: UnzipOptions
): Promise<{ sidecar: string; declaredRoot: string } | null> {
  if (options.password) {
    (zip as any).password = options.password;
  }
  const entries = await getDirectory(zip, false);
  const sidecars = [
    { entry: findEntryByMetaPaths(entries, TOKEN_NZIP, TOKEN_NZIP_LEGACY), field: 'merkleRoot' },
    { entry: findEntryByMetaPaths(entries, TIMESTAMP_NZIP, TS_SUBMIT_NZIP), field: 'digest' },
  ];
  for (const { entry, field } of sidecars) {
    if (!entry) continue;
    let declaredRoot: unknown;
    try {
      const data = await extractEntry(zip, entry);
      declaredRoot = data ? JSON.parse(data.toString('utf-8'))[field] : undefined;
    } catch {
      continue; // Unreadable metadata is reported by verifyTokenization
    }
    if (typeof declaredRoot !== 'string' || !declaredRoot) continue;
    const root = await computeContentMerkleRootV1(zip, archivePath);
    if (!root) return null;
    if (root === declaredRoot.toLowerCase().replace(/^0x/, '')) continue;
    // Pruned archives are v1-only (§7.2); others may still match a legacy root
    if (archiveHasPruneEntries(zip) || !(await matchDeclaredMerkleRoot(zip, declaredRoot, archivePath))) {
      return { sidecar: entry.filename || field, declaredRoot };
    }
  }
  return null;
}

/**
 * Detect and verify tokenization metadata inside the ZIP against blockchain
 * @param extractionResult Optional pre-calculated merkle root from extraction/test (avoids double pass)
 */
async function verifyTokenization(
  zip: ZipkitNode, 
  archiveName: string, 
  options: UnzipOptions,
  extractionResult?: {
    merkleRoot: string | null;
    allFilesValid: boolean;
    failedFiles: string[];
    /** Set when the root recorded on chain differs from the archive content. */
    proofMismatch?: boolean;
  }
): Promise<void> {
  try {
    const entries = await getDirectory(zip, false);
    const tokenEntry = findEntryByMetaPaths(entries, TOKEN_NZIP, TOKEN_NZIP_LEGACY);
    const tokenMetaFile = tokenEntry ? (tokenEntry.filename || 'META-INF/TOKEN.NZIP') : '';
    if (tokenEntry) {
      console.log(`\nTokenization detected (${tokenMetaFile})`);
    }

    // Only do token verification if there's a token entry
    if (tokenEntry) {
      // Skip blockchain verification if requested
      if (options.skipBlockchain) {
        console.log('Blockchain verification skipped by user request');
        return;
      }

      // Initialize blockchain verifier
      const verifier = new ZipkitVerifier({
        debug: options.verbose, // Enable debug output in verbose mode
        skipHash: options.skipBlockchain
      });

    // Extract token metadata from ZIP
    // Check if ZIP is file-based or buffer-based and use appropriate extraction method
    const fileBased = isFileBased(zip);
    const bufferBased = isBufferBased(zip);
    
    let tokenBuffer: Buffer;
    try {
      if (bufferBased) {
        // Buffer-based: use extract() which performs CRC/SHA checks
        const tokenBuf: Buffer | null = await extractEntry(zip, tokenEntry);
        if (!tokenBuf) {
          console.log('✗ Cannot read token metadata (no data)');
          return;
        }
        tokenBuffer = tokenBuf;
      } else if (fileBased) {
        // File-based: extract to temporary file, then read it
        const tmpPath = path.join(require('os').tmpdir(), `neounzip-token-${Date.now()}-${tokenEntry.filename?.replace(/[^a-zA-Z0-9]/g, '_') || 'token'}`);
        try {
          await zip.extractToFile(tokenEntry, tmpPath, {
            skipHashCheck: options.skipBlockchain
          });
          
          // Read the extracted token file
          tokenBuffer = fs.readFileSync(tmpPath);
          
          // Clean up temporary file
          if (fs.existsSync(tmpPath)) {
            fs.unlinkSync(tmpPath);
          }
        } catch (extractErr) {
          // Clean up temporary file on error
          if (fs.existsSync(tmpPath)) {
            try {
              fs.unlinkSync(tmpPath);
            } catch {
              // Ignore cleanup errors
            }
          }
          throw extractErr;
        }
      } else {
        throw new Error('ZIP file not loaded. Cannot determine backend type.');
      }
    } catch (err: any) {
      console.log('✗ Cannot read token metadata (CRC/IO error)');
      if (options.verbose) {
        console.log(`   Error: ${err.message}`);
      }
      return;
    }

    // Parse token metadata
    const metadataResult = await verifier.extractTokenMetadata(tokenBuffer);
    if (!metadataResult.success || !metadataResult.metadata) {
      console.log(`✗ ${metadataResult.error}`);
      return;
    }

    // Calculate merkle root from archive contents (APPNOTE §6.4: prefer v1, fallback v0)
    // CRITICAL: When extractionResult has a root, still match it against TOKEN.merkleRoot
    // so legacy archives pass and new archives bind to v1.
    let calculatedMerkleRoot: string | null = null;
    let allFilesValid = true;
    let failedFiles: string[] = [];
    
    if (extractionResult) {
      allFilesValid = extractionResult.allFilesValid;
      failedFiles = extractionResult.failedFiles;
      
      if (!allFilesValid) {
        console.log('\n⚠️  WARNING: One or more files could not be extracted or failed verification.');
        console.log('   Blockchain verification cannot be considered valid.');
        if (options.verbose && failedFiles.length > 0) {
          console.log(`   Failed files: ${failedFiles.join(', ')}`);
        }
        // Skip blockchain verification when content is incomplete or invalid
        return;
      }
    }

    const declaredRoot = metadataResult.metadata.merkleRoot;
    if (!declaredRoot) {
      console.log('✗ Token metadata missing merkleRoot');
      return;
    }

    if (!options.skipBlockchain) {
      try {
        console.log('   Matching archive Merkle root to token (APPNOTE §6.4 v1 then v0)...');
        const match = await matchDeclaredMerkleRoot(zip, declaredRoot, archiveName);
        if (!match) {
          calculatedMerkleRoot = extractionResult?.merkleRoot ?? null;
          if (!calculatedMerkleRoot) {
            console.log('✗ Could not match archive Merkle root against token (tried v1 then legacy v0)');
            return;
          }
          // Continue with pre-calculated — may still fail on-chain
          console.log('⚠ Using pre-calculated root without dual-algorithm match confirmation');
        } else {
          calculatedMerkleRoot = match.root;
          if (match.security === 'legacy') {
            warnLegacyMerkleAlgorithm('NFT verify');
            console.log(`   Merkle algorithm: v0 (legacy security)`);
          } else {
            console.log(`   Merkle algorithm: v1 (high security)`);
          }
        }
      } catch (error) {
        if (options.verbose) {
          console.log(`   Error calculating merkle root: ${error instanceof Error ? error.message : String(error)}`);
        }
        calculatedMerkleRoot = extractionResult?.merkleRoot ?? null;
      }
    }

    if (!calculatedMerkleRoot) {
      console.log('✗ No Merkle root available for blockchain verification');
      return;
    }

    // Perform complete verification with timeout handling and RPC retry logic
    console.log('Verifying token on blockchain...');
    
    // Get network config to access RPC URLs
    const tokenMetadata = metadataResult.metadata;
    const chainId = tokenMetadata.networkChainId;
    let networkConfig: any = null;
    if (chainId) {
      networkConfig = getContractConfig(chainId);
    } else {
      // Fallback: try to determine chain ID from network name
      const networkName = tokenMetadata.network.toLowerCase();
      if (networkName.includes('base sepolia') || networkName === 'base-sepolia') {
        networkConfig = getContractConfig(84532);
      } else if (networkName.includes('base mainnet') || networkName === 'base-mainnet' || networkName === 'base') {
        networkConfig = getContractConfig(8453);
      } else if (networkName.includes('arbitrum sepolia') || networkName === 'arbitrum-sepolia' || (networkName.includes('arbitrum') && networkName.includes('sepolia'))) {
        networkConfig = getContractConfig(421614);
      } else if (networkName.includes('sepolia testnet') || networkName === 'sepolia-testnet' || (networkName.includes('sepolia') && !networkName.includes('base') && !networkName.includes('arbitrum'))) {
        networkConfig = getContractConfig(11155111);
      }
    }

    let verificationResult: VerificationResult;
    let currentRpcIndex = 0;
    let maxRetries = 3; // Maximum retries per RPC
    let retryCount = 0;

    while (true) {
      try {
        verificationResult = await verifier.verifyToken(
          tokenMetadata,
          calculatedMerkleRoot,
          {
            debug: options.verbose,
            skipHash: options.skipBlockchain
          },
          currentRpcIndex
        );

        // If successful, break out of retry loop
        if (verificationResult.success) {
          break;
        }

        // Check if this is a timeout error
        const isTimeout = verificationResult.message?.toLowerCase().includes('timeout') || 
                         verificationResult.errorDetails?.errorType === 'CONTRACT_ERROR' &&
                         (verificationResult.message?.includes('timeout') || 
                          verificationResult.message?.includes('Contract call timeout'));

        if (isTimeout && !options.nonInteractive && networkConfig) {
          // Display the error first
          console.log(`❌ ${verificationResult.message}`);
          
          // Show verbose error details
          if (verificationResult.errorDetails) {
            const errorDetails = verificationResult.errorDetails;
            console.log(`  Error Type: ${errorDetails.errorType}`);
            if (errorDetails.networkName) console.log(`  Network: ${errorDetails.networkName}`);
            if (errorDetails.rpcUrl) console.log(`  RPC URL: ${errorDetails.rpcUrl}`);
            if (errorDetails.contractAddress) console.log(`  Contract: ${errorDetails.contractAddress}`);
            if (errorDetails.tokenId) console.log(`  Token ID: ${errorDetails.tokenId}`);
          }
          
          // Prompt user for action
          const action = await promptForTimeoutAction(networkConfig, currentRpcIndex, options.nonInteractive || false);
          
          if (action === 'exit') {
            // User chose to exit - exit with appropriate code
            const errorType = verificationResult.errorDetails?.errorType;
            if (errorType === 'METADATA_ERROR') {
              exitUnzip(UNZIP_EXIT_CODES.TOKEN_VERIFY_METADATA_ERROR, 'Verification cancelled by user');
            } else if (errorType === 'MERKLE_ERROR') {
              exitUnzip(UNZIP_EXIT_CODES.TOKEN_VERIFY_MERKLE_MISMATCH, 'Verification cancelled by user');
            } else if (errorType === 'NETWORK_ERROR') {
              exitUnzip(UNZIP_EXIT_CODES.TOKEN_VERIFY_NETWORK_ERROR, 'Verification cancelled by user');
            } else {
              exitUnzip(UNZIP_EXIT_CODES.TOKEN_VERIFY_USER_CANCELLED, 'Verification cancelled by user');
            }
          } else if (action === 'retry') {
            // Retry with same RPC
            retryCount++;
            if (retryCount >= maxRetries) {
              console.log(`\n❌ Maximum retries (${maxRetries}) reached for current RPC`);
              break;
            }
            console.log(`\n🔄 Retrying verification (attempt ${retryCount + 1}/${maxRetries})...`);
            continue;
          } else if (action === 'next-rpc') {
            // Try next RPC URL
            currentRpcIndex++;
            retryCount = 0; // Reset retry count for new RPC
            if (currentRpcIndex >= networkConfig.rpcUrls.length) {
              console.log('\n❌ No more RPC URLs available');
              break;
            }
            console.log(`\n🔄 Trying next RPC URL (${currentRpcIndex + 1}/${networkConfig.rpcUrls.length})...`);
            continue;
          }
        } else {
          // Not a timeout or non-interactive mode - break and show error
          break;
        }
      } catch (error) {
        // Handle unexpected errors
        const errorMessage = error instanceof Error ? error.message : String(error);
        const isTimeout = errorMessage.toLowerCase().includes('timeout');
        
        if (isTimeout && !options.nonInteractive && networkConfig) {
          // Display the error first
          console.log(`❌ Verification error: ${errorMessage}`);
          console.log(`  Network: ${tokenMetadata.network}`);
          console.log(`  RPC URL: ${networkConfig.rpcUrls[currentRpcIndex] || 'unknown'}`);
          
          const action = await promptForTimeoutAction(networkConfig, currentRpcIndex, options.nonInteractive || false);
          
          if (action === 'exit') {
            // User chose to exit - exit with timeout/network error code
            if (errorMessage.toLowerCase().includes('timeout')) {
              exitUnzip(UNZIP_EXIT_CODES.TOKEN_VERIFY_TIMEOUT, `Verification cancelled by user: ${errorMessage}`);
            } else {
              exitUnzip(UNZIP_EXIT_CODES.TOKEN_VERIFY_NETWORK_ERROR, `Verification cancelled by user: ${errorMessage}`);
            }
          } else if (action === 'retry') {
            retryCount++;
            if (retryCount >= maxRetries) {
              verificationResult = {
                success: false,
                message: `Maximum retries reached: ${errorMessage}`,
                errorDetails: {
                  errorType: 'CONTRACT_ERROR',
                  networkName: tokenMetadata.network
                }
              };
              break;
            }
            console.log(`\n🔄 Retrying verification (attempt ${retryCount + 1}/${maxRetries})...`);
            continue;
          } else if (action === 'next-rpc') {
            currentRpcIndex++;
            retryCount = 0;
            if (currentRpcIndex >= networkConfig.rpcUrls.length) {
              verificationResult = {
                success: false,
                message: `No more RPC URLs available: ${errorMessage}`,
                errorDetails: {
                  errorType: 'CONTRACT_ERROR',
                  networkName: tokenMetadata.network
                }
              };
              break;
            }
            console.log(`\n🔄 Trying next RPC URL (${currentRpcIndex + 1}/${networkConfig.rpcUrls.length})...`);
            continue;
          }
        } else {
          // Not a timeout or non-interactive - return error
          verificationResult = {
            success: false,
            message: `Verification error: ${errorMessage}`,
            errorDetails: {
              errorType: 'CONTRACT_ERROR',
              networkName: tokenMetadata.network
            }
          };
          break;
        }
      }
    }

    // Display results based on verification outcome
    if (verificationResult.success && verificationResult.verificationDetails) {
      const d = verificationResult.verificationDetails;
      const meta = verificationResult.tokenMetadata as { contractVersion?: string } | undefined;
      // Stamp type and summary
      console.log('\n🔐 Tokenization (NFT) Verification:');
      console.log(' - Status: ✅ VERIFIED');
      console.log(' - Stamp type: NZIP-NFT (tokenized archive)');
      if (d.contractAddress) {
        console.log(` - Contract: ${d.contractAddress}`);
      }
      if (meta?.contractVersion) {
        console.log(` - Contract version: ${meta.contractVersion}`);
      }
      if (d.network) {
        console.log(` - Network: ${d.network}`);
      }
      if (d.tokenId) {
        console.log(` - Token ID: ${d.tokenId}`);
      }
      if (d.merkleRoot && d.calculatedMerkleRoot) {
        const rootsMatch = d.merkleRoot === d.calculatedMerkleRoot;
        console.log(` - Merkle root: ${d.merkleRoot}`);
        console.log(`   ${rootsMatch ? '✓' : '✗'} Contract Merkle Root ${rootsMatch ? 'matches' : 'does not match'} calculated Merkle Root`);
      }
      if (d.mintDate) {
        console.log(` - Minted: ${d.mintDate}`);
      }
      console.log(`✅ ${verificationResult.message}`);
      console.log(`The archive, tokenized as NFT #${d.tokenId} on the ${d.network}, was minted on ${d.mintDate}.`);
      
      if (options.verbose && d.declaredMerkleRoot) {
        console.log(`  Declared Merkle Root: ${d.declaredMerkleRoot}`);
      }
    } else {
      // Red X for failed verification
      console.log(`❌ ${verificationResult.message}`);
      
      // Always show Merkle root details for MERKLE_ERROR type
      if (verificationResult.errorDetails?.errorType === 'MERKLE_ERROR') {
        if (extractionResult) extractionResult.proofMismatch = true;
        const errorDetails = verificationResult.errorDetails;
        console.log(`\n📊 Merkle Root Comparison:`);
        if (errorDetails.calculatedMerkleRoot) {
          console.log(`   Calculated Merkle Root: ${errorDetails.calculatedMerkleRoot}`);
        }
        if (errorDetails.onChainMerkleRoot) {
          console.log(`   On-Chain Merkle Root:   ${errorDetails.onChainMerkleRoot}`);
        }
        if (errorDetails.calculatedMerkleRoot && errorDetails.onChainMerkleRoot) {
          const match = errorDetails.calculatedMerkleRoot.toLowerCase() === errorDetails.onChainMerkleRoot.toLowerCase();
          console.log(`   Match: ${match ? '✓' : '✗'}`);
        }
      }
      
      if (options.verbose && verificationResult.errorDetails) {
        const errorDetails = verificationResult.errorDetails;
        console.log(`\n  Error Type: ${errorDetails.errorType}`);
        if (errorDetails.networkName) console.log(`  Network: ${errorDetails.networkName}`);
        if (errorDetails.rpcUrl) console.log(`  RPC URL: ${errorDetails.rpcUrl}`);
        if (errorDetails.contractAddress) console.log(`  Contract: ${errorDetails.contractAddress}`);
        if (errorDetails.tokenId) console.log(`  Token ID: ${errorDetails.tokenId}`);
        if (errorDetails.merkleRoot && errorDetails.errorType !== 'MERKLE_ERROR') {
          // Only show this if we haven't already shown the detailed comparison above
          console.log(`  Merkle Root: ${errorDetails.merkleRoot}`);
        }
      }
    }
    } // End of token verification if statement

    // Check for OpenTimestamp verification and upgrade
    await verifyAndUpgradeOts(zip, archiveName, options);

    // Check for Token Service verification
    await verifyTokenServiceTimestamp(zip, archiveName, options, extractionResult);

  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.log(`✗ Tokenization verification failed: ${msg}`);
  }
}

/**
 * Verify OpenTimestamp and prompt for upgrade if available
 */
async function verifyAndUpgradeOts(zip: ZipkitNode, archiveName: string, options: UnzipOptions): Promise<void> {
  try {
    const entries = await getDirectory(zip, false);
    const otsEntry = entries.find((e: any) =>
      entryFilenameEquals(e.filename, TS_SUBMIT_OTS, TIMESTAMP_OTS)
    );
    if (!otsEntry) {
      return;
    }
    if (options.skipBlockchain) {
      console.log('OpenTimestamps verification skipped by user request');
      return;
    }

    // Unified `neozip extract` does not perform OTS; point users at deprecated neounzip.
    if (!otsAllowLegacyPath) {
      console.log('\n🕐 OpenTimestamps:');
      console.log(' - Found sidecar: ' + (otsEntry.filename || 'META-INF/*.OTS'));
      console.log(' - `neozip extract` does not verify OpenTimestamps.');
      console.log(' - Use deprecated `neounzip` for OTS recognition, or re-stamp with Token Service (`neozip -ts`).');
      return;
    }

    console.log('\n🕐 OpenTimestamps Verification:');
    console.log(' - Status: ⚠️  UNAVAILABLE');
    console.log(' - Info: OpenTimestamps verify/upgrade APIs were removed with neozip-blockchain ≥1.6.');
    console.log(' - Found sidecar: ' + (otsEntry.filename || 'META-INF/*.OTS'));
    console.log(' - Migration: re-stamp with Token Service (`neozip -ts`).');
    if (options.otsAutoUpgrade || options.otsSkipUpgrade) {
      console.log(' - Note: --ots-auto-upgrade / --ots-skip-upgrade are no-ops since NeoZip CLI 1.95.');
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.log('\n🕐 OpenTimestamps Verification:');
    console.log(' - Status: ❌ ERROR');
    console.log(` - Error: ${errorMessage}`);
  }
}


/**
 * Print how to renew an expired Token Service access token (neozip connect refresh).
 */
function printAccessTokenRefreshHint(prefix = ' - '): void {
  const email = getActiveConnection()?.email ?? null;
  const lines = formatTokenReauthGuidance(email).split('\n');
  for (const line of lines) {
    console.log(line ? `${prefix}${line}` : '');
  }
}

function looksLikeTokenServiceAuthFailure(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes('401') ||
    m.includes('403') ||
    m.includes('unauthorized') ||
    m.includes('forbidden') ||
    m.includes('access token') ||
    m.includes('token expired') ||
    m.includes('jwt expired') ||
    m.includes('invalid token') ||
    m.includes('authentication')
  );
}

/**
 * Verify Token Service timestamp if present
 * Uses our extraction logic (extractEntry/extractToFile) for compatibility with file-based ZIPs
 * When batch is confirmed but archive has TS-SUBMIT.NZIP, offers upgrade (prompt/auto/skip)
 */
async function verifyTokenServiceTimestamp(
  zip: ZipkitNode,
  archiveName: string,
  options: UnzipOptions,
  extractionResult?: { merkleRoot: string | null; allFilesValid: boolean; failedFiles: string[] }
): Promise<void> {
  try {
    if (options.skipBlockchain) {
      return;
    }

    const entries = await getDirectory(zip, false);
    const tokenServiceEntry = entries.find(
      (e: any) =>
        entryFilenameEquals(e.filename, TS_SUBMIT_NZIP, TIMESTAMP_NZIP)
    );
    if (!tokenServiceEntry) {
      return;
    }

    // Extract timestamp metadata using our extraction (works for both buffer and file-based)
    let timestampData: { digest?: string; batchId?: string; chainId?: number; serverUrl?: string } | null = null;
    const bufferBased = isBufferBased(zip);
    const fileBased = isFileBased(zip);

    if (bufferBased) {
      const buf = await extractEntry(zip, tokenServiceEntry, true);
      if (buf) {
        try {
          timestampData = JSON.parse(buf.toString('utf-8'));
        } catch {
          timestampData = null;
        }
      }
    } else if (fileBased) {
      const tmpPath = path.join(
        require('os').tmpdir(),
        `neounzip-token-service-${Date.now()}-${(tokenServiceEntry.filename || 'meta').replace(/[^a-zA-Z0-9]/g, '_')}`
      );
      try {
        await zip.extractToFile(tokenServiceEntry, tmpPath, { skipHashCheck: true });
        const buf = fs.readFileSync(tmpPath);
        timestampData = JSON.parse(buf.toString('utf-8'));
      } catch {
        timestampData = null;
      } finally {
        if (fs.existsSync(tmpPath)) {
          try {
            fs.unlinkSync(tmpPath);
          } catch {
            /* ignore */
          }
        }
      }
    }

    if (!timestampData || !timestampData.digest) {
      console.log('\n🔗 Token Service Verification:');
      console.log(' - Status: ❌ ERROR');
      console.log(' - Error: Failed to extract timestamp metadata');
      return;
    }

    if (isDeprecatedZipstampServerUrl(timestampData.serverUrl)) {
      console.log('\n🔗 Token Service Verification:');
      console.log(' - Status: ❌ DEPRECATED');
      for (const line of formatDeprecatedZipstampMessage(timestampData.serverUrl!).split('\n')) {
        console.log(` - ${line}`);
      }
      return;
    }

    // Best-effort silent renew before verify (same as -ts); if it still fails, show refresh tips.
    await ensureFreshTokenServiceToken({
      tokenServiceUrl: resolveVerifyServerUrl(timestampData.serverUrl),
    });
    const tokenExpired = isAccessTokenExpired(readActiveConnectionSecrets());

    const merkleRoot =
      extractionResult?.merkleRoot ??
      (await computeContentMerkleRootV1(zip, archiveName));
    if (!merkleRoot) {
      console.log('\n🔗 Token Service Verification:');
      console.log(' - Status: ❌ ERROR');
      console.log(' - Error: Merkle root not found in ZIP file');
      return;
    }

    // APPNOTE §6.4: bind timestamp digest via v1 root (preferred) or legacy v0
    let rootForVerify = merkleRoot;
    if (timestampData.digest.toLowerCase() !== merkleRoot.toLowerCase()) {
      const match = await matchDeclaredMerkleRoot(zip, timestampData.digest, archiveName);
      if (!match) {
        console.log('\n🔗 Token Service Verification:');
        console.log(' - Status: ❌ ERROR');
        console.log(' - Error: Timestamp digest does not match ZIP merkle root (v1/v0)');
        return;
      }
      if (match.security === 'legacy') {
        warnLegacyMerkleAlgorithm('Token Service verify');
      }
      rootForVerify = match.root;
    }

    // Use verifyDigest directly - pass undefined for chainId when 0/invalid (server may reject chainId 0)
    const chainId = timestampData.chainId && timestampData.chainId > 0 ? timestampData.chainId : undefined;
    const batchId = timestampData.batchId || undefined;
    const response = await verifyDigest(rootForVerify, chainId, batchId, undefined, {
      debug: options.debug ?? false,
      serverUrl: resolveVerifyServerUrl(timestampData.serverUrl),
    });

    const res = response.success
      ? response.verified
        ? {
            status: 'valid' as const,
            transactionHash: response.transactionHash,
            blockNumber: response.blockNumber,
            timestamp: response.timestamp,
            network: response.network,
            contractAddress: response.contractAddress,
            chainId: response.chainId,
          }
        : { status: 'pending' as const, message: 'Timestamp is pending confirmation' }
      : { status: 'error' as const, message: response.error || 'Verification failed' };

    console.log('\n🔗 Token Service Verification:');
    if (tokenExpired) {
      console.log(' - Access token: EXPIRED');
      printAccessTokenRefreshHint();
      console.log('');
    }

    if (res.status === 'valid') {
      console.log(' - Status: ✅ VERIFIED');
      console.log(' - Stamp type: Token Service (blockchain timestamp)');
      if (res.network) {
        console.log(` - Network: ${res.network}`);
      }
      if (res.contractAddress) {
        console.log(` - Contract: ${res.contractAddress}`);
      }
      if (res.transactionHash) {
        console.log(` - Transaction: ${res.transactionHash}`);
      }
      if (res.blockNumber !== undefined) {
        console.log(` - Block: ${res.blockNumber}`);
      }
      if (res.timestamp !== undefined && res.timestamp != null) {
        const blockDate = new Date(res.timestamp * 1000);
        const mintedStr = blockDate.toLocaleString(undefined, {
          month: '2-digit',
          day: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        });
        console.log(` - Block timestamp (minted): ${mintedStr}`);
      }
      // Offer upgrade when archive has TS-SUBMIT.NZIP but batch is confirmed
      const hasPendingMetadata = entryFilenameEquals(tokenServiceEntry.filename, TS_SUBMIT_NZIP);
      if (hasPendingMetadata) {
        let doUpgrade = false;
        if (options.tokenServiceSkipUpgrade) {
          doUpgrade = false;
          console.log(' - Upgrade: Skipped (--token-service-skip-upgrade)');
        } else if (options.tokenServiceAutoUpgrade) {
          doUpgrade = true;
          console.log(' - Upgrade: Automatically applying (--token-service-auto-upgrade)');
        } else {
          doUpgrade = await promptForTokenServiceUpgrade(archiveName);
        }
        if (doUpgrade) {
          await performTokenServiceUpgrade(archiveName);
        } else if (!options.tokenServiceSkipUpgrade && !options.tokenServiceAutoUpgrade) {
          console.log(' - Note: Run "neozip upgrade <archive>" to upgrade when ready');
        }
      }
      return;
    }

    if (res.status === 'pending') {
      console.log(' - Status: ⏳ PENDING (batch not yet confirmed on blockchain)');
      if (res.message) {
        console.log(` - Info: ${res.message}`);
      }
      console.log(' - Note: Run "neozip upgrade <archive>" to upgrade when confirmed');
      return;
    }

    if (res.status === 'error') {
      console.log(' - Status: ❌ ERROR');
      if (res.message) {
        console.log(` - Error: ${res.message}`);
      }
      if (
        !tokenExpired &&
        (looksLikeTokenServiceAuthFailure(res.message || '') ||
          isAccessTokenExpired(readActiveConnectionSecrets()))
      ) {
        console.log('');
        printAccessTokenRefreshHint();
      }
      return;
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.log('\n🔗 Token Service Verification:');
    if (errorMessage.includes('ESOCKETTIMEDOUT') || errorMessage.includes('ECONNRESET') ||
        errorMessage.includes('ENOTFOUND') || errorMessage.includes('ECONNREFUSED') ||
        errorMessage.includes('timeout') || errorMessage.includes('network')) {
      console.log(' - Status: 📡 COMMUNICATION ERROR (unable to contact Token Service)');
      console.log(` - Error: ${errorMessage}`);
    } else {
      console.log(' - Status: ❌ ERROR during verification');
      console.log(` - Error: ${errorMessage}`);
    }
    if (
      isAccessTokenExpired(readActiveConnectionSecrets()) ||
      looksLikeTokenServiceAuthFailure(errorMessage)
    ) {
      console.log('');
      printAccessTokenRefreshHint();
    }
  }
}

/**
 * Parse command line arguments
 */
function unzipParamsToOptions(params: Record<string, unknown>): Partial<UnzipOptions> {
  const allowed: Array<keyof UnzipOptions> = [
    'test', 'skipBlockchain', 'verbose', 'quiet', 'overwrite', 'testOnly', 'bufferSize',
    'password', 'debug', 'showFiles', 'encryptionMethod', 'exclude', 'include', 'junkPaths',
    'never', 'exdir', 'preservePerms', 'symlinks', 'hardLinks', 'listOnly', 'freshenOnly',
    'updateOnly', 'commentOnly', 'otsAutoUpgrade', 'otsSkipUpgrade', 'tokenServiceAutoUpgrade',
    'tokenServiceSkipUpgrade', 'inMemory', 'nonInteractive', 'preVerify', 'dryRun',
  ];
  const out: Partial<UnzipOptions> = {};
  for (const key of allowed) {
    if (key in params) {
      (out as Record<string, unknown>)[key] = params[key];
    }
  }
  return out;
}

function parseArgs(
  args: string[],
  seed?: { archive?: string; destination?: string; filePatterns?: string[]; options?: Partial<UnzipOptions> }
): { archives: string[]; archive: string; destination: string; options: UnzipOptions; filePatterns: string[] } {
  const options: UnzipOptions = {
    dest: '.',
    test: false,
    skipBlockchain: false,
    verbose: false,
    quiet: false,
    overwrite: false,
    testOnly: false,
    bufferSize: 512 * 1024, // 512KB default (optimal for modern systems)
    enableProgress: true,
    junkPaths: false,
    never: false,
    // Seed from agent --params/--json first; explicit CLI flags below override.
    ...(seed?.options ?? {}),
  };

  let archive = seed?.archive ?? '';
  let destination = seed?.destination ?? '.';
  let filePatterns: string[] = seed?.filePatterns ? [...seed.filePatterns] : [];
  const extraPositionals: string[] = [];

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
        console.log(`NeoUnZip Version: ${APP_VERSION} (${APP_RELEASE_DATE})`);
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
      case '-o':
      case '--overwrite':
        options.overwrite = true;
        break;
      case '-f':
        options.freshenOnly = true;
        break;
      case '-u':
        options.updateOnly = true;
        break;
      case '-z':
        options.commentOnly = true;
        break;
      case '-t':
      case '--test':
        if (options.preVerify) {
          console.error('Error: -t/--test and -T/--pre-verify cannot be used together');
          exitUnzip(UNZIP_EXIT_CODES.INVALID_OPTIONS);
        }
        options.testOnly = true;
        break;
      case '-T':
      case '--pre-verify':
        if (options.testOnly) {
          console.error('Error: -t/--test and -T/--pre-verify cannot be used together');
          exitUnzip(UNZIP_EXIT_CODES.INVALID_OPTIONS);
        }
        options.preVerify = true;
        break;
      case '-l':
      case '--list':
        options.listOnly = true;
        break;
      case '--skip-blockchain':
        options.skipBlockchain = true;
        break;
      case '--buffer-size':
        const bufferSize = parseInt(args[++i], 10);
        if (isNaN(bufferSize) || bufferSize < 1024) {
          console.error('Error: Buffer size must be at least 1024 bytes');
          exitUnzip(UNZIP_EXIT_CODES.INVALID_OPTIONS);
        }
        options.bufferSize = bufferSize;
        break;
      case '--no-progress':
        options.enableProgress = false;
        break;
      case '--progress':
        options.progress = true;
        options.enableProgress = true;
        break;
      case '--debug':
        options.debug = true;
        break;
      case '-sf':
      case '--show-files':
        options.showFiles = true;
        break;
      case '-p':
        options.pipeToStdout = true;
        break;
      case '-P':
      case '--password':
        if (i + 1 < args.length && !args[i + 1].startsWith('-')) {
          // Password provided directly
          options.password = args[++i];
        } else {
          // No password provided, will prompt later
          options.askPassword = true;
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
      case '-j':
      case '--junk-paths':
        options.junkPaths = true;
        break;
      case '-n':
      case '--never':
        options.never = true;
        break;
      case '-d':
      case '--exdir':
        options.exdir = args[++i];
        if (!options.exdir) {
          console.error('Error: --exdir requires a directory path');
          exitUnzip(UNZIP_EXIT_CODES.INVALID_OPTIONS);
        }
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
      case '--ots-auto-upgrade':
        options.otsAutoUpgrade = true;
        break;
      case '--ots-skip-upgrade':
        options.otsSkipUpgrade = true;
        break;
      case '--token-service-auto-upgrade':
        options.tokenServiceAutoUpgrade = true;
        break;
      case '--token-service-skip-upgrade':
        options.tokenServiceSkipUpgrade = true;
        break;
      case '--in-memory':
        console.warn('Warning: --in-memory is deprecated and ignored; neounzip always uses file/chunked streaming.');
        break;
      case '--non-interactive':
        options.nonInteractive = true;
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      default:
        if (arg.startsWith('-')) {
          console.error(`Error: Unknown option ${arg}`);
          showHelp();
          exitUnzip(UNZIP_EXIT_CODES.INVALID_OPTIONS);
        } else if (!archive) {
          archive = arg;
        } else {
          // Defer classification until options are fully known (test vs extract).
          extraPositionals.push(arg);
        }
        break;
    }
  }

  // -t / -l / -z do not take a destination: every positional is an archive
  // (InfoZip-compatible: `neounzip -t *.nzip` tests all matched files).
  //
  // Extract mode (InfoZip: `unzip '*.zip' -d out`):
  //   - with -d/--exdir: all archive-like positionals are archives
  //   - with trailing destination dir: `neounzip *.nzip outdir` extracts all into outdir
  //   - shell-expanded `*.nzip` alone: extract each archive into the current directory
  const multiArchiveMode =
    !!options.testOnly || !!options.listOnly || !!options.commentOnly;

  const isArchiveFilename = (p: string): boolean => /\.(zip|nzip)$/i.test(p);
  const looksLikeDestinationDir = (p: string): boolean => {
    if (options.exdir) return false;
    try {
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) return true;
    } catch {
      /* ignore */
    }
    // Non-archive path (e.g. old-zips/output) — treat as extraction directory
    return !isArchiveFilename(p);
  };

  let archives: string[];
  if (multiArchiveMode) {
    archives = archive ? [archive, ...extraPositionals] : [...extraPositionals];
    destination = '.';
  } else {
    const allPos = archive ? [archive, ...extraPositionals] : [...extraPositionals];

    if (options.exdir) {
      // unzip -d out a.zip b.zip  →  both are archives
      archives = allPos.filter((p) => isArchiveFilename(p));
      const patterns = allPos.filter((p) => !isArchiveFilename(p));
      filePatterns = [...filePatterns, ...patterns];
      if (archives.length === 0 && allPos.length > 0) {
        archives = [allPos[0]!];
        filePatterns = [...filePatterns, ...allPos.slice(1)];
      }
      destination = options.exdir;
    } else if (
      !options.pipeToStdout &&
      allPos.length >= 2 &&
      looksLikeDestinationDir(allPos[allPos.length - 1]!)
    ) {
      // neounzip *.nzip old-zips/output  →  last is destination, prior archives are archives
      const dest = allPos[allPos.length - 1]!;
      const before = allPos.slice(0, -1);
      const archivePaths = before.filter((p) => isArchiveFilename(p));
      const patterns = before.filter((p) => !isArchiveFilename(p));
      if (archivePaths.length >= 1) {
        archives = archivePaths;
        destination = dest;
        filePatterns = [...filePatterns, ...patterns];
      } else {
        // Classic: first archive, second destination, rest patterns
        archives = [before[0]!];
        destination = dest;
        filePatterns = [...filePatterns, ...before.slice(1), ...patterns];
      }
    } else if (allPos.length >= 2 && allPos.every((p) => isArchiveFilename(p))) {
      // Shell-expanded `neounzip *.nzip` with no destination → extract each into cwd
      archives = allPos;
      destination = '.';
    } else if (extraPositionals.length > 0) {
      if (destination === '.' && !options.pipeToStdout) {
        destination = extraPositionals[0]!;
        filePatterns = [...filePatterns, ...extraPositionals.slice(1)];
      } else {
        filePatterns = [...filePatterns, ...extraPositionals];
      }
      archives = archive ? [archive] : [];
    } else {
      archives = archive ? [archive] : [];
    }
  }

  if (archives.length === 0) {
    console.error('Error: Archive name is required');
    showHelp();
    exitUnzip(UNZIP_EXIT_CODES.INVALID_OPTIONS);
  }

  for (const pathToCheck of archives) {
    if (!fs.existsSync(pathToCheck)) {
      console.error(`Error: Archive not found: ${pathToCheck}`);
      exitUnzip(UNZIP_EXIT_CODES.FILES_NOT_FOUND);
    }
    const stats = fs.statSync(pathToCheck);
    if (!stats.isFile()) {
      console.error(`Error: Archive path is not a file: ${pathToCheck}`);
      exitUnzip(UNZIP_EXIT_CODES.FILES_NOT_FOUND);
    }
  }

  return { archives, archive: archives[0]!, destination, options, filePatterns };
}

/**
 * Show help information
 */
function showHelp(): void {
  if (isJsonOutput()) return;
  console.log(`
NeoUnZip Version: ${APP_VERSION} (${APP_RELEASE_DATE})

Usage: neounzip [options] <archive> [destination]
       neounzip [options] <archive> [archive...] <destination>
       neounzip -d <dir> [options] <archive> [archive...]
       neounzip -t|-l|-z [options] <archive> [archive...]

Options:
  -h, --help             Show this help message
  -V, --version          Show version information
  -v, --verbose          Verbose output
  -q, --quiet            Suppress output
  -o, --overwrite        Overwrite existing files when extracting
  -f                     Freshen existing files, create none
  -u                     Update files, create if necessary
  -t, --test             Test compressed data without extracting
  -T, --pre-verify       Pre-verify integrity and blockchain before extraction (abort on failure)
  -z                     Display archive comment only
  -l, --list             List archive contents without extracting
  -p                     Extract files to pipe (stdout), no messages
      --skip-blockchain  Skip all blockchain verification (token and OTS)
      --non-interactive  Skip interactive prompts (exit on timeout)
      --buffer-size <bytes> Buffer size for streaming (default: 65536)
      --no-progress      Disable progress reporting
      --progress         Enable enhanced progress reporting
      --debug            Enable debug output
  -sf, --show-files      Show files as they are extracted
  -P, --password [pwd]   Password for encrypted files (AES-256 and PKZIP supported)
  -x, --exclude <pattern> Exclude files matching pattern (can be used multiple times)
  -i, --include <pattern> Include only files matching pattern (can be used multiple times)
  -j, --junk-paths       Extract files without directory structure (flatten to destination)
  -n, --never            Never overwrite existing files when extracting
  -d, --exdir <dir>      Extract files to specified directory
  -X, --preserve-perms   Restore file permissions and ownership (UID/GID)
  -y, --symlinks         Restore symbolic links as links (don't follow them)
  -H, --hard-links       Restore hard links efficiently (recreate link relationships)
      --ots-auto-upgrade Deprecated no-op (OTS upgrade APIs removed; neozip-blockchain ≥1.6)
      --ots-skip-upgrade Deprecated no-op (OTS upgrade APIs removed; neozip-blockchain ≥1.6)
      --token-service-auto-upgrade Automatically upgrade Token Service timestamps when confirmed
      --token-service-skip-upgrade Skip Token Service timestamp upgrades (no prompt)
      --in-memory        Deprecated no-op (always file/chunked streaming)
      --dry-run          Show the extraction plan without writing any files
      --format <fmt>     Output format: text (default) or json (machine-readable)
      --params <json>    Provide options as a JSON object (agent input; '-' = stdin)
      --json <json>      Provide payload {archive, exdir, filePatterns} as JSON ('-' = stdin)

Arguments:
  <archive>        ZIP file to extract or test (multiple .zip/.nzip paths allowed)
  [destination]    Output directory for extraction (default: current directory).
                   With multiple archives: trailing directory, or use -d/--exdir.

Examples:
  neounzip tests/output/sample.nzip tests/extracted
  neounzip -t tests/output/sample.nzip
  neounzip -t --skip-blockchain old-zips/*.nzip
  neounzip old-zips/*.nzip old-zips/output
  neounzip -d old-zips/output old-zips/*.nzip
  neounzip -l tests/output/sample.nzip
`);
}

/**
 * Show extended help information (equivalent to InfoZip's -h2)
 */
function showExtendedHelp(): void {
  if (isJsonOutput()) return;
  console.log('Extended Help for NeoUnzip');
  console.log('');
  console.log('NeoUnzip is a next-generation ZIP extraction utility that builds upon the strengths');
  console.log('of the ZIP format while incorporating blockchain verification and modern features.');
  console.log('');
  console.log('Basic command line:');
  console.log('  neounzip [options] archive [destination]');
  console.log('');
  console.log('Some examples:');
  console.log('  Extract all files to current directory:          neounzip archive.nzip');
  console.log('  Extract to specific directory:                   neounzip archive.nzip ./extracted');
  console.log('  Extract specific files:                          neounzip archive.nzip file1.txt file2.txt');
  console.log('  Test archive integrity:                          neounzip -t archive.nzip');
  console.log('  Test multiple archives:                          neounzip -t archives/*.nzip');
  console.log('  Extract multiple archives to a directory:        neounzip archives/*.nzip ./out');
  console.log('  Same with -d (InfoZip style):                    neounzip -d ./out archives/*.nzip');
  console.log('');
  console.log('Basic modes:');
  console.log('  -t        test archive integrity (no extraction)');
  console.log('  -T        pre-verify integrity and blockchain before extraction (abort on failure)');
  console.log('  -l        list archive contents (no extraction)');
  console.log('  -v        verbose listing with details');
  console.log('  -j        junk directory names (extract to flat structure)');
  console.log('');
  console.log('Basic options:');
  console.log('  -q        quiet operation');
  console.log('  -v        verbose operation');
  console.log('  -o        overwrite files without prompting');
  console.log('  -n        never overwrite existing files');
  console.log('  -j        junk directory names (extract to flat structure)');
  console.log('  -x        exclude files matching patterns');
  console.log('  -i        include only files matching patterns');
  console.log('');
  console.log('Syntax:');
  console.log('  The full command line syntax is:');
  console.log('');
  console.log('    neounzip [options] archive [destination] [file_patterns...]');
  console.log('');
  console.log('  Archive is the ZIP file to extract from');
  console.log('  Destination is the directory to extract to (default: current directory)');
  console.log('  File patterns specify which files to extract (default: all files)');
  console.log('');
  console.log('Options and Values:');
  console.log('  For short options that take values, use -ovalue or -o value or -o=value');
  console.log('  For long option values, use either --longoption=value or --longoption value');
  console.log('  For example:');
  console.log('    neounzip --password=mypass --exclude "*.tmp" archive.nzip ./extracted');
  console.log('');
  console.log('File Patterns:');
  console.log('  NeoUnzip supports the following patterns:');
  console.log('    ?       matches any single character');
  console.log('    *       matches any number of characters, including zero');
  console.log('    [list]  matches char in list (regex), can do range [a-f], all but [!bf]');
  console.log('  Examples:');
  console.log('    neounzip archive.nzip "*.txt"           # Extract only .txt files');
  console.log('    neounzip archive.nzip "test[0-9].*"     # Extract test0.txt, test1.txt, etc.');
  console.log('');
  console.log('Include and Exclude:');
  console.log('  -i pattern pattern ...   include only files that match a pattern');
  console.log('  -x pattern pattern ...   exclude files that match a pattern');
  console.log('  Patterns are paths with optional wildcards and match paths as stored in');
  console.log('  archive. Exclude and include lists end at next option or end of line.');
  console.log('');
  console.log('End Of Line Translation (text files only):');
  console.log('  -a        auto-convert text files (convert line endings)');
  console.log('  -aa       convert all files (including binary)');
  console.log('  -j        junk directory names (extract to flat structure)');
  console.log('  If first buffer read from file contains binary the translation is skipped');
  console.log('');
  console.log('File Handling:');
  console.log('  -o        overwrite files without prompting');
  console.log('  -n        never overwrite existing files');
  console.log('  -f        freshen existing files (extract only if newer)');
  console.log('  -u        update existing files (extract if newer or missing)');
  console.log('');
  console.log('Symbolic Links and Hard Links:');
  console.log('  -y        restore symbolic links (don\'t follow them)');
  console.log('  -H        restore hard links efficiently');
  console.log('');
  console.log('File Permissions:');
  console.log('  -X        restore file permissions and ownership (UID/GID)');
  console.log('  -P        restore file permissions only (not ownership)');
  console.log('');
  console.log('Encryption:');
  console.log('  --password <pass>  use password for encrypted archives');
  console.log('  --pkzip-decrypt    use legacy PKZip 2.0 decryption');
  console.log('');
  console.log('Blockchain Features:');
  console.log('  --skip-blockchain  disable blockchain verification');
  console.log('  --non-interactive  skip interactive prompts (exit on timeout)');
  console.log('  --network <net>    specify blockchain network (base-sepolia, ethereum, etc.)');
  console.log('  --wallet <addr>    specify wallet address for verification');
  console.log('');
  console.log('Testing and Listing:');
  console.log('  -t        test archive integrity (no extraction)');
  console.log('  -T        pre-verify integrity and blockchain before extraction (abort on failure)');
  console.log('  -l        list archive contents (no extraction)');
  console.log('  -v        verbose listing with details');
  console.log('  --json    output in JSON format');
  console.log('  --debug   show debug information');
  console.log('');
  console.log('Progress and Verbosity:');
  console.log('  -v        verbose operation');
  console.log('  -q        quiet operation');
  console.log('  --progress show progress bar');
  console.log('  --debug   show debug information');
  console.log('');
  console.log('More option highlights:');
  console.log('  --buffer-size <size>  set extraction buffer size');
  console.log('  --show-files          show files to be extracted and exit');
  console.log('  --dry-run             show what would be extracted without actually extracting');
  console.log('');
  console.log('For more information, visit: https://github.com/NeoWareInc/neozip');
  console.log('For detailed API documentation, see: https://docs.neoware.io/neozip');
}

/**
 * Main execution function
 */
async function main(): Promise<void> {
  // Declare variables outside try block for cleanup in catch
  let zip: ZipkitNode | null = null;
  let options: UnzipOptions | null = null;
  
  try {
    bootstrapConnectionContext();

    // Parse command line arguments
    const args = process.argv.slice(2);

    // Resolve machine-readable output mode early so error exits are structured.
    setOutputFormat(detectOutputFormat(args));

    // Extract agent input (--params/--json) and strip --format, then parse.
    const agent = extractAgentInput(stripFormatFlag(args));
    const seed: { archive?: string; destination?: string; filePatterns?: string[]; options?: Partial<UnzipOptions> } = {};
    if (agent.params) seed.options = unzipParamsToOptions(agent.params);
    if (agent.payload) {
      if (typeof agent.payload.archive === 'string') seed.archive = agent.payload.archive;
      if (typeof agent.payload.destination === 'string') seed.destination = agent.payload.destination;
      if (typeof agent.payload.exdir === 'string') {
        seed.options = { ...(seed.options ?? {}), exdir: agent.payload.exdir };
      }
      if (Array.isArray(agent.payload.filePatterns)) {
        seed.filePatterns = agent.payload.filePatterns.map(String);
      }
    }

    const parsed = parseArgs(agent.argv, seed);
    const { archives, destination, filePatterns } = parsed;
    options = parsed.options;

    // In JSON mode, suppress decorative human logs so stdout stays pure JSON.
    if (isJsonOutput()) {
      options.quiet = true;
    }

    // Use exdir option if provided, otherwise use destination
    const extractDestination = options.exdir || destination;

    // Input hardening: reject control characters in the extraction directory.
    try {
      validateSafeOutputDir(extractDestination, 'Extraction directory');
    } catch (err) {
      if (err instanceof ValidationError) {
        exitUnzip(UNZIP_EXIT_CODES.INVALID_OPTIONS, `Error: ${err.message}`);
      }
      throw err;
    }

    const multiArchive = archives.length > 1;
    const jsonResults: Array<Record<string, unknown>> = [];
    let worstExit: number = UNZIP_EXIT_CODES.SUCCESS;

    if (!options.pipeToStdout && !options.commentOnly && multiArchive) {
      log(`🚀 NEOUNZIP v${APP_VERSION} (${APP_RELEASE_DATE})`, options);
      log(`📦 Processing ${archives.length} archives...`, options);
      if (!options.testOnly && !options.listOnly) {
        log(`📁 Destination: ${extractDestination}`, options);
      }
    }

    for (let archiveIndex = 0; archiveIndex < archives.length; archiveIndex++) {
      const archive = archives[archiveIndex]!;

      // Close previous file handle before loading the next archive
      if (zip && !options.inMemory && isFileBased(zip)) {
        try {
          await zip.closeFile();
        } catch {
          /* ignore */
        }
      }
      zip = null;

      if (multiArchive && !options.pipeToStdout && !options.commentOnly) {
        log(`\n======== [${archiveIndex + 1}/${archives.length}] ${archive} ========`, options);
      }

    // Load the ZIP file
    zip = new ZipkitNode();
    
    // Always file-based load (chunked streaming; --in-memory is a no-op)
    zip = new ZipkitNode();
    await zip.loadZipFile(archive);

    // Archives with zstd entries need Node zlib ZSTD APIs
    const loadedEntries = zip.getDirectory();
    const hasZstd = loadedEntries.some((e: any) => {
      const method =
        e.cmpMethod === 99 && e.realCmpMethod >= 0 ? e.realCmpMethod : e.cmpMethod;
      return method === 93;
    });
    if (hasZstd) {
      try {
        assertNativeZstdForCompression('zstd');
      } catch (e) {
        logError(`❌ ${e instanceof Error ? e.message : String(e)}`);
        exitUnzip(UNZIP_EXIT_CODES.INVALID_OPTIONS);
      }
    }

    // Handle password prompting for decryption
    if (options.askPassword) {
      log('🔐 Encrypted archive detected - password required', options);
      options.password = await promptPassword('Enter password: ');
      if (!options.password) {
        logError('❌ Password is required for decryption');
        exitUnzip(UNZIP_EXIT_CODES.BAD_PASSWORD);
      }
      log('✅ Password set for decryption', options);
    }

    // Display streaming information (suppress in pipe and comment modes)
    if (!options.pipeToStdout && !options.commentOnly) {
      if (options.testOnly) {
        // unzip -t style header: no banner, just the archive name.
        log(`Archive:  ${archive}`, options);
      } else {
        if (!multiArchive) {
          log(`🚀 NEOUNZIP v${APP_VERSION} (${APP_RELEASE_DATE})`, options);
        }
        log(`📦 Archive: ${archive}`, options);
      }
      if (!options.testOnly && !options.listOnly && !multiArchive) {
        log(`📁 Destination: ${extractDestination}`, options);
      }

      const allEntries = zip.getDirectory();
      const hasEncrypted = allEntries.some((e: any) => e.isEncrypted);
      if (hasEncrypted) {
        const hasAes = allEntries.some((e: any) => e.isEncrypted && e.aesVersion > 0);
        const encLabel = hasAes ? 'AES-256' : 'PKZIP';
        log(`🔐 Encryption: ${encLabel}`, options);
      }

      if (options.debug) {
        // Set global Logger level to 'debug' for debug output
        // Note: Individual class logging is controlled by their loggingEnabled static property
        Logger.setLevel('debug');
        
        logDebug('Debug mode enabled', options);
        logDebug(`Command line arguments: ${process.argv.join(' ')}`, options);
        logDebug(`Working directory: ${process.cwd()}`, options);
        logDebug(`Node.js version: ${process.version}`, options);
        logDebug(`Platform: ${process.platform} ${process.arch}`, options);
        logDebug(`Archive file: ${archive}`, options);
        logDebug(`Extract destination: ${extractDestination}`, options);
        log('', options);
      }
    }

    // Dry-run: report the plan without extracting or writing anything.
    if (options.dryRun) {
      const dirEntries = zip.getDirectory();
      const planned = dirEntries
        .filter((e: any) => !e.isDirectory && !(typeof e.filename === 'string' && e.filename.endsWith('/')))
        .map((e: any) => ({
          entry: e.filename,
          target: zip!.prepareExtractionPath(e, extractDestination, { junkPaths: options!.junkPaths }),
          size: e.size ?? e.uncompressedSize,
        }));
      const plan = {
        command: 'neounzip',
        action: options.testOnly ? 'test' : options.listOnly ? 'list' : 'extract',
        dryRun: true,
        archive,
        destination: extractDestination,
        entryCount: planned.length,
        entries: planned,
      };
      if (isJsonOutput()) {
        emitResult(plan);
      } else {
        console.log('Dry run — no files will be written.');
        console.log(JSON.stringify(plan, null, 2));
      }
      await exitAfterFlush(UNZIP_EXIT_CODES.SUCCESS);
    }

    if (options.testOnly) {
      const testResult = await testArchive(zip, options, archive);
      // Always verify tokenization info after testing so users see results at the end
      // Pass pre-calculated merkle root to avoid double extraction (single pass)
      const proofResult: { proofMismatch?: boolean } & typeof testResult.extractionResult =
        testResult.extractionResult;
      await verifyTokenization(zip, archive, options, proofResult);
      const mismatch =
        testResult.failures === 0 && !options.skipBlockchain
          ? await findProofMismatch(zip, archive, options)
          : null;
      if (mismatch) {
        logError(`❌ Archive content does not match the Merkle root in ${mismatch.sidecar}`);
      }
      const proofMismatch = !!mismatch || !!proofResult.proofMismatch;
      const archiveExit = proofMismatch
        ? UNZIP_EXIT_CODES.TOKEN_VERIFY_MERKLE_MISMATCH
        : testResult.failures === 0
          ? UNZIP_EXIT_CODES.SUCCESS
          : UNZIP_EXIT_CODES.WARNING;
      if (archiveExit !== UNZIP_EXIT_CODES.SUCCESS) {
        worstExit = archiveExit;
      }
      if (isJsonOutput()) {
        jsonResults.push({
          command: 'neounzip',
          action: 'test',
          archive,
          failures: testResult.failures,
          passed: testResult.failures === 0 && !proofMismatch,
        });
      }
      if (!multiArchive) {
        if (isJsonOutput()) {
          emitResult(jsonResults[0]);
        }
        await exitAfterFlush(archiveExit);
      }
      continue;
    } else if (options.listOnly) {
      if (isJsonOutput()) {
        const dirEntries = zip.getDirectory();
        jsonResults.push({
          command: 'neounzip',
          action: 'list',
          archive,
          entryCount: dirEntries.length,
          entries: dirEntries.map((e: any) => ({
            name: e.filename,
            size: e.size ?? e.uncompressedSize,
            compressedSize: e.compressedSize,
            encrypted: !!e.isEncrypted,
          })),
        });
      } else {
        await listArchive(zip, archive, options);
        // Show tokenization info after listing (no pre-calculated result, will extract once)
        await verifyTokenization(zip, archive, options);
      }
      if (!multiArchive) {
        if (isJsonOutput()) {
          emitResult(jsonResults[0]);
        }
        // fall through to successful completion below
      } else {
        continue;
      }
    } else if (options.commentOnly) {
      // Comment mode - show only archive comment, no other output
      await showCommentOnly(zip, archive, options);
      if (multiArchive) {
        continue;
      }
      // Exit without showing tokenization info
      return;
    } else if (options.pipeToStdout) {
      // Pipe mode - extract to stdout, no messages, no tokenization info
      const pipeFailed = await pipeArchive(zip, options, filePatterns.length > 0 ? filePatterns : undefined);
      if (pipeFailed) {
        await flushStdio();
        exitUnzip(UNZIP_EXIT_CODES.WARNING);
      }
      // Exit without showing tokenization info
      return;
    } else {
      // Pre-verify before extraction if requested
      if (options.preVerify) {
        const preVerifyResult = await preVerifyArchive(zip, archive, options);
        
        if (!preVerifyResult.success) {
          // Determine appropriate exit code based on failure type
          if (!preVerifyResult.integrityPassed) {
            // Integrity check failed (CRC/SHA-256)
            exitUnzip(UNZIP_EXIT_CODES.WARNING, `Pre-verification failed: ${preVerifyResult.error || 'Integrity check failed'}`);
          } else if (!preVerifyResult.blockchainPassed) {
            // Blockchain verification failed
            exitUnzip(UNZIP_EXIT_CODES.ZIP_FORMAT_ERROR, `Pre-verification failed: ${preVerifyResult.error || 'Blockchain verification failed'}`);
          } else {
            // Unknown failure
            exitUnzip(UNZIP_EXIT_CODES.ZIP_FORMAT_ERROR, `Pre-verification failed: ${preVerifyResult.error || 'Unknown error'}`);
          }
        }
        
        // Pre-verification passed - proceed with extraction
        console.log('\n✅ Pre-verification passed - proceeding with extraction...\n');
      }
      
      // Zip-slip protection: validate the ACTUAL output path each entry would be
      // written to (as computed by neozipkit) and refuse any that escape the
      // target directory.
      try {
        const resolvedDest = path.resolve(extractDestination);
        const withSep = resolvedDest.endsWith(path.sep) ? resolvedDest : resolvedDest + path.sep;
        const dirEntries = zip.getDirectory();
        for (const e of dirEntries) {
          if (e.isDirectory) continue;
          const name: string = e.filename;
          if (typeof name !== 'string' || name.endsWith('/')) continue;
          const outPath = zip.prepareExtractionPath(e, extractDestination, { junkPaths: options.junkPaths });
          const resolved = path.resolve(outPath);
          if (resolved !== resolvedDest && !resolved.startsWith(withSep)) {
            throw new ValidationError(
              `Entry "${name}" escapes the extraction directory (path traversal)`
            );
          }
        }
      } catch (err) {
        if (err instanceof ValidationError) {
          exitUnzip(UNZIP_EXIT_CODES.ZIP_FORMAT_ERROR, `Error: ${err.message}`);
        }
        throw err;
      }

      // Also after --pre-verify, which does not check timestamp sidecars
      if (!options.skipBlockchain) {
        const mismatch = await findProofMismatch(zip, archive, options);
        if (mismatch) {
          const message =
            `Archive content does not match the Merkle root in ${mismatch.sidecar}; nothing was extracted. ` +
            'The archive changed after it was timestamped or tokenized. ' +
            'Use --skip-blockchain to extract it anyway.';
          if (!multiArchive) {
            exitUnzip(UNZIP_EXIT_CODES.TOKEN_VERIFY_MERKLE_MISMATCH, `Error: ${message}`);
          }
          logError(`❌ ${archive}: ${message}`);
          worstExit = UNZIP_EXIT_CODES.TOKEN_VERIFY_MERKLE_MISMATCH;
          if (isJsonOutput()) {
            jsonResults.push({
              command: 'neounzip',
              action: 'extract',
              archive,
              destination: extractDestination,
              allFilesValid: false,
              failedFiles: [],
              error: message,
            });
          }
          continue;
        }
      }

      let extractionResult: {
        merkleRoot: string | null;
        allFilesValid: boolean;
        failedFiles: string[];
        aborted?: boolean;
        proofMismatch?: boolean;
      };

      if (archiveHasPruneEntries(zip)) {
        // Method 0xD0/0xD1: rebuild via neozip-prune (same as `neozip prune extract`).
        const res = await extractPrunedArchive(archive, extractDestination);
        const failedFiles = res.entries.filter((e) => !e.ok).map((e) => e.name);
        if (!options.quiet) {
          for (const e of res.entries) {
            if (options.showFiles || options.verbose || !e.ok) {
              log(
                e.ok
                  ? `extracting: ${e.name}`
                  : `extracting: ${e.name} FAILED${e.error ? ` (${e.error})` : ''}`,
                options
              );
            }
          }
        }
        extractionResult = {
          merkleRoot: null,
          allFilesValid: res.ok,
          failedFiles,
        };
      } else {
        extractionResult = await extractArchive(zip, extractDestination, options, archive);
      }
      // Show tokenization info after extraction (pass pre-calculated merkle root to avoid double extraction)
      // Skip blockchain verification if we already did it during pre-verify
      if (!options.preVerify) {
        await verifyTokenization(zip, archive, options, extractionResult);
      }

      if (extractionResult.proofMismatch) {
        logError(`❌ ${archive}: content does not match its on-chain Merkle root; do not trust the extracted files`);
        worstExit = UNZIP_EXIT_CODES.TOKEN_VERIFY_MERKLE_MISMATCH;
      } else if (!extractionResult.allFilesValid && !extractionResult.aborted && worstExit === UNZIP_EXIT_CODES.SUCCESS) {
        worstExit = UNZIP_EXIT_CODES.WARNING;
      }

      if (isJsonOutput()) {
        jsonResults.push({
          command: 'neounzip',
          action: 'extract',
          archive,
          destination: extractDestination,
          allFilesValid: extractionResult.allFilesValid,
          failedFiles: extractionResult.failedFiles,
          aborted: !!extractionResult.aborted,
        });
      }

      // [q]uit aborts the whole multi-archive run (InfoZip exits the process)
      if (extractionResult.aborted) {
        // Quitting at the prompt is the user's choice; it only marks a multi-archive run incomplete
        if (multiArchive && worstExit === UNZIP_EXIT_CODES.SUCCESS) worstExit = UNZIP_EXIT_CODES.WARNING;
        break;
      }

      if (multiArchive) {
        continue;
      }

      if (isJsonOutput()) {
        emitResult(jsonResults[0] ?? {
          command: 'neounzip',
          action: 'extract',
          archive,
          destination: extractDestination,
          allFilesValid: extractionResult.allFilesValid,
          failedFiles: extractionResult.failedFiles,
        });
      }
    }

    } // end for each archive

    if (multiArchive) {
      if (isJsonOutput()) {
        emitResult({
          command: 'neounzip',
          action: options.testOnly
            ? 'test'
            : options.listOnly
              ? 'list'
              : options.commentOnly
                ? 'comment'
                : 'extract',
          archiveCount: archives.length,
          destination: options.testOnly || options.listOnly || options.commentOnly
            ? undefined
            : extractDestination,
          archives: jsonResults,
        });
      }
      log(`\n✓ NeoUnZip completed (${archives.length} archives)`, options);
      // Close last file handle
      if (zip && !options.inMemory && isFileBased(zip)) {
        try {
          await zip.closeFile();
        } catch {
          /* ignore */
        }
      }
      await exitAfterFlush(worstExit);
    }

    if (worstExit === UNZIP_EXIT_CODES.SUCCESS) {
      log('✓ NeoUnZip completed successfully', options);
    } else {
      logError('❌ NeoUnZip completed with errors');
    }

    // Close file handle if file-based ZIP was loaded
    if (zip && !options.inMemory && isFileBased(zip)) {
      try {
        await zip.closeFile();
      } catch (closeError) {
        // Ignore cleanup errors - file may already be closed
        if (options.debug) {
          logDebug(`Note: Error closing file handle: ${closeError instanceof Error ? closeError.message : String(closeError)}`, options);
        }
      }
    }
    
    // Force process exit to avoid waiting for event loop
    // This prevents delays from lingering async operations (e.g., blockchain RPC connections)
    await exitAfterFlush(worstExit);

  } catch (error) {
    // Close file handle if file-based ZIP was loaded (cleanup on error)
    if (zip && options && !options.inMemory && isFileBased(zip)) {
      try {
        await zip.closeFile();
      } catch (closeError) {
        // Ignore cleanup errors
      }
    }
    
    const errorMessage = error instanceof Error ? error.message : String(error);
    logError(`Error: ${errorMessage}`);
    
    // Determine appropriate exit code based on error type
    if (errorMessage.includes('ENOENT') || errorMessage.includes('not found')) {
      exitUnzip(UNZIP_EXIT_CODES.FILES_NOT_FOUND, `Error: ${errorMessage}`);
    } else if (errorMessage.includes('password') || errorMessage.includes('decrypt')) {
      exitUnzip(UNZIP_EXIT_CODES.BAD_PASSWORD, `Error: ${errorMessage}`);
    } else if (errorMessage.includes('compression') || errorMessage.includes('unsupported')) {
      exitUnzip(UNZIP_EXIT_CODES.UNSUPPORTED_COMPRESSION, `Error: ${errorMessage}`);
    } else if (errorMessage.includes('ENOSPC') || errorMessage.includes('disk full')) {
      exitUnzip(UNZIP_EXIT_CODES.DISK_FULL, `Error: ${errorMessage}`);
    } else if (errorMessage.includes('unexpected end') || errorMessage.includes('truncated')) {
      exitUnzip(UNZIP_EXIT_CODES.UNEXPECTED_END, `Error: ${errorMessage}`);
    } else if (errorMessage.includes('ZIP format') || errorMessage.includes('corrupt')) {
      exitUnzip(UNZIP_EXIT_CODES.SEVERE_ZIP_ERROR, `Error: ${errorMessage}`);
    } else if (errorMessage.includes('memory') || errorMessage.includes('allocation')) {
      exitUnzip(UNZIP_EXIT_CODES.MEMORY_ERROR, `Error: ${errorMessage}`);
    } else {
      exitUnzip(UNZIP_EXIT_CODES.ZIP_FORMAT_ERROR, `Error: ${errorMessage}`);
    }
  }
}

/** When false (`neozip extract`), OTS sidecars redirect users to deprecated `neounzip`. */
let otsAllowLegacyPath = true;

export async function runNeounzip(
  _argv?: string[],
  opts?: { allowOts?: boolean }
): Promise<void> {
  otsAllowLegacyPath = opts?.allowOts !== false;
  await main();
}

const isDirectRun =
  typeof require !== 'undefined' &&
  typeof module !== 'undefined' &&
  require.main === module;

if (isDirectRun) {
main().catch(err => {
  console.error('Fatal error:', err);
  exitUnzip(UNZIP_EXIT_CODES.ZIP_FORMAT_ERROR);
});

}

export { main, parseArgs, showHelp, showExtendedHelp };

