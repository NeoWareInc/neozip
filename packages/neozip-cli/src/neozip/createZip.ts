/**
 * ZIP creation functions for NeoZip CLI
 */

import * as fs from 'fs';
import * as path from 'path';
import { crc32, ZipEntry, sha256, contentDigest } from 'neozipkit';
import ZipkitNode, { ZipFileWriter } from 'neozipkit/node';
import { ZipkitMinter, TOKENIZED_METADATA, TokenMetadata, CONTRACT_CONFIGS, getNetworkByName, getContractConfig, getChainIdByName, getSupportedNetworkNames } from 'neozip-blockchain';
import { createTimestamp as createTokenServiceTimestamp, createTimestampMetadataEntry, SUBMIT_METADATA, TIMESTAMP_METADATA, MembershipRequiredError } from 'neozip-blockchain/token-service';
import { CommentManager, type CommentOptions } from './CommentManager';
import { ZipOptions } from './types';
import { log, logError, logDebug, formatBytes, convertLineEndings, isTextFile, getTempDir, moveFileSync } from './utils';
import { collectFilesRecursively, filterFiles, shouldUpdateFile, openArchiveForChange, isProofEntry, findOldestEntryTime } from './file-operations';
import { getConnectionWalletKey, addTokenMetaToZip, handleTokenMinting, isSupportedNetwork } from './blockchain';
import { requireConnectionReady } from '../connection/cli-guidance';
import { ensureFreshTokenServiceToken } from '../connection/core';
import { formatLowBalanceFundingHint, isLowWalletBalance } from '../connection/core';
import { getActiveConnection } from '../connection/core';
import { resolveNetwork } from '../connection/core';
import { getTokenServiceRuntimeOptions } from '../connection/bootstrap';
import { formatMembershipRequiredGuidance } from '../connection/core';
import { getUserTokenChoice, promptPassword, promptUser } from './user-interaction';
import { ZIP_EXIT_CODES, exitZip } from '../exit-codes';

import { APP_VERSION, APP_RELEASE_DATE } from '../version';
import { assertNativeZstdForCompression } from './native-zstd';
import { entryFilenameEquals, isMetaInfPath, TOKEN_NZIP_LEGACY, TS_SUBMIT_OTS, TIMESTAMP_OTS } from '../archive/meta-paths';
import { merkleRootFromContentEntries } from '../archive/merkle';


export async function createZip(archiveName: string, files: string[], options: ZipOptions = { verbose: false, quiet: false }): Promise<string[]> {
  const zipCreator = new ZipCreator(archiveName, files, options);
  return zipCreator.create();
}

/**
 * ZipCreator class that handles ZIP file creation with modular, reusable methods
 * 
 * ZIP FILE CREATION PROCEDURE:
 * 
 * This class follows a sequential, efficient ZIP file creation process:
 * 
 * 1. FILE ANALYSIS (processFiles):
 *    - Collects files to be added to the ZIP archive
 *    - Creates ZipEntry objects using zipkit.createZipEntry() for each file
 *    - Each entry is automatically added to zip.zipEntries[] (single source of truth)
 *    - Entries are stored in processing order (files first)
 *    - Sets file metadata: timestamps, sizes, paths, etc.
 *    - Marks entries as updated (entry.isUpdated = true) for compression
 * 
 * 2. ZIP HEADER & COMPRESSION (compressEntries):
 *    - Loops through zip.zipEntries[] directly (maintains exact processing order)
 *    - For each entry marked for update (entry.isUpdated):
 *      a. Reads file data from disk (for in-memory mode) or streams (for file-based mode)
 *      b. Applies line ending conversion if requested
 *      c. SEQUENTIAL WRITE PROCESS:
 *         - Step 1: Get current file position
 *         - Step 2: Create local file header with placeholder compressed size (0)
 *         - Step 3: Write local header to output (file or memory buffer)
 *         - Step 4: Compress file data using ZipCompress.compressFileBuffer()
 *         - Step 5: Write compressed data to output
 *         - Step 6: Seek back and update compressed size in local header
 *      d. Updates entry with compression results: compressedSize, crc, sha256
 *      e. Accumulates SHA-256 hashes for blockchain metadata (if enabled)
 * 
 * 3. METADATA ADDITION (handleTokenization):
 *    - After all files are compressed, calculates blockchain metadata (if enabled)
 *    - Creates metadata entry using zipkit.createZipEntry() for:
 *      - META-INF/TOKEN.NZIP / NZIP.TOKEN (blockchain token metadata)
 *      - META-INF/TS-SUBMIT.NZIP / TIMESTAMP.NZIP (Token Service timestamp)
 *    - Each metadata entry is automatically added to zip.zipEntries[] (at the end)
 *    - Writes metadata to ZIP file using same sequential process:
 *      - Local header (with placeholder) → metadata data → update header
 *    - Metadata entries use STORED compression (cmpMethod = 0) since they're small
 * 
 * 4. CENTRAL DIRECTORY GENERATION (finalize):
 *    - Uses zip.zipEntries[] directly (already in correct order: files first, metadata last)
 *    - For each entry in zip.zipEntries[]:
 *      - Updates localHdrOffset with actual file position
 *      - Generates central directory entry using entry.centralDirEntry()
 *      - Writes central directory entry to output
 *    - Calculates central directory size and offset
 *    - Creates and writes End of Central Directory record
 *    - Closes output stream/file
 * 
 * KEY PRINCIPLES:
 * - zip.zipEntries[] is the SINGLE SOURCE OF TRUTH for entry order
 * - Entries are added to zip.zipEntries[] in processing order (files first, metadata last)
 * - No reordering or separation logic needed - natural order is correct
 * - Sequential write ensures efficient processing: header → data → update header
 * - Local header management handled in neozipkit (ZipCompress)
 * - Zipkit is used for loading existing ZIPs (buffer-based mode)
 */
class ZipCreator {
  private zip: ZipkitNode; // Use ZipkitNode for ZIP operations
  private tempArchiveName: string = '';
  private inputFiles: Array<{ entryName: string; absPath: string; displayPath: string; stat: fs.Stats; isSymlink?: boolean; linkTarget?: string; isHardLink?: boolean; originalEntry?: string; inode?: number }> = [];
  private entryToPath = new Map<string, string>();
  private entryToDisplay = new Map<string, string>();
  private entryToStats = new Map<string, fs.Stats>();
  /** Content leaves for APPNOTE §6 Merkle (prefer merkleLeafV1 from dual-hash stream). */
  private merkleContentEntries: Array<{
    path: string;
    content?: Buffer;
    contentSha256?: string;
    merkleLeafV1?: string;
  }> = [];
  /** Comment given for this run, as opposed to one kept from the existing archive. */
  private newArchiveComment: string | undefined;
  /** The archive that `-u` or `-f` changes. */
  private existing: ZipkitNode | null = null;
  private zipWriter: ZipFileWriter | null = null; // ZIP file writer (replaces outputStream/outputFd)
  private currentPosition = 0;
  private totalIn = 0;
  private totalOut = 0;
  private filesCount = 0;
  private fdCache = new Map<string, number>();
  private compressionOffset = 0;
  private centralDirOffset = 0;

  constructor(
    private archiveName: string,
    private files: string[],
    private options: ZipOptions
  ) {
    this.zip = new ZipkitNode(); // Use ZipkitNode for ZIP operations
    this.merkleContentEntries = [];
    this.newArchiveComment = options.archiveComment;
  }

  /**
   * Record a content entry for APPNOTE §6 Merkle root calculation.
   * Prefer kit dual-stream leaf (`entry.merkleLeafV1`); avoid re-reading source files.
   */
  private recordMerkleContentEntry(
    entry: { filename?: string; sha256?: string | null; merkleLeafV1?: string | null },
    contentHash?: Buffer
  ): void {
    const filename = entry.filename || '';
    if (!filename || isMetaInfPath(filename)) {
      return;
    }
    const contentSha256 =
      entry.sha256 ||
      (contentHash && contentHash.length === 32 ? contentHash.toString('hex') : undefined);
    if (!contentSha256 && !entry.merkleLeafV1) {
      return;
    }

    const merkleLeafV1 =
      typeof entry.merkleLeafV1 === 'string' && entry.merkleLeafV1
        ? entry.merkleLeafV1
        : undefined;

    // Only re-read source when streaming leaf is missing (unusual for normal create)
    let content: Buffer | undefined;
    if (!merkleLeafV1) {
      const absPath = this.entryToPath.get(filename);
      if (absPath && fs.existsSync(absPath) && !fs.statSync(absPath).isDirectory()) {
        try {
          const bytes = fs.readFileSync(absPath);
          if (!contentSha256 || contentDigest(bytes).toString('hex') === contentSha256) {
            content = bytes;
          }
        } catch {
          // digest-only — v1 needs leaf or content
        }
      }
    }

    const idx = this.merkleContentEntries.findIndex((e) => e.path === filename);
    const item = { path: filename, content, contentSha256, merkleLeafV1 };
    if (idx >= 0) {
      this.merkleContentEntries[idx] = item;
    } else {
      this.merkleContentEntries.push(item);
    }
  }

  /** True when this run stamps or mints the archive's Merkle root. */
  private bindsBlockchain(): boolean {
    return !!(this.options.blockchain || this.options.blockchainTokenService);
  }

  /** Compute APPNOTE §6.3 v1 root from recorded leaves / content. */
  private computeArchiveMerkleRoot(): string | null {
    if (this.merkleContentEntries.length > 0) {
      const v1 = merkleRootFromContentEntries(this.merkleContentEntries, 'v1');
      if (v1) {
        return v1;
      }
      // Try live ZipEntry leaves on the create-session zip
      try {
        const fromZip = this.zip.getMerkleRoot({ algorithm: 'v1' });
        if (fromZip) {
          return fromZip;
        }
      } catch {
        // continue
      }
      console.error(
        '⚠️  Could not build v1 Merkle root (missing stream leaves / payloads); cannot mint/stamp with legacy v0 for new archives.'
      );
    }
    return null;
  }

  /**
   * Initialize the output file stream for direct writing
   * Uses ZipkitNode's initializeZipFile() method
   * Always writes to temporary file first for atomic operations
   */
  private async initializeOutput(): Promise<void> {
    // Ensure temp file name is set (should be set in initialize())
    if (!this.tempArchiveName) {
      throw new Error('Temp archive name not initialized. Call initialize() first.');
    }
    
    // Create temp file first; final file is moved atomically after successful completion.
    this.zipWriter = await this.zip.initializeZipFile(this.tempArchiveName);
    this.currentPosition = 0;
    
    if (this.options.verbose) {
      log(`📊 Created temporary output file: ${this.tempArchiveName}`, this.options);
    }
  }

  /**
   * Write a chunk of data directly to the output file stream (metadata entries, etc.)
   */
  private async writeChunk(data: Buffer): Promise<void> {
    // Always write to the streaming file writer (chunked path; --in-memory is a no-op).
    if (!this.zipWriter) {
      throw new Error('ZIP writer not initialized');
    }
    
    return new Promise((resolve, reject) => {
      this.zipWriter!.outputStream.write(data, (error: Error | null | undefined) => {
        if (error) {
          reject(error);
        } else {
          this.zipWriter!.currentPosition += data.length;
          this.currentPosition = this.zipWriter!.currentPosition;
          resolve();
        }
      });
    });
  }

