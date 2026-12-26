/**
 * Type definitions for NeoZip CLI
 */

export interface ZipOptions {
  verbose: boolean;
  quiet: boolean;
  level?: number;
  // Blockchain options
  blockchain?: boolean;
  blockchainTokenService?: boolean;
  blockchainDefault?: boolean;
  blockchainMint?: boolean;
  network?: string;
  walletPasskey?: string;
  walletKey?: string;
  compression?: 'zstd' | 'deflate';
  blockSize?: number;
  enableProgress?: boolean;
  progress?: boolean;
  encrypt?: boolean;
  password?: string;
  encryptionMethod?: 'pkzip' | 'aes256';
  exclude?: string[];
  include?: string[];
  /** @deprecated Ignored — CLI always uses file/chunked streaming (Rust-aligned). */
  inMemory?: boolean;
  recurse?: boolean;
  junkPaths?: boolean;
  update?: boolean;
  freshen?: boolean;
  move?: boolean;
  delete?: boolean;
  deleteFiles?: string[];
  stdinFilenames?: boolean;
  archiveComment?: string;
  commentFile?: string;
  interactiveComments?: boolean;
  fileCommentsOnly?: boolean;
  suffixes?: string[];
  debug?: boolean;
  showFiles?: boolean;
  toCrlf?: boolean;
  fromCrlf?: boolean;
  preservePerms?: boolean;
  symlinks?: boolean;
  hardLinks?: boolean;
  oldTimestamp?: boolean;
  tempPath?: string;
  testIntegrity?: boolean;
  nonInteractive?: boolean;
  upgrade?: boolean;
  overwrite?: boolean;
  // InfoZip-compatible legacy archive mode (deflate/store + PKZIP, no NeoZip extensions)
  legacy?: boolean;
  // Preview the operation without writing anything
  dryRun?: boolean;
}

/**
 * End of Central Directory record information
 */
export interface EOCDInfo {
  entriesOnDisk: number;
  totalEntries: number;
  cdSize: number;
  cdOffset: number;
  commentLength: number;
  isZip64Marker: boolean;
}

/**
 * ZIP64 End of Central Directory record information
 */
export interface ZIP64EOCDInfo {
  totalEntries: bigint;
  cdSize: bigint;
  cdOffset: bigint;
}