  /**
   * Close the output stream and file descriptor
   * Uses ZipkitNode's finalizeZipFile() method
   */
  private async closeOutput(): Promise<void> {
    if (this.zipWriter) {
      await this.zip.finalizeZipFile(this.zipWriter);
      this.zipWriter = null;
    }
  }

  /** Create or update the archive. Returns the files that were written to it. */
  async create(): Promise<string[]> {
    try {
      await this.initialize();
      await this.processFiles();
      if (this.existing && this.inputFiles.length === 0 && !this.bindsBlockchain() && !this.setsComments()) {
        log('Nothing to do: no files need updating', this.options);
        return [];
      }

      // Always use file/chunked streaming output (aligned with Rust NeoZip; --in-memory is a no-op).
      await this.initializeOutput();
      await this.setupCompression();
      await this.handleComments();
      await this.handleCompression();
      await this.handleTokenization();
      
      // Finalize ZIP file (write central directory and end record)
      // For all modes (including in-memory non-blockchain), finalize after metadata is added
      // This ensures metadata is included in the ZIP before central directory is written
      await this.finalize();
      
      // Test integrity AFTER finalization (so it includes metadata)
      if (this.options.testIntegrity) {
        const integrityPassed = await testArchiveIntegrity(this.archiveName, this.options);
        if (!integrityPassed) {
          logError(`❌ Archive integrity test failed for: ${this.archiveName}`);
          throw new Error('Archive integrity test failed');
        }
      }
      
      // Display final statistics
      this.displayStatistics();
      return this.inputFiles.map((f) => f.absPath);
    } catch (error) {
      // On error, ensure temp file is cleaned up
      if (this.tempArchiveName && fs.existsSync(this.tempArchiveName)) {
        try {
          fs.unlinkSync(this.tempArchiveName);
          if (this.options.verbose) {
            log(`🧹 Cleaned up temporary file after error`, this.options);
          }
        } catch (cleanupError) {
          // Ignore cleanup errors
          if (this.options.verbose) {
            log(`⚠️  Warning: Could not clean up temp file: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`, this.options);
          }
        }
      }
      // Re-throw error after cleanup
      throw error;
    } finally {
      await this.existing?.closeFile();
    }
  }
  
  private setsComments(): boolean {
    const o = this.options;
    return !!(this.newArchiveComment || o.commentFile || o.interactiveComments || o.fileCommentsOnly);
  }

  private displayStatistics(): void {
    log(`\n✅ ZIP archive created: ${this.archiveName}`, this.options);
    log(`   Files: ${this.filesCount}`, this.options);
    log(`   Total size: ${formatBytes(this.totalIn)}`, this.options);
    log(`   Compressed size: ${formatBytes(this.totalOut)}`, this.options);
    log(`   Compression ratio: ${this.totalIn > 0 ? Math.round((1 - this.totalOut / this.totalIn) * 100) : 0}%`, this.options);
    
    if (this.options.debug) {
      logDebug(`  Input files processed: ${this.filesCount}`, this.options);
      logDebug(`  Total uncompressed size: ${this.totalIn} bytes`, this.options);
      logDebug(`  Total compressed size: ${this.totalOut} bytes`, this.options);
      logDebug(`  Compression ratio: ${this.totalIn > 0 ? Math.round((1 - this.totalOut / this.totalIn) * 100) : 0}%`, this.options);
      logDebug(`  Archive file: ${this.archiveName}`, this.options);
      if (fs.existsSync(this.archiveName)) {
        logDebug(`  Archive file size: ${fs.statSync(this.archiveName).size} bytes`, this.options);
      }
    }
  }

  private async initialize(): Promise<void> {
    if (this.options.inMemory) {
      log('⚠️  --in-memory is deprecated and ignored; using file/chunked streaming (same as Rust NeoZip).', this.options);
      this.options.inMemory = false;
    }

    // Native zlib zstd only (WASM codec removed from neozipkit)
    try {
      assertNativeZstdForCompression(
        this.options.level === 0 ? 'deflate' : this.options.compression
      );
    } catch (e) {
      logError(`❌ ${e instanceof Error ? e.message : String(e)}`);
      exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
    }

    // Display application information
    log(`🚀 NEOZIP v${APP_VERSION} (${APP_RELEASE_DATE})`, this.options);
    log(`📦 Creating: ${this.archiveName}`, this.options);
    log(`📁 Files: ${this.files.length} file(s)`, this.options);
    const compressionDesc = this.options.level === 0 ? 'store (no compression)' : `${this.options.compression} (level ${this.options.level})`;
    log(`🔧 Compression: ${compressionDesc}`, this.options);
    log(`📊 Block size: ${formatBytes(this.options.blockSize || 64 * 1024)}`, this.options);
    if (!this.options.blockchainTokenService) {
      log(`🔗 Tokenization: ${this.options.blockchain ? 'enabled' : 'disabled'}`, this.options);
    }
    const encryptionMethod = this.options.encryptionMethod || 'aes256';
    const encryptionLabel =
      encryptionMethod === 'pkzip' ? 'PKZIP' : 'AES-256 (NeoEncrypt)';
    log(`🔐 Encryption: ${this.options.encrypt ? `${encryptionLabel} enabled` : 'disabled'}`, this.options);
    log('', this.options);

    if (this.options.debug) {
      logDebug('Debug mode enabled', this.options);
      logDebug(`Command line arguments: ${process.argv.join(' ')}`, this.options);
      logDebug(`Working directory: ${process.cwd()}`, this.options);
      logDebug(`Node.js version: ${process.version}`, this.options);
      logDebug(`Platform: ${process.platform} ${process.arch}`, this.options);
      log('', this.options);
    }

    if (this.options.verbose) {
      log(`Creating ZIP archive: ${this.archiveName}`, this.options);
      log(`Files to compress: ${this.files.join(', ')}`, this.options);
      if (this.options.blockchain) {
        if (this.options.blockchainDefault) {
          log(`Blockchain: enabled (auto-select default)`, this.options);
        } else if (this.options.blockchainMint) {
          log(`Blockchain: enabled (force mint new)`, this.options);
      } else {
          log(`Blockchain: enabled (default)`, this.options);
        }
        log(`Tokenization: enabled`, this.options);
        log(`Network: ${resolveNetwork(this.options.network)}`, this.options);
      } else if (this.options.blockchainTokenService) {
        log(`Blockchain: enabled (Token Service)`, this.options);
        log(`Token Service: enabled`, this.options);
    } else {
        log(`Blockchain: disabled`, this.options);
        log(`Tokenization: disabled`, this.options);
    }
      if (this.options.toCrlf) {
        log(`Line ending conversion: LF to CRLF (Windows style)`, this.options);
    }
      if (this.options.fromCrlf) {
        log(`Line ending conversion: CRLF to LF (Unix style)`, this.options);
    }
  }


  // Ensure parent directory exists
    const parentDir = path.dirname(this.archiveName);
  if (parentDir && parentDir !== '.' && !fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
      if (this.options.verbose) log(`Created directory: ${parentDir}`, this.options);
  }

  // Create temporary ZIP file name
    const tempDir = getTempDir(this.options);
    // Ensure temp directory exists
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }
    this.tempArchiveName = path.join(tempDir, `${path.basename(this.archiveName)}.tmp.${Date.now()}`);
    if (this.options.tempPath && this.options.verbose) {
      log(`📁 Using custom temp directory: ${tempDir}`, this.options);
    }
  }

  /**
   * Collect and filter files for compression (unified for both modes)
   */
  private async collectAndFilterFiles(): Promise<Array<{ entryName: string; absPath: string; displayPath: string; stat: fs.Stats; isSymlink?: boolean; linkTarget?: string; isHardLink?: boolean; originalEntry?: string; inode?: number }>> {
    const collectedFiles = await collectFilesRecursively(this.files, this.options);
    const filePaths = collectedFiles.map(f => f.displayPath);
    const filteredFilePaths = filterFiles(filePaths, this.options);
    return collectedFiles.filter(f => filteredFilePaths.includes(f.displayPath)).map(f => ({
      entryName: f.entryName,
      absPath: f.absPath,
      displayPath: f.displayPath,
      stat: f.stat,
      isSymlink: f.isSymlink,
      linkTarget: f.linkTarget,
      isHardLink: f.isHardLink,
      originalEntry: f.originalEntry,
      inode: f.inode
    }));
  }

  private async processFiles(): Promise<void> {
  // Load existing archive if update or freshen mode is enabled
    const existingEntries: ZipEntry[] = [];
    if (this.options.update || this.options.freshen) {
      const mode = this.options.freshen ? 'Freshen' : 'Update';
      if (fs.existsSync(this.archiveName)) {
        try {
          this.existing = await openArchiveForChange(this.archiveName);
        } catch (error) {
          logError(`❌ Failed to load existing archive: ${error instanceof Error ? error.message : String(error)}`);
          exitZip(ZIP_EXIT_CODES.CANT_OPEN_ARCHIVE);
        }
        existingEntries.push(...this.existing.getDirectory());
        log(`📦 ${mode} mode: Found existing archive with ${existingEntries.length} files`, this.options);
      } else {
        log(`📦 ${mode} mode: No existing archive found, creating new one`, this.options);
      }
    }

  // Collect files recursively using unified method
    const filteredFiles = await this.collectAndFilterFiles();
  
    if (this.options.verbose && (this.options.include || this.options.exclude || this.options.suffixes)) {
      const collectedFiles = await collectFilesRecursively(this.files, this.options);
      log(`File filtering applied:`, this.options);
      if (this.options.include) {
        log(`  Include patterns: ${this.options.include.join(', ')}`, this.options);
      }
      if (this.options.exclude) {
        log(`  Exclude patterns: ${this.options.exclude.join(', ')}`, this.options);
      }
      if (this.options.suffixes) {
        log(`  Excluded suffixes: ${this.options.suffixes.join(', ')}`, this.options);
      }
      log(`  Original files: ${collectedFiles.length}, Filtered files: ${filteredFiles.length}`, this.options);
  }

  // Store filtered files for use in compression
    this.inputFiles = filteredFiles;

  // Filter files for update or freshen mode
    if (this.existing) {
      const originalCount = this.inputFiles.length;
      const byName = new Map(existingEntries.map((e) => [e.filename, e] as const));
      this.inputFiles = this.inputFiles.filter(file => {
        const existingEntry = byName.get(file.entryName);
        const shouldUpdate = shouldUpdateFile(file.stat, existingEntry, this.options.freshen);
        if (!shouldUpdate && this.options.verbose) {
          log(`skipping: ${file.displayPath} (${existingEntry ? 'up to date' : 'not in archive'})`, this.options);
        }
        return shouldUpdate;
      });

      const mode = this.options.freshen ? 'Freshen' : 'Update';
      if (this.options.verbose) {
        log(`${mode} filtering: ${originalCount} files checked, ${this.inputFiles.length} files need updating`, this.options);
    }
  }

  // Display planned files (optional)
    if (this.options.verbose) {
      log('Files to compress:', this.options);
      for (const it of this.inputFiles) {
        log(`  - ${it.displayPath} (${formatBytes(it.stat.size)})`, this.options);
      }
    }

  // Create entries for input files
  let processedFiles = 0;
    const totalFiles = this.inputFiles.length;
    
    for (const { entryName, absPath, stat, displayPath, isSymlink, linkTarget, isHardLink, originalEntry, inode } of this.inputFiles) {
      if (this.options.debug) {
        logDebug(`Processing file: ${displayPath}`, this.options);
        logDebug(`  Entry name: ${entryName}`, this.options);
        logDebug(`  Absolute path: ${absPath}`, this.options);
        logDebug(`  File size: ${stat.size} bytes`, this.options);
      logDebug(`  File stats: ${JSON.stringify({
        isFile: stat.isFile(),
        isDirectory: stat.isDirectory(),
        mode: stat.mode,
        mtime: stat.mtime.toISOString(),
        atime: stat.atime.toISOString(),
        ctime: stat.ctime.toISOString()
        })}`, this.options);
    }
    
      if (this.options.progress && !this.options.quiet) {
        log(`📦 Processing file ${processedFiles + 1}/${totalFiles}: ${displayPath}`, this.options);
    }
    
      if (this.options.showFiles && !this.options.quiet) {
        log(`adding: ${entryName}`, this.options);
    }
      const entry = this.zip.createZipEntry(entryName);
    
      if (this.options.debug) {
        logDebug(`  Creating ZIP entry for: ${entryName}`, this.options);
    }
    
    // Set the timestamp directly from file modification time
    // @ts-ignore neozipkit ZipEntry has method setDateTime at runtime
    entry.timeDateDOS = entry.setDateTime(new Date(stat.mtimeMs));
    
      if (this.options.debug) {
        logDebug(`  Set timestamp: ${new Date(stat.mtimeMs).toISOString()}`, this.options);
        logDebug(`  Set DOS timestamp: ${entry.timeDateDOS}`, this.options);
    }
    // Also set lastModTimeDate for better compatibility (same as timeDateDOS)
    entry.lastModTimeDate = entry.timeDateDOS;
    
    // Set extended timestamps for better accuracy on Unix/Mac systems
    // Try to set extended timestamps if the properties exist
    try {
      // @ts-ignore neozipkit ZipEntry may have extended timestamp properties
      (entry as any).ntfsTime = {
        mtime: stat.mtimeMs,
        atime: stat.atimeMs,
        ctime: stat.ctimeMs
      };
    } catch (e) {
      // Property may not exist, that's okay
    }
    
    try {
      // @ts-ignore neozipkit ZipEntry may have extended timestamp properties
      (entry as any).extendedTime = {
        mtime: stat.mtimeMs,
        atime: stat.atimeMs,
        ctime: stat.ctimeMs
      };
    } catch (e) {
      // Property may not exist, that's okay
    }
    
    // Preserve UID/GID if requested (Unix-like systems only)
      if (this.options.preservePerms && process.platform !== 'win32') {
      try {
        // @ts-ignore fs.Stats has uid and gid on Unix systems
        entry.uid = stat.uid;
        // @ts-ignore fs.Stats has uid and gid on Unix systems  
        entry.gid = stat.gid;
        
          if (this.options.debug) {
            logDebug(`  Preserved permissions: uid=${entry.uid}, gid=${entry.gid}`, this.options);
        }
      } catch (e) {
          if (this.options.debug) {
            logDebug(`  Could not preserve permissions: ${e}`, this.options);
        }
      }
    }
    
    // Handle symbolic links
    if (isSymlink && linkTarget) {
      // Mark entry as symbolic link and store target
      entry.isSymlink = true;
      entry.linkTarget = linkTarget;
      
      // Set Unix file attributes for symbolic link (S_IFLNK | permissions)
      const S_IFLNK = 0o120000; // Symbolic link file type
      const permissions = stat.mode & 0o777; // Extract permission bits
      entry.extFileAttr = (S_IFLNK | permissions) << 16;
      
      // Set the uncompressed size to the length of the target path
      entry.uncompressedSize = Buffer.byteLength(linkTarget, 'utf8');
      
        if (this.options.debug) {
          logDebug(`  Symbolic link: ${linkTarget}`, this.options);
          logDebug(`  Link target size: ${entry.uncompressedSize} bytes`, this.options);
      }
    }
    
    // Handle hard links
    if (isHardLink && originalEntry && inode) {
      // Mark entry as hard link and store reference to original
      entry.isHardLink = true;
      entry.originalEntry = originalEntry;
      entry.inode = inode;
      
      // For hard links, we don't store the file content again
      // Set uncompressed size to 0 to indicate this is a link entry
      entry.uncompressedSize = 0;
      
        if (this.options.debug) {
          logDebug(`  Hard link: ${entryName} -> ${originalEntry} (inode: ${inode})`, this.options);
          logDebug(`  Link entry (no content stored)`, this.options);
      }
    }
    
    // Debug: Check what setDateTime actually returns
    if (process.env.DEBUG_UPDATE) {
      console.log(`Setting timestamp for ${entryName}:`);
      console.log(`  File mtime: ${stat.mtimeMs} (${new Date(stat.mtimeMs).toISOString()})`);
      console.log(`  timeDateDOS set to: ${Math.floor(stat.mtimeMs / 1000)}`);
      console.log(`  lastModTimeDate set to: ${Math.floor(stat.mtimeMs / 1000)}`);
      console.log(`  Extended timestamps set: ntfsTime=${!!(entry as any).ntfsTime}, extendedTime=${!!(entry as any).extendedTime}`);
    }
    entry.uncompressedSize = stat.size;
    
    // Mark entry as updated so it gets processed
    entry.isUpdated = true;
    
    // Entry is automatically added to zip.zipEntries[] by createZipEntry()
    
      this.entryToPath.set(entryName, absPath);
      this.entryToDisplay.set(entryName, displayPath);
      this.entryToStats.set(entryName, stat);
      if (this.options.verbose) log(`Queued: ${entryName} (${stat.size} bytes)`, this.options);
    
    processedFiles++;
    }

    // Entries that are not updated stay in the archive, and updated ones keep their place
    if (this.existing) {
      const entries = this.zip.getDirectory();
      const written = new Map(entries.map((e) => [e.filename, e] as const));
      const merged: ZipEntry[] = [];
      for (const existingEntry of existingEntries) {
        const update = written.get(existingEntry.filename);
        if (update) {
          if (!merged.includes(update)) merged.push(update);
          written.delete(existingEntry.filename);
        } else if (!merged.some((e) => e.isUpdated && e.filename === existingEntry.filename)) {
          merged.push(existingEntry);
          if (this.options.verbose) log(`preserved: ${existingEntry.filename} (existing)`, this.options);
        }
      }
      entries.splice(0, entries.length, ...merged, ...written.values());
      this.options.archiveComment ??= this.existing.getZipComment() ?? undefined;
    }
  }

  private async setupCompression(): Promise<void> {
  // Handle password prompting for encryption
    if (this.options.encrypt && this.options.password === 'PROMPT') {
      log('🔐 Encryption enabled - password required', this.options);
      this.options.password = await promptPassword('Enter password: ');
      if (!this.options.password) {
      logError('❌ Password is required for encryption');
      exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
    }
      log('✅ Password set for encryption', this.options);
    }
  }

  private async handleComments(): Promise<void> {
  let commentOptions: CommentOptions = {};
  
    if (this.options.commentFile) {
      log('📝 Reading comments from file...', this.options);
      const commentResult = await CommentManager.readCommentsFromFile(this.options.commentFile);
    if (commentResult.success) {
      commentOptions = {
        archiveComment: commentResult.archiveComment,
        fileComments: commentResult.fileComments
      };
      if (commentResult.archiveComment) {
          log(`   Archive comment: ${commentResult.archiveComment.length} characters`, this.options);
      }
      if (commentResult.fileComments) {
          log(`   File comments: ${Object.keys(commentResult.fileComments).length} files`, this.options);
      }
    } else {
      logError(`❌ Error reading comment file: ${commentResult.error}`);
      exitZip(ZIP_EXIT_CODES.READ_ERROR);
    }
    } else if (this.options.archiveComment) {
      commentOptions.archiveComment = this.options.archiveComment;
      log(`📝 Archive comment: ${this.options.archiveComment.length} characters`, this.options);
    }

    if (this.options.interactiveComments) {
      log('📝 Interactive comment mode enabled', this.options);
    if (!commentOptions.archiveComment) {
      commentOptions.archiveComment = await CommentManager.promptForArchiveComment();
    }
    
      const filenames = this.inputFiles.map(f => f.entryName);
    const fileComments = await CommentManager.promptForFileComments(filenames);
    if (Object.keys(fileComments).length > 0) {
      commentOptions.fileComments = fileComments;
    }
  }

    if (this.options.fileCommentsOnly) {
      log('📝 File comment mode enabled', this.options);
      const filenames = this.inputFiles.map(f => f.entryName);
    const fileComments = await CommentManager.promptForFileCommentsOnly(filenames);
    if (Object.keys(fileComments).length > 0) {
      commentOptions.fileComments = fileComments;
    }
  }

  // Set archive comment option (will be applied during finalization)
  if (commentOptions.archiveComment) {
    this.options.archiveComment = commentOptions.archiveComment;
    log('✅ Archive comment set (will be applied during finalization)', this.options);
  }

  // Apply file comments to entries
  if (commentOptions.fileComments) {
      const entries = await this.zip.getDirectory() || [];
    for (const [filename, comment] of Object.entries(commentOptions.fileComments)) {
      const entry = entries.find((e: any) => e.filename === filename);
      if (entry) {
        entry.comment = comment;
          if (this.options.verbose) log(`   File comment set: ${filename}`, this.options);
      } else {
        logError(`❌ File not found for comment: ${filename}`);
        exitZip(ZIP_EXIT_CODES.CANT_FIND_ARCHIVE);
      }
    }
      log('✅ File comments applied successfully', this.options);
    }
  }

  private async handleCompression(): Promise<void> {
    this.compressionOffset = await this.compressEntries();
  }

  /**
   * File/chunked compression via ZipkitNode.writeZipEntry (streaming-primary, like Rust).
   * Loops through zip.zipEntries[] directly (single source of truth for entry order)
   */
  private async compressEntries(): Promise<number> {
    // Create compression options
    const level = this.options.level ?? 6;
    
    // Validate password exists when encryption is enabled
    if (this.options.encrypt && !this.options.password) {
      logError('❌ Password is required for encryption');
      throw new Error('Password is required for encryption');
    }
    
    const compressionOptions = {
      level: level,
      useZstd: level === 0 ? false : (this.options.compression || 'zstd') === 'zstd',
      useSHA256: this.options.blockchain || this.options.blockchainTokenService || false,
      password: this.options.encrypt ? this.options.password : null,
      // Product default AES is NeoEncrypt (0x024E + real cmp method). WinZip AES is kit 'aes256' (method 99).
      encryptionMethod: (this.options.encryptionMethod === 'pkzip' ? 'zipcrypto' : 'neo-aes256') as
        'aes256' | 'zipcrypto' | 'neo-aes256'
    };
    
    // Get entries from zip.getDirectory() (populated by processFiles())
    // This is the single source of truth for entry order
    let zipEntries = this.zip.getDirectory();

    if (zipEntries.length === 0) {
      log('No files to compress', this.options);
      return 0;
    }

    if (!this.zipWriter) {
      throw new Error('ZIP writer not initialized for file-based mode');
    }

    const cmpOptions = {
      ...compressionOptions,
      bufferSize: this.options.blockSize || 512 * 1024 // Default 512KB buffer
    };

    if (this.options.verbose) {
      log(`🔧 Using file-based compression with ${formatBytes(cmpOptions.bufferSize!)} buffer`, this.options);
    }
    
    try {
      // Timestamps and tokens stay valid when only comments change
      const dropProofs = this.inputFiles.length > 0 || this.bindsBlockchain();

      // Loop through entries and process each one
      let entryCnt = zipEntries.length;
      for (let index = 0; index < entryCnt; index++) {
        const entry = zipEntries[index];
        
        // Filter out metadata entries (handled separately in handleTokenization)
        if (dropProofs && isProofEntry(entry.filename)) {
          zipEntries.splice(index, 1);
          entryCnt--;
          index--;
          if (this.options.verbose) {
            log(`Deleting Metadata entry: ${entry.filename}`, this.options);
          }
          continue;
        }
        
        // Handle non-updated entries: copy from existing ZIP
        if (!entry.isUpdated) {
          if (this.options.verbose) {
            log(`Copying Entry: ${entry.filename}`, this.options);
          }
          if (this.bindsBlockchain() && !entry.isDirectory && !isMetaInfPath(entry.filename)) {
            // The new Merkle root covers copied entries too; testEntry() sets their leaf
            (this.existing as any).password = this.options.password ?? null;
            await this.existing!.testEntry(entry);
            this.recordMerkleContentEntry(entry);
          }
          const newOffset = this.zipWriter.currentPosition;
          for await (const chunk of this.existing!.copyEntryChunks(entry)) {
            await this.writeChunk(chunk);
          }
          entry.localHdrOffset = newOffset;
          
          // Update statistics
          this.totalIn += entry.uncompressedSize || 0;
          this.totalOut += entry.compressedSize || entry.uncompressedSize || 0;
          this.filesCount += 1;
          
          if (this.options.verbose) {
            const actionPath = this.entryToDisplay.get(entry.filename) || entry.filename;
            log(`adding: ${actionPath} (copied, no recompression)`, this.options);
          }
          continue;
        }

        // Handle updated entries: use writeZipEntry() for compression
        const filePath = this.entryToPath.get(entry.filename);
        if (!filePath) {
          throw new Error(`Cannot find source path for entry: ${entry.filename}`);
        }
        
        // Check for pre-loaded buffer (symlinks, hardlinks, line-ending conversion)
        // If we have a pre-loaded buffer, we need to compress it directly
        let fileBuffer: Buffer | null = null;
        if ((entry as any).fileBuffer) {
          fileBuffer = (entry as any).fileBuffer;
        }
        
        // Use writeZipEntry() for regular file compression
        // For pre-loaded buffers, we'll need to handle them specially
        if (fileBuffer) {
          // For pre-loaded buffers, compress in memory and write manually
          // This handles symlinks, hardlinks, and line-ending conversion
          const zipkit = new ZipkitNode();
          const cmpData = await zipkit.compressData(entry, fileBuffer, cmpOptions);
          
          // Write header manually
          entry.compressedSize = 0; // Placeholder
          entry.localHdrOffset = this.zipWriter.currentPosition;
          const localHdr = entry.createLocalHdr();
          await this.writeChunk(localHdr);
          this.zipWriter.entryPositions.set(entry.filename || '', entry.localHdrOffset);
          
          // Write compressed data
          await this.writeChunk(cmpData);
          
          // Update header with actual compressed size
          entry.compressedSize = cmpData.length;
          const compressedSizeOffset = entry.localHdrOffset + 18;
          const sizeBuffer = Buffer.alloc(4);
          sizeBuffer.writeUInt32LE(entry.compressedSize, 0);
          fs.writeSync(this.zipWriter.outputFd, sizeBuffer, 0, 4, compressedSizeOffset);
          
          if (entry.crc !== undefined) {
            const crcOffset = entry.localHdrOffset + 14;
            const crcBuffer = Buffer.alloc(4);
            crcBuffer.writeUInt32LE(entry.crc, 0);
            fs.writeSync(this.zipWriter.outputFd, crcBuffer, 0, 4, crcOffset);
          }
        } else {
          // Use writeZipEntry() for regular file compression
          await this.zip.writeZipEntry(
            this.zipWriter,
            entry,
            filePath,
            cmpOptions,
            {
              onProgress: (entry, bytes) => {
                // Progress tracking if needed
              },
              onHashCalculated: (entry, hash) => {
                // Accumulate APPNOTE §6 content leaves for blockchain bind
                if (
                  this.options.blockchain ||
                  this.options.blockchainTokenService
                ) {
                  this.recordMerkleContentEntry(entry, hash);
                  if (this.options.verbose) {
                    logDebug(`Recorded Merkle content leaf for ${entry.filename || ''}`, this.options);
                  }
                }
              }
            }
          );
        }
        
        // Update currentPosition from zipWriter
        this.currentPosition = this.zipWriter.currentPosition;
        
        // Update statistics
        this.totalIn += entry.uncompressedSize || 0;
        this.totalOut += entry.compressedSize || 0;
        this.filesCount += 1;
        
        // Log progress
        const compressed = entry.uncompressedSize && entry.uncompressedSize > 0 
          ? Math.max(0, Math.round((1 - (entry.compressedSize! / entry.uncompressedSize)) * 100)) 
          : 0;
        const method = entry.cmpMethod === 0 ? 'stored' : (entry.cmpMethod === 93 ? 'zstd' : 'deflated');
        const actionPath = this.entryToDisplay.get(entry.filename) || entry.filename;
        log(`adding: ${actionPath} (${method} ${compressed}%)`, this.options);
      }
    } finally {
      // Always cleanup file descriptors
      await this.cleanupFileDescriptors();
    }
    
    if (this.options.verbose) {
      log(`📊 Compression completed at file position: ${this.currentPosition}`, this.options);
    }
    
    // Return the current file position
    return this.currentPosition;
  }

  private async addTokenMetadataDirectly(tokenMeta: TokenMetadata): Promise<any> {
    // Create token metadata JSON
    const tokenContent = JSON.stringify(tokenMeta, null, 2);
    const tokenBuffer = Buffer.from(tokenContent, 'utf8');
    const tokenPath = 'META-INF/NZIP.TOKEN';
    
    console.log('✅ Token metadata prepared for ZIP');
    console.log(`📄 Token content:\n${tokenContent}`);
    
    // Create local file header for token metadata
    const tokenEntry = this.zip.createZipEntry(tokenPath);
    tokenEntry.timeDateDOS = tokenEntry.setDateTime(new Date());
    tokenEntry.compressedSize = tokenBuffer.length;
    tokenEntry.uncompressedSize = tokenBuffer.length;
    tokenEntry.cmpMethod = 0; // STORED (no compression for small metadata file)
    tokenEntry.crc = crc32(tokenBuffer);
    
    // Use current file position for local header offset (not compressionOffset)
    tokenEntry.localHdrOffset = this.currentPosition;
    
    // Track entry position for central directory
    if (this.zipWriter) {
      this.zipWriter.entryPositions.set(tokenPath, this.currentPosition);
    }
    
    // Create local header
    const localHdr = tokenEntry.createLocalHdr();
    
    // Write token metadata directly to file (at the end, just before central directory)
    await this.writeChunk(localHdr);
    await this.writeChunk(tokenBuffer);
    
    // Token entry is automatically added to zip.zipEntries[] by createZipEntry()
    // Since it's added last, it will appear last in the central directory
    
    console.log(`✅ Token metadata added to ZIP (${tokenBuffer.length} bytes)`);
    return tokenEntry;
  }

  /**
   * Calculate merkle root from ZIP entries (APPNOTE §6.3 v1).
   * Prefer precomputed merkleLeafV1; fall back to source payload only when needed.
   */
  private calculateMerkleRootFromEntries(entries: any[]): string | null {
    if (!entries || entries.length === 0) {
      return null;
    }

    const contentEntries: Array<{
      path: string;
      content?: Buffer;
      contentSha256?: string;
      merkleLeafV1?: string;
    }> = [];
    for (const entry of entries) {
      const filename = entry.filename || '';
      if (!filename || entry.isDirectory || isMetaInfPath(filename)) {
        continue;
      }
      const contentSha256 = entry.sha256 as string | undefined;
      const merkleLeafV1 =
        typeof entry.merkleLeafV1 === 'string' && entry.merkleLeafV1
          ? entry.merkleLeafV1
          : undefined;
      let content: Buffer | undefined;
      if (!merkleLeafV1) {
        const absPath = this.entryToPath.get(filename);
        if (absPath && fs.existsSync(absPath) && !fs.statSync(absPath).isDirectory()) {
          try {
            const bytes = fs.readFileSync(absPath);
            if (!contentSha256 || contentDigest(bytes).toString('hex') === contentSha256) {
              content = bytes;
            }
          } catch {
            // digest-only
          }
        }
      }
      if (merkleLeafV1 || content || contentSha256) {
        contentEntries.push({ path: filename, content, contentSha256, merkleLeafV1 });
      }
    }

    return merkleRootFromContentEntries(contentEntries, 'v1');
  }

  /**
   * Resolve APPNOTE §6.3 v1 Merkle root for mint / OTS / Token Service.
   * Prefer leaves from dual-hash create stream; then live zip; then source re-derive.
   */
  private async resolveMerkleRootForBlockchain(label: string): Promise<string> {
    let merkleRoot: string | null = null;

    if (this.merkleContentEntries.length > 0) {
      merkleRoot = this.computeArchiveMerkleRoot();
      if (this.options.verbose && merkleRoot) {
        console.log(
          `✅ Calculated Merkle root (v1) from ${this.merkleContentEntries.length} content entries`
        );
      }
    }

    if (!merkleRoot) {
      try {
        merkleRoot = this.zip.getMerkleRoot({ algorithm: 'v1' });
        if (!merkleRoot) {
          merkleRoot = await this.zip.getMerkleRootAsync({ algorithm: 'v1' });
        }
        if (this.options.verbose && merkleRoot) {
          console.log(`✅ Calculated Merkle root (v1) from live Zipkit entries`);
        }
      } catch {
        // fall through
      }
    }

    if (!merkleRoot) {
      let entriesForMerkle: any[] = [];
      const zipEntries = this.zip.getDirectory();
      if (zipEntries.length > 0) {
        entriesForMerkle = zipEntries;
      } else {
        try {
          if (fs.existsSync(this.archiveName)) {
            const zipkit = new ZipkitNode();
            await zipkit.loadZipFile(this.archiveName);
            try {
              merkleRoot = await zipkit.getMerkleRootAsync({ algorithm: 'v1' });
            } finally {
              try {
                await zipkit.closeFile();
              } catch {
                // ignore
              }
            }
          }
        } catch (error) {
          console.error(
            '❌ Error loading ZIP file for merkle root calculation:',
            error instanceof Error ? error.message : String(error)
          );
        }
        if (!merkleRoot) {
          entriesForMerkle = (await this.zip.getDirectory()) || [];
        }
      }
      if (!merkleRoot && entriesForMerkle.length > 0) {
        merkleRoot = this.calculateMerkleRootFromEntries(entriesForMerkle);
      }
    }

    if (!merkleRoot) {
      console.error(`❌ Error: Could not calculate merkle root for ${label}`);
      console.error(
        '   Make sure files were compressed with SHA-256 (useSHA256) so streaming v1 leaves are available.'
      );
      if (this.options.verbose) {
        console.error(`   Recorded ${this.merkleContentEntries.length} content leaves`);
      }
      exitZip(ZIP_EXIT_CODES.BAD_ARCHIVE_FORMAT);
    }

    return merkleRoot!;
  }

  private async handleTokenization(): Promise<void> {
  let tokenMeta: TokenMetadata | null = null;
  let tokenInfoEntry: any | null = null;
  let tokenServiceMetaEntry: any | null = null;
  let merkleRoot: string | null = null;
  
    if (this.options.blockchain) {
      const connectError = requireConnectionReady('Blockchain tokenization (-b)', 'wallet');
      if (connectError) {
        console.error('❌ Token Service connection not ready');
        console.error(connectError);
        if (!this.options.nonInteractive) {
          const answer = await promptUser('Continue without blockchain tokenization? (y/n): ');
          if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
            this.options.blockchain = false;
            this.options.blockchainTokenService = false;
            return;
          }
        }
        exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
      }

      const walletPasskey = getConnectionWalletKey(this.options.walletKey, false);
      
      if (!walletPasskey) {
        console.error('\n❌ Error: Wallet private key is required for blockchain operations');
        console.error('');
        console.error('   Run: neozip connect');
        console.error('');
        console.error('   Or use a one-off override:');
        console.error('   $ neozip -b -w 0x... <archive> <files>');
        console.error('');
        console.error('   Fund your Data Wallet from the Token Service:');
        console.error('   $ neozip connect fund');
        console.error('   (or get testnet ETH from https://www.coinbase.com/faucets/base-ethereum-sepolia-faucet)');
        console.error('');
        
        // Prompt user to continue without blockchain tokenization
        if (!this.options.nonInteractive) {
          const answer = await promptUser('Continue without blockchain tokenization? (y/n): ');
          if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
            log('⚠️  Continuing without blockchain tokenization (ZIP file is already created)...', this.options);
            this.options.blockchain = false;
            this.options.blockchainTokenService = false;
            return; // Skip tokenization, ZIP is already complete
          } else {
            logError('💡 Tip: Run "neozip connect" to set up your wallet');
            logError('💡 Tip: Omit blockchain flags to create ZIP without blockchain operations');
            exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
          }
        } else {
          // Non-interactive mode - exit with error
          logError('💡 Tip: Run "neozip connect" to set up your wallet');
          logError('💡 Tip: Omit blockchain flags to create ZIP without blockchain operations');
          exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
        }
      } else {
        // Wallet key is available, store it for use
        this.options.walletPasskey = walletPasskey;
      }
      
      if (this.options.debug) {
        logDebug('Tokenization process starting...', this.options);
    }
    
    // Calculate APPNOTE §6.3 v1 merkle root for tokenization
    merkleRoot = await this.resolveMerkleRootForBlockchain('tokenization');

    if (merkleRoot) {
      console.log(`\n📋 Merkle Root: ${merkleRoot}`);
      
      // Validate network
        const network = resolveNetwork(this.options.network);
      
      // Always display network when tokenization is enabled
      console.log(`🌐 Network: ${network}`);

      const accountEmail = getActiveConnection()?.email?.trim();
      if (accountEmail) {
        console.log(`📧 Account: ${accountEmail}`);
      }
      
      // Get network config for contract address and version info
      const networkConfig = getNetworkByName(network);
      let contractAddress: string;
      let networkChainId: number;
      let contractVersion: string;
      
      if (networkConfig) {
        contractAddress = networkConfig.address;
        networkChainId = networkConfig.chainId;
        // Determine contract version: v2.11+ has version in config, prior versions are "unknown"
        const versionStr = (networkConfig as any).version || '0';
        const versionNum = parseFloat(versionStr);
        contractVersion = versionNum >= 2.11 ? versionStr : 'unknown';
      } else {
        // Fallback to default (Base Sepolia)
        const defaultConfig = getContractConfig(84532);
        contractAddress = defaultConfig.address;
        networkChainId = defaultConfig.chainId;
        const versionStr = (defaultConfig as any).version || '0';
        const versionNum = parseFloat(versionStr);
        contractVersion = versionNum >= 2.11 ? versionStr : 'unknown';
      }
      
      // Display contract address and version right after network
      console.log(`📄 Contract: ${contractAddress}`);
      console.log(`🔢 Version: ${contractVersion}`);
      
      if (!isSupportedNetwork(network)) {
        const supportedNetworks = getSupportedNetworkNames();
        console.error(`❌ Error: Unsupported network: ${network}`);
        console.error(`   Currently supported networks: ${supportedNetworks.join(', ')}`);
        exitZip(ZIP_EXIT_CODES.BLOCKCHAIN_CONFIG_ERROR);
      }
        
        let minter: ZipkitMinter | null = null;
        try {
          // Initialize blockchain minter
            minter = new ZipkitMinter(merkleRoot, {
            network: network,
              walletPrivateKey: this.options.walletPasskey!,
              verbose: this.options.verbose,
              debug: this.options.verbose || this.options.debug || process.env.NEOZIP_DEBUG === 'true' // Enable debug output
          });
          
          // Start the minting process (checks duplicates, gets wallet info, estimates gas)
          console.log('🔗 Connecting to blockchain network...');
          const processResult = await Promise.race([
            minter.processMinting(),
            new Promise<never>((_, reject) => 
              setTimeout(() => reject(new Error('Network connection timeout after 30 seconds. The RPC endpoint may be slow or unreachable.')), 30000)
            )
          ]);
          
          console.log(`💳 Wallet: ${processResult.walletInfo.address}`);
          console.log(`💰 Balance: ${processResult.walletInfo.balance} ETH`);
          if (isLowWalletBalance(processResult.walletInfo.balance)) {
            console.log(`⚠️  ${formatLowBalanceFundingHint()}`);
          }
          
          // Network config already retrieved above (contractAddress and networkChainId are available)
          
          // Check if tokens already exist for this merkle root
          if (processResult.duplicateCheck.hasExistingTokens) {
            let userChoice: any;
            
              if (this.options.blockchainMint) {
              // Force mint new token
              console.log('\n🔨 Force minting new token (--blockchain-mint)');
              userChoice = { action: 'mint-new' };
              } else if (
                this.options.blockchainDefault ||
                this.options.nonInteractive ||
                !process.stdin.isTTY
              ) {
              // Auto-select default option (also used for --non-interactive / piped stdin
              // so CI and test runners never hang on "Enter your choice:")
              const modeLabel = this.options.blockchainDefault
                ? '--blockchain-default'
                : this.options.nonInteractive
                  ? '--non-interactive'
                  : 'non-TTY';
              if (processResult.duplicateCheck.userOwnedTokens.length > 0) {
                // Use the earliest token owned by user
                const earliestToken = processResult.duplicateCheck.userOwnedTokens[0];
                console.log(`\n✅ Auto-selecting existing token ID ${earliestToken.tokenId} (${modeLabel})`);
                userChoice = { action: 'use-existing', selectedToken: earliestToken };
              } else {
                // No user-owned tokens, mint new
                console.log(`\n🔨 No user-owned tokens found, minting new token (${modeLabel})`);
                userChoice = { action: 'mint-new' };
              }
            } else {
              // Present user with choices (interactive mode)
              userChoice = await getUserTokenChoice(processResult.duplicateCheck, {
                contractAddress,
                version: contractVersion
              });
            }
            
            if (userChoice.action === 'use-existing' && userChoice.selectedToken) {
              console.log(`\n✅ Using existing token ID ${userChoice.selectedToken.tokenId}`);
              
              // Create TokenMetadata from selected existing token  
                // Use a fixed timestamp for existing tokens to ensure consistency
              // Network config already retrieved above
              
              tokenMeta = {
                contractVersion: contractVersion,
                tokenId: userChoice.selectedToken.tokenId,
                contractAddress: contractAddress,
                network: processResult.walletInfo.networkName,
                networkChainId: networkChainId,
                transactionHash: userChoice.selectedToken.tokenData?.transactionHash || '',
                merkleRoot: merkleRoot,
                encryptedHash: undefined, // Currently unused
                mintedAt: '2025-01-01T00:00:00.000Z' // Fixed timestamp for existing tokens
              } as TokenMetadata;
              
              // Add token metadata to ZIP (after compression, at the end)
              console.log('\n📄 Adding token metadata to ZIP...');
                if (tokenMeta) {
                  tokenInfoEntry = await this.addTokenMetadataDirectly(tokenMeta);
                  // Token entry is automatically added to zip.zipEntries[] by addTokenMetadataDirectly() -> createZipEntry()
                }
              // Cleanup provider to allow process to exit
              minter.destroy();
              
            } else if (userChoice.action === 'mint-new') {
              // Mint new token
                const mintResult = await handleTokenMinting(minter, this.zip, this.options.nonInteractive || false, 0);
              if (mintResult.success && mintResult.tokenInfo) {
                tokenMeta = mintResult.tokenInfo;
                // Add token metadata directly to ZIP (after compression, at the end)
                console.log('\n📄 Adding token metadata to ZIP...');
                tokenInfoEntry = await this.addTokenMetadataDirectly(tokenMeta);
                // Token entry is automatically added to zip.zipEntries[] by addTokenMetadataDirectly() -> createZipEntry()
              } else {
                console.error('❌ Failed to mint new token');
                console.error('⚠️  Continuing with ZIP creation without token metadata...');
                tokenMeta = null;
                tokenInfoEntry = null;
              }
              // Cleanup provider to allow process to exit
              minter.destroy();
            } else if (userChoice.action === 'skip-tokenization') {
              // Skip tokenization - create ZIP without token metadata
              console.log('\n⏭️  Skipping tokenization - creating ZIP without token metadata');
              tokenMeta = null;
              tokenInfoEntry = null;
              // Cleanup provider to allow process to exit
              if (minter) {
                minter.destroy();
              }
            } else {
              console.log('❌ Operation cancelled by user');
              if (minter) {
                minter.destroy();
              }
              exitZip(ZIP_EXIT_CODES.TOKEN_MINT_USER_CANCELLED);
            }
          } else {
            // No existing tokens, mint new one
              const mintResult = await handleTokenMinting(minter, this.zip, this.options.nonInteractive || false, 0);
            if (mintResult.success && mintResult.tokenInfo) {
              tokenMeta = mintResult.tokenInfo;
              // Add token metadata directly to ZIP (after compression, at the end)
              console.log('\n📄 Adding token metadata to ZIP...');
              tokenInfoEntry = await this.addTokenMetadataDirectly(tokenMeta);
              // Token entry is automatically added to zip.zipEntries[] by addTokenMetadataDirectly() -> createZipEntry()
            } else {
              console.error('❌ Failed to mint new token');
              console.error('⚠️  Continuing with ZIP creation without token metadata...');
              tokenMeta = null;
              tokenInfoEntry = null;
            }
            // Cleanup provider to allow process to exit
            minter.destroy();
          }
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          console.error(`❌ Blockchain error: ${errorMessage}`);
          
          // Provide helpful guidance for timeout errors
          if (errorMessage.includes('timeout')) {
            console.error('');
            console.error('💡 Troubleshooting tips:');
            console.error('   1. Check your internet connection');
            console.error('   2. The RPC endpoint may be slow or unreachable');
            console.error('   3. Try using a different network or RPC endpoint');
            console.error('   4. Use --verbose or --debug for more details');
            console.error('');
          }
          
          console.error('⚠️  Continuing with ZIP creation without token metadata...');
          tokenMeta = null;
          tokenInfoEntry = null;
        } finally {
          // Always cleanup provider to allow process to exit, even on error
          // Note: Some paths already call destroy() above, but this ensures cleanup on all paths
          if (minter) {
            try {
              minter.destroy();
            } catch (error) {
              // Ignore errors during cleanup
            }
          }
        }
    }
    } else if (this.options.blockchainTokenService) {
    // Handle Token Service timestamp for blockchain
    if (this.options.debug) {
      logDebug('Token Service process starting...', this.options);
    }

    console.log('🔗 Token Service: Creating timestamp proof on blockchain...');

    // Calculate merkle root (APPNOTE §6.3 v1)
    const merkleRoot = await this.resolveMerkleRootForBlockchain('Token Service');

    if (merkleRoot) {
      console.log(`📋 Merkle Root: ${merkleRoot}`);

      await ensureFreshTokenServiceToken();
      const setupError = requireConnectionReady('Blockchain timestamp (-ts)');
      if (setupError) {
        console.error('❌ Token Service not ready');
        console.error(setupError);
        exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
      }

      const tsRuntime = getTokenServiceRuntimeOptions(this.options.verbose);
      if (!tsRuntime) {
        console.error('❌ Token Service credentials missing from connection store');
        console.error(requireConnectionReady('Blockchain timestamp (-ts)') ?? 'Run: neozip connect');
        exitZip(ZIP_EXIT_CODES.PARAMETER_ERROR);
      }

      const recipientEmail = tsRuntime.recipientEmail;
      const serverUrl = tsRuntime.serverUrl;
      const network = resolveNetwork(this.options.network);
      const chainId = getChainIdByName(network) ?? undefined;

      console.log('🔗 Submitting hash digest to Token Service...');
      console.log(`   Token Service: ${serverUrl}`);
      console.log(`🌐 Network: ${network}${chainId != null ? ` (${chainId})` : ''}`);
      console.log(`📧 Email: ${recipientEmail}`);

      try {
        const tokenServiceMetadata = await createTokenServiceTimestamp(merkleRoot, {
          recipientEmail,
          serverUrl,
          chainId,
          debug: this.options.verbose
        });

        if (!tokenServiceMetadata) {
          throw new Error('Failed to create Token Service timestamp');
        }

        console.log('📄 Token Service metadata prepared');

        const metaEntry = createTimestampMetadataEntry(this.zip, tokenServiceMetadata);

        if (metaEntry) {
          // createTimestampMetadataEntry sets filename based on status (TS-SUBMIT.NZIP or TIMESTAMP.NZIP)
          metaEntry.cmpMethod = 0; // STORED
          metaEntry.compressedSize = metaEntry.fileBuffer?.length || metaEntry.uncompressedSize || 0;

          if (this.options.verbose) {
            console.log(`📂 Final timestamp entry: ${metaEntry.filename}`);
            console.log(`📏 Final timestamp entry size: ${metaEntry.fileBuffer?.length || metaEntry.uncompressedSize || 0} bytes`);
          }
          console.log('✅ Token Service proof created and queued for inclusion');
          const isConfirmed = (metaEntry.filename || '').includes('TIMESTAMP') && !(metaEntry.filename || '').includes('TS-SUBMIT');
          console.log(isConfirmed
            ? '   Timestamp proof is recorded on the blockchain.'
            : '   Timestamp proof will be recorded on the blockchain once confirmed.');

          metaEntry.localHdrOffset = this.currentPosition;

          if (this.zipWriter) {
            this.zipWriter.entryPositions.set(metaEntry.filename, this.currentPosition);
          }

          const localHdr = metaEntry.createLocalHdr();

          if (this.options.verbose) {
            log(`📝 Writing Token Service entry: ${metaEntry.filename} at offset ${this.currentPosition}`, this.options);
            log(`📊 Token Service entry size: ${metaEntry.fileBuffer?.length || 0} bytes`, this.options);
          }

          await this.writeChunk(localHdr);
          if (metaEntry.fileBuffer) {
            await this.writeChunk(metaEntry.fileBuffer);
          }

          tokenServiceMetaEntry = metaEntry;
        } else {
          console.warn('⚠️  Warning: Failed to create Token Service metadata entry');
        }
      } catch (error) {
        if (error instanceof MembershipRequiredError) {
          console.error('❌ Failed to create Token Service proof:', error.message);
          console.error(formatMembershipRequiredGuidance({
            amountUsd: error.amountUsd,
            hint: error.hint,
            origin: serverUrl,
          }));
          throw error;
        }
        const errorMessage = error instanceof Error ? error.message : String(error);
        console.error('❌ Failed to create Token Service proof:', errorMessage);
        if (
          errorMessage.toLowerCase().includes('membership') ||
          errorMessage.toLowerCase().includes('production membership')
        ) {
          console.error(formatMembershipRequiredGuidance({ origin: serverUrl }));
          throw error;
        }
        const isValidationOrEmailError =
          errorMessage.toLowerCase().includes('validation') ||
          errorMessage.toLowerCase().includes('email') ||
          errorMessage.toLowerCase().includes('verify');
        if (isValidationOrEmailError) {
          console.error('');
          console.error(`   Email used: ${recipientEmail}`);
          console.error('');
          console.error('💡 Token Service requires a verified email. Run:');
          console.error('   neozip connect');
          console.error('');
        }
        throw error;
      }
    }
  }
  }

  private async finalize(): Promise<void> {
    // Write central directory via streaming file writer (chunked path).
    // Use ZipkitNode's writeCentralDirectory() and writeEndOfCentralDirectory() methods
    if (!this.zipWriter) {
      throw new Error('ZIP writer not initialized for finalization');
    }
    
    // Get entries - for new ZIPs, use zip.getDirectory(); for updates, use getDirectory()
    // IMPORTANT: getDirectory() contains entries in the EXACT order they were written to the ZIP file
    // Files are written first during compression, then token metadata is added at the end
    // So getDirectory() already has the correct order - use it as-is without reordering
    let zipEntries: any[] = [];
    const currentEntries = this.zip.getDirectory();
    if (currentEntries.length > 0) {
      // New ZIP creation - use getDirectory() in the exact order they were written
      // This matches the data section order: files first, then metadata last
      zipEntries = [...currentEntries];
    } else {
      // Update mode - get entries from loaded ZIP
      zipEntries = await this.zip.getDirectory() || [];
    }
    
    // Write central directory using ZipkitNode method
    const centralDirOffset = this.zipWriter.currentPosition;
    if (this.options.verbose) {
      log(`📊 Central directory starts at offset: ${centralDirOffset}`, this.options);
      log(`📁 Writing ${zipEntries.length} central directory entries`, this.options);
    }
    
    const centralDirSize = await this.zip.writeCentralDirectory(
      this.zipWriter,
      zipEntries,
      {
        archiveComment: this.options.archiveComment,
        onProgress: (entry) => {
          if (this.options.verbose) {
            log(`📝 Writing central dir entry: ${entry.filename}`, this.options);
            log(`📊 Entry localHdrOffset: ${entry.localHdrOffset}`, this.options);
          }
        }
      }
    );
    
    // Update currentPosition from zipWriter
    this.currentPosition = this.zipWriter.currentPosition;
    
    // Write end of central directory using ZipkitNode method
    if (this.options.verbose) {
      log(`📝 Writing end of central directory`, this.options);
      log(`📊 Central directory size: ${centralDirSize} bytes`, this.options);
      log(`📊 Total file size: ${this.currentPosition} bytes (before EOCD)`, this.options);
    }
    
    await this.zip.writeEndOfCentralDirectory(
      this.zipWriter,
      zipEntries.length,
      centralDirSize,
      centralDirOffset,
      this.options.archiveComment
    );
    
    // Update currentPosition from zipWriter
    this.currentPosition = this.zipWriter.currentPosition;
    
    // Close the output stream
    await this.closeOutput();
    
    // Atomically move temp file to final location
    if (!this.tempArchiveName) {
      throw new Error('Temp archive name not initialized');
    }
    
    if (!fs.existsSync(this.tempArchiveName)) {
      throw new Error(`Temporary file not found: ${this.tempArchiveName}`);
    }
    
    // Overwrites an existing file atomically, also when the temp dir is on another filesystem
    moveFileSync(this.tempArchiveName, this.archiveName);
    
    // Clean up temp file immediately after successful move (should already be moved, but ensure)
    if (fs.existsSync(this.tempArchiveName)) {
      try {
        fs.unlinkSync(this.tempArchiveName);
      } catch {
        // Ignore cleanup errors - file may have already been moved
      }
    }
    
    // Apply old timestamp if requested (on final file)
    if (this.options.oldTimestamp) {
      try {
          const oldestTime = await findOldestEntryTime(this.zip);
        if (oldestTime) {
          fs.utimesSync(this.archiveName, oldestTime, oldestTime);
          if (this.options.verbose) {
            log(`📅 Set archive timestamp to oldest entry: ${oldestTime.toISOString()}`, this.options);
          }
        }
      } catch (error) {
        if (this.options.verbose) {
          log(`⚠️  Warning: Could not set old timestamp: ${error instanceof Error ? error.message : String(error)}`, this.options);
        }
      }
    }
  }

  private cleanupFileDescriptors(): void {
    for (const [filePath, fd] of this.fdCache.entries()) {
      try {
        fs.closeSync(fd);
      } catch (error) {
        // Ignore errors during cleanup
      }
    }
    this.fdCache.clear();
  }

}

/**
 * Resolve the local package `neounzip` binary so create-time integrity tests
 * use the same version as this CLI (not a stale global install on PATH).
 */
function resolveLocalNeounzipBin(): string {
  let dir = __dirname;
  for (let i = 0; i < 6; i++) {
    const candidate = path.join(dir, 'bin', 'neounzip');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  // Fall back to PATH (installed package / CI image)
  return 'neounzip';
}

/**
 * Test the integrity of a ZIP archive using neounzip
 */
export async function testArchiveIntegrity(archiveName: string, options: ZipOptions): Promise<boolean> {
  try {
    // Always show when integrity testing starts
    log(`\n🧪 Testing archive integrity: ${archiveName}`, options);
    if (options.blockchainTokenService) {
      log(`   (Validating file integrity only; timestamp not yet confirmed on blockchain)`, options);
    }

    // Import child_process for shelling out
    const { spawn } = require('child_process');
    const neounzipCommand = resolveLocalNeounzipBin();
    
    return new Promise((resolve) => {
      // Create-time integrity: CRC / decryption / SHA only (no on-chain / Merkle).
      // Merkle needs full extract + is covered by -b/-ts flow separately.
      const args: string[] = ['-t', '--skip-blockchain'];
      
      // Add password if encryption is enabled
      if (options.encrypt && options.password && options.password !== 'PROMPT') {
        args.push('-P', options.password);
      }
      
      args.push(archiveName);
      
      // Run neounzip with -t (test) flag
      const neounzip = spawn(neounzipCommand, args, {
        stdio: ['pipe', 'pipe', 'pipe']
      });

      let stdout = '';
      let stderr = '';
      let fileCount = 0;
      let testResults: string[] = [];

      neounzip.stdout.on('data', (data: Buffer) => {
        const output = data.toString();
        stdout += output;
        
        // Parse the output to extract file testing information
        const lines = output.split('\n');
        for (const line of lines) {
          // Look for lines like "testing: filename ...OK SHA-256" or "testing: filename ...OK"
          if (line.includes('testing:') && line.includes('...OK')) {
            fileCount++;
            testResults.push(line.trim());
          }
        }
      });

      neounzip.stderr.on('data', (data: Buffer) => {
        stderr += data.toString();
      });

      neounzip.on('close', (code: number) => {
        if (code === 0) {
          // Show detailed integrity test results
          if (fileCount > 0) {
            log(`📊 Testing ${fileCount} file(s):`, options);
            testResults.forEach(result => {
              log(`   ${result}`, options);
            });
          }
          
          // Look for summary line like "No errors detected in compressed data of X files"
          const summaryMatch = stdout.match(/No errors detected in compressed data of (\d+) files?/);
          if (summaryMatch) {
            log(`✅ Archive integrity test passed - ${summaryMatch[1]} files verified`, options);
          } else {
            log(`✅ Archive integrity test passed`, options);
          }
          // For Token Service: clarify that timestamp is not validated and not minted
          if (options.blockchainTokenService) {
            log(`   Note: File integrity validated. Timestamp is pending (not yet confirmed on blockchain).`, options);
          }
          
          resolve(true);
        } else {
          log(`❌ Archive integrity test failed (exit code: ${code})`, options);
          if (stderr) {
            log(`Error output: ${stderr}`, options);
          }
          if (stdout && options.verbose) {
            log(`Output: ${stdout.slice(-500)}`, options);
          }
          resolve(false);
        }
      });

      neounzip.on('error', (error: Error) => {
        log(`❌ Failed to run integrity test: ${error.message}`, options);
        resolve(false);
      });
    });
  } catch (error) {
    log(`❌ Error during integrity test: ${error instanceof Error ? error.message : String(error)}`, options);
    return false;
  }
}

/**
 * Creates the end of central directory record manually
 * @param totalEntries - Total number of entries in the ZIP
 * @param centralDirSize - Size of central directory
 * @param centralDirOffset - Offset to central directory
 * @param archiveComment - Optional archive comment
 * @returns Buffer containing end of central directory record
 */
function createEndOfCentralDirRecord(totalEntries: number, centralDirSize: number, centralDirOffset: number, archiveComment: string = ''): Buffer {
  const commentBytes = Buffer.from(archiveComment, 'utf8');
  const commentLength = Math.min(commentBytes.length, 0xFFFF); // Max 65535 bytes
  
  const buffer = Buffer.alloc(22 + commentLength);
  let offset = 0;
  
  // End of central directory signature (4 bytes)
  buffer.writeUInt32LE(0x06054b50, offset);
  offset += 4;
  
  // Number of this disk (2 bytes)
  buffer.writeUInt16LE(0, offset);
  offset += 2;
  
  // Number of the disk with the start of the central directory (2 bytes)
  buffer.writeUInt16LE(0, offset);
  offset += 2;
  
  // Total number of entries in the central directory on this disk (2 bytes)
  buffer.writeUInt16LE(totalEntries, offset);
  offset += 2;
  
  // Total number of entries in the central directory (2 bytes)
  buffer.writeUInt16LE(totalEntries, offset);
  offset += 2;
  
  // Size of the central directory (4 bytes)
  buffer.writeUInt32LE(centralDirSize, offset);
  offset += 4;
  
  // Offset of start of central directory with respect to the starting disk number (4 bytes)
  buffer.writeUInt32LE(centralDirOffset, offset);
  offset += 4;
  
  // ZIP file comment length (2 bytes)
  buffer.writeUInt16LE(commentLength, offset);
  offset += 2;
  
  // ZIP file comment (variable length)
  if (commentLength > 0) {
    commentBytes.copy(buffer, offset, 0, commentLength);
  }
  
  return buffer;
}

/**
 * Upgrade existing ZIP file for tokenization by adding SHA-256 hashes to entries
 * that don't have them, preserving original compression methods
 */
export async function upgradeZipForTokenization(
  inputZipPath: string,
  options: ZipOptions
): Promise<void> {
  const os = require('os');
  
  log(`\n🔧 Upgrading ZIP file for tokenization: ${inputZipPath}`, options);
  
  // Validate input file exists
  if (!fs.existsSync(inputZipPath)) {
    exitZip(ZIP_EXIT_CODES.CANT_FIND_ARCHIVE, `Error: Input ZIP file not found: ${inputZipPath}`);
  }
  
  // Determine output file path (final destination)
  let outputZipPath: string;
  if (options.overwrite) {
    outputZipPath = inputZipPath;
    log(`   Output: ${outputZipPath} (overwriting input)`, options);
  } else {
    const inputDir = path.dirname(inputZipPath);
    const inputBase = path.basename(inputZipPath, path.extname(inputZipPath));
    const inputExt = path.extname(inputZipPath);
    outputZipPath = path.join(inputDir, `${inputBase}-tokenized${inputExt}`);
    log(`   Output: ${outputZipPath}`, options);
  }
  
  // Create temporary file path for atomic operation (even when overwriting)
  const tempDir = options.tempPath || os.tmpdir();
  // Ensure temp directory exists
  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
  }
  const tempOutputPath = path.join(tempDir, `${path.basename(outputZipPath)}.tmp.${Date.now()}`);
  
  // Load existing ZIP
  const sourceZip = new ZipkitNode();
  await sourceZip.loadZipFile(inputZipPath);
  const entries = await sourceZip.getDirectory();
  
  if (!entries || entries.length === 0) {
    exitZip(ZIP_EXIT_CODES.BAD_ARCHIVE_FORMAT, 'Error: ZIP file is empty or invalid');
  }
  
  log(`   Found ${entries.length} entries in ZIP`, options);
  
  // Check for existing token metadata (ignore per requirement 3a)
  const hasTokenMetadata = entries.some((e: any) => entryFilenameEquals(e.filename, TOKENIZED_METADATA, TOKEN_NZIP_LEGACY));
  if (hasTokenMetadata && options.verbose) {
    log(`   Note: ZIP already contains token metadata (will create new token)`, options);
  }
  
  // Process entries: extract if missing SHA-256, calculate hash, preserve compression
  const processedEntries: Array<{ entry: ZipEntry; compressedData: Buffer; uncompressedData?: Buffer }> = [];
  const merkleContentEntries: Array<{
    path: string;
    content?: Buffer;
    contentSha256?: string;
    merkleLeafV1?: string;
  }> = [];
  let tempFiles: string[] = [];
  
  try {
    for (const entry of entries) {
      const filename = entry.filename || '';
      
      // Skip metadata entries and directories
      if (entryFilenameEquals(filename, TOKENIZED_METADATA, TOKEN_NZIP_LEGACY) || 
          entryFilenameEquals(filename, TIMESTAMP_OTS, TS_SUBMIT_OTS, SUBMIT_METADATA, TIMESTAMP_METADATA) ||
          entry.isDirectory ||
          isMetaInfPath(filename)) {
        continue;
      }
      
      // Check if entry needs SHA-256 hash; always extract payload for APPNOTE §6.3 v1 leaf
      let needsHash = !entry.sha256;
      let uncompressedData: Buffer | undefined;
      
      // Extract / integrity-test so dual-hash fills sha256 + merkleLeafV1 when possible
      {
        if (options.verbose) {
          if (needsHash) {
            log(`   Processing: ${filename} (calculating SHA-256 / Merkle leaf...)`, options);
          } else {
            log(`   Processing: ${filename} (streaming Merkle v1 leaf...)`, options);
          }
        }
        
        // Check if encrypted (requirement 5c: error if cannot process)
        if ((entry as any).isEncrypted) {
          if (!options.password) {
            exitZip(
              ZIP_EXIT_CODES.BAD_ARCHIVE_FORMAT,
              `Error: Entry "${filename}" is encrypted but no password provided. Use -P or --password option.`
            );
          }
          // Set password on source ZIP for decryption
          (sourceZip as any).password = options.password;
        }
        
        // Extract entry to get uncompressed data (also dual-hashes → merkleLeafV1)
        try {
          // Check if ZIP is file-based or buffer-based
          const isFileBased = (sourceZip as any).fileHandle !== undefined;
          
          if (isFileBased) {
            // File-based: extract to temp file (streaming dual-hash on kit path)
            const tempFile = path.join(tempDir, `neozip-upgrade-${Date.now()}-${filename.replace(/[^a-zA-Z0-9]/g, '_')}`);
            tempFiles.push(tempFile);
            await sourceZip.extractToFile(entry, tempFile, { skipHashCheck: false });
            // Prefer leaf on entry; payload only if leaf missing (re-read once)
            if (!entry.merkleLeafV1) {
              uncompressedData = fs.readFileSync(tempFile);
            }
          } else {
            // Buffer-based: extract directly
            const extracted = await sourceZip.extract(entry, false);
            if (!extracted) {
              exitZip(
                ZIP_EXIT_CODES.READ_ERROR,
                `Error: Failed to extract entry "${filename}"`
              );
            }
            uncompressedData = extracted;
          }
        } catch (error) {
          const errorMsg = error instanceof Error ? error.message : String(error);
          exitZip(
            ZIP_EXIT_CODES.READ_ERROR,
            `Error: Failed to extract entry "${filename}": ${errorMsg}`
          );
        }
        
        // Calculate / confirm SHA-256 hash
        if (uncompressedData) {
          const hashHex = sha256(uncompressedData);
          if (needsHash) {
            entry.sha256 = hashHex;
          }
          if (options.verbose) {
            log(`     SHA-256: ${hashHex.substring(0, 16)}...`, options);
          }
        } else if (entry.sha256 && options.verbose) {
          log(`     SHA-256: ${entry.sha256.substring(0, 16)}... (stream leaf)`, options);
        }
      }
      
      // Read compressed data from original ZIP (preserve compression)
      let compressedData: Buffer;
      try {
        const isFileBased = (sourceZip as any).fileHandle !== undefined;
        
        if (isFileBased) {
          // Read local header to find data offset
          const localHeaderBuffer = Buffer.alloc(30);
          await (sourceZip as any).fileHandle.read(localHeaderBuffer, 0, 30, entry.localHdrOffset);
          
          if (localHeaderBuffer.readUInt32LE(0) !== 0x04034b50) {
            exitZip(ZIP_EXIT_CODES.BAD_ARCHIVE_FORMAT, `Error: Invalid local header for entry "${filename}"`);
          }
          
          const filenameLength = localHeaderBuffer.readUInt16LE(26);
          const extraFieldLength = localHeaderBuffer.readUInt16LE(28);
          const dataStart = entry.localHdrOffset + 30 + filenameLength + extraFieldLength;
          
          // Read compressed data
          compressedData = Buffer.alloc(entry.compressedSize);
          await (sourceZip as any).fileHandle.read(compressedData, 0, entry.compressedSize, dataStart);
        } else {
          // Buffer-based: parse local header and read compressed data
          const buffer = (sourceZip as any).ensureBuffer();
          compressedData = sourceZip.parseLocalHeader(entry, buffer);
        }
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        exitZip(
          ZIP_EXIT_CODES.READ_ERROR,
          `Error: Failed to read compressed data for entry "${filename}": ${errorMsg}`
        );
      }
      
      // Store processed entry with compressed data
      processedEntries.push({ entry, compressedData, uncompressedData });
      
      // APPNOTE §6 leaf (prefer merkleLeafV1 from stream; payload only if needed)
      if (entry.merkleLeafV1 || entry.sha256) {
        merkleContentEntries.push({
          path: filename,
          content: uncompressedData,
          contentSha256: entry.sha256 || undefined,
          merkleLeafV1: entry.merkleLeafV1 || undefined,
        });
      }
    }
    
    // Calculate merkle root (APPNOTE §6.3 v1)
    const merkleRoot = merkleRootFromContentEntries(merkleContentEntries, 'v1');
    if (!merkleRoot) {
      exitZip(ZIP_EXIT_CODES.BAD_ARCHIVE_FORMAT, 'Error: Failed to calculate merkle root (no content files found)');
    }
    
    log(`   Calculated merkle root (v1): ${merkleRoot.substring(0, 16)}...`, options);
    
    // Rebuild ZIP with updated entries (write to temp file first for atomic operation)
    log(`   Rebuilding ZIP with updated entries...`, options);
    const outputZip = new ZipkitNode();
    const writer = await outputZip.initializeZipFile(tempOutputPath);
    
    try {
      let currentOffset = 0;
      
      // Write all entries with updated SHA-256 hashes
      for (const { entry, compressedData } of processedEntries) {
        // Create new entry with same properties but updated SHA-256
        const newEntry = new ZipEntry(entry.filename || '', null, false);
        Object.assign(newEntry, {
          filename: entry.filename,
          cmpMethod: entry.cmpMethod,
          compressedSize: entry.compressedSize,
          uncompressedSize: entry.uncompressedSize,
          crc: entry.crc,
          sha256: entry.sha256,
          timeDateDOS: entry.timeDateDOS,
          lastModTimeDate: entry.lastModTimeDate,
          comment: entry.comment,
          isDirectory: entry.isDirectory,
          isEncrypted: (entry as any).isEncrypted,
          encryptionMethod: (entry as any).encryptionMethod,
          uid: entry.uid,
          gid: entry.gid,
          isSymlink: entry.isSymlink,
          linkTarget: entry.linkTarget,
          universalTime: entry.universalTime
        });
        
        // Create local header
        const localHeader = newEntry.createLocalHdr();
        newEntry.localHdrOffset = currentOffset;
        
        // Write local header
        await new Promise<void>((resolve, reject) => {
          writer.outputStream.write(localHeader, (error) => {
            if (error) {
              reject(error);
            } else {
              writer.currentPosition += localHeader.length;
              resolve();
            }
          });
        });
        currentOffset += localHeader.length;
        
        // Write compressed data (preserved from original)
        await new Promise<void>((resolve, reject) => {
          writer.outputStream.write(compressedData, (error) => {
            if (error) {
              reject(error);
            } else {
              writer.currentPosition += compressedData.length;
              currentOffset += compressedData.length;
              resolve();
            }
          });
        });
      }
      
      // Mint new token before finalizing ZIP (so we can add metadata)
      // Check for wallet passkey - don't show error yet
      const walletPasskey = getConnectionWalletKey(options.walletKey, false);
      
      if (!walletPasskey) {
        // Show error message and prompt user
        console.error('❌ Error: Wallet private key is required for blockchain operations');
        console.error('');
        console.error('   Run: neozip connect');
        console.error('');
        console.error('   Or use a one-off override:');
        console.error('   $ neozip --upgrade -w 0x... <archive>');
        console.error('');
        console.error('   Fund your Data Wallet from the Token Service:');
        console.error('   $ neozip connect fund');
        console.error('   (or get testnet ETH from https://www.coinbase.com/faucets/base-ethereum-sepolia-faucet)');
        console.error('');
        
        // Prompt user to continue without blockchain tokenization
        if (!options.nonInteractive) {
          const answer = await promptUser('Continue upgrade without blockchain tokenization? (y/n): ');
          if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
            log('⚠️  Continuing upgrade without blockchain tokenization (SHA-256 hashes will be added)...', options);
            // Skip token minting - ZIP will be upgraded with SHA-256 hashes but no token metadata
          } else {
            logError('💡 Tip: Run "neozip connect" to set up your wallet');
            exitZip(ZIP_EXIT_CODES.BLOCKCHAIN_CONFIG_ERROR);
          }
        } else {
          // Non-interactive mode - exit with error
          logError('💡 Tip: Run "neozip connect" to set up your wallet');
          exitZip(ZIP_EXIT_CODES.BLOCKCHAIN_CONFIG_ERROR);
        }
      }
      
      // Only mint token if wallet passkey is available
      if (walletPasskey) {
        log(`   Minting new token on blockchain...`, options);
        
        const network = resolveNetwork(options.network);
        if (!isSupportedNetwork(network)) {
          exitZip(ZIP_EXIT_CODES.BLOCKCHAIN_CONFIG_ERROR, `Error: Unsupported network: ${network}`);
        }
        
        const minter = new ZipkitMinter(merkleRoot, {
          network,
          walletPrivateKey: walletPasskey,
          verbose: options.verbose,
          debug: options.debug,
          rpcUrlIndex: 0
        });
        
        // Create a temporary ZipkitNode instance for handleTokenMinting
        // (it needs a zip instance, but we'll add metadata manually)
        const tempZip = new ZipkitNode();
        const mintResult = await handleTokenMinting(minter, tempZip, options.nonInteractive || false, 0);
        
        if (mintResult.success && mintResult.tokenInfo) {
          // Add token metadata entry before central directory
          const tokenContent = JSON.stringify(mintResult.tokenInfo, null, 2);
          const tokenBuffer = Buffer.from(tokenContent, 'utf8');
          const tokenEntry = new ZipEntry(TOKENIZED_METADATA, null, false);
          tokenEntry.timeDateDOS = tokenEntry.setDateTime(new Date());
          tokenEntry.compressedSize = tokenBuffer.length;
          tokenEntry.uncompressedSize = tokenBuffer.length;
          tokenEntry.cmpMethod = 0; // STORED
          tokenEntry.crc = crc32(tokenBuffer);
          tokenEntry.localHdrOffset = currentOffset;
          
          // Write token metadata entry
          const tokenLocalHeader = tokenEntry.createLocalHdr();
          await new Promise<void>((resolve, reject) => {
            writer.outputStream.write(tokenLocalHeader, (error) => {
              if (error) {
                reject(error);
              } else {
                writer.currentPosition += tokenLocalHeader.length;
                resolve();
              }
            });
          });
          currentOffset += tokenLocalHeader.length;
          
          await new Promise<void>((resolve, reject) => {
            writer.outputStream.write(tokenBuffer, (error) => {
              if (error) {
                reject(error);
              } else {
                writer.currentPosition += tokenBuffer.length;
                currentOffset += tokenBuffer.length;
                resolve();
              }
            });
          });
          
          // Add token entry to processed entries for central directory
          processedEntries.push({ entry: tokenEntry, compressedData: tokenBuffer });
          
          // Clean up minter
          minter.destroy();
          
          log(`   ✓ Token minted successfully!`, options);
          log(`   ✓ Token ID: ${mintResult.tokenInfo.tokenId}`, options);
          log(`   ✓ Transaction: ${mintResult.tokenInfo.transactionHash}`, options);
        } else {
          // Clean up minter
          minter.destroy();
          
          log(`   ⚠️  Token minting failed, but ZIP upgrade will continue`, options);
        }
      } else {
        log(`   ⚠️  Skipping blockchain tokenization (no wallet key provided)`, options);
      }
      
      // Write central directory (including token entry if minting succeeded)
      const finalCentralDirOffset = currentOffset;
      let finalCentralDirSize = 0;
      
      for (const { entry } of processedEntries) {
        const newEntry = new ZipEntry(entry.filename || '', null, false);
        Object.assign(newEntry, {
          filename: entry.filename,
          cmpMethod: entry.cmpMethod,
          compressedSize: entry.compressedSize,
          uncompressedSize: entry.uncompressedSize,
          crc: entry.crc,
          sha256: entry.sha256,
          timeDateDOS: entry.timeDateDOS,
          lastModTimeDate: entry.lastModTimeDate,
          comment: entry.comment,
          isDirectory: entry.isDirectory,
          localHdrOffset: entry.localHdrOffset,
          uid: entry.uid,
          gid: entry.gid,
          isSymlink: entry.isSymlink,
          linkTarget: entry.linkTarget,
          universalTime: entry.universalTime
        });
        
        const centralDirEntry = newEntry.centralDirEntry();
        await new Promise<void>((resolve, reject) => {
          writer.outputStream.write(centralDirEntry, (error) => {
            if (error) {
              reject(error);
            } else {
              writer.currentPosition += centralDirEntry.length;
              finalCentralDirSize += centralDirEntry.length;
              currentOffset += centralDirEntry.length;
              resolve();
            }
          });
        });
      }
      
      // Write end of central directory
      await outputZip.writeEndOfCentralDirectory(
        writer,
        processedEntries.length,
        finalCentralDirSize,
        finalCentralDirOffset,
        '' // No comment
      );
      
      // Finalize ZIP file
      await outputZip.finalizeZipFile(writer);
      
      // Atomically move temp file to final location
      if (!fs.existsSync(tempOutputPath)) {
        throw new Error(`Temporary file not found: ${tempOutputPath}`);
      }
      
      // Overwrites an existing file atomically, also when the temp dir is on another filesystem
      moveFileSync(tempOutputPath, outputZipPath);
      
      // Clean up temp file immediately after successful move
      if (fs.existsSync(tempOutputPath)) {
        try {
          fs.unlinkSync(tempOutputPath);
        } catch {
          // Ignore cleanup errors - file may have already been moved
        }
      }
      
      log(`   ✓ ZIP rebuilt successfully`, options);
    } catch (error) {
      // Clean up temp output file on error
      if (fs.existsSync(tempOutputPath)) {
        try {
          fs.unlinkSync(tempOutputPath);
        } catch {
          // Ignore cleanup errors
        }
      }
      throw error;
    }
    
    log(`\n✅ ZIP upgrade completed successfully!`, options);
    log(`   Output: ${outputZipPath}`, options);
    
  } finally {
    // Clean up temporary extraction files
    for (const tempFile of tempFiles) {
      try {
        if (fs.existsSync(tempFile)) {
          fs.unlinkSync(tempFile);
        }
      } catch {
        // Ignore cleanup errors
      }
    }
    
    // Ensure temp output file is cleaned up if it still exists (error case)
    if (fs.existsSync(tempOutputPath)) {
      try {
        fs.unlinkSync(tempOutputPath);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}


