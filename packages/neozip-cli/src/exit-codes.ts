/**
 * Exit Codes for NeoZip Applications
 * 
 * Standardized exit codes matching InfoZip conventions for compatibility
 * and consistency across neozip, neounzip, and neolist applications.
 */

import { isJsonOutput, emitError } from './cli/output';

/**
 * Exit codes for NEOZIP application
 * Based on InfoZip ZIP exit codes
 */
export const ZIP_EXIT_CODES = {
  SUCCESS: 0,                    // Normal (no errors)
  UNEXPECTED_END: 2,             // Unexpected end of ZIP file
  STRUCTURAL_ERROR: 3,           // Structural error in ZIP file
  MEMORY_ERROR: 4,               // Memory allocation error
  WRITE_ERROR: 5,                // Write error (disk full?)
  CANT_CREATE_FILE: 6,           // Can't create file
  CANT_CREATE_DIR: 7,            // Can't create directory
  USER_INTERRUPT: 9,             // User interrupt (Ctrl-C)
  PARAMETER_ERROR: 10,           // Parameter error
  NO_FILES_MATCHED: 11,         // No files matched pattern
  BAD_ARCHIVE_FORMAT: 12,       // Bad archive format
  CANT_OPEN_ARCHIVE: 13,         // Can't open archive
  READ_ERROR: 14,                // Read error
  CANT_WRITE_ARCHIVE: 15,       // Can't write archive
  CANT_FIND_ARCHIVE: 18,         // Can't find archive
  // NeoZip-specific exit codes (20-49)
  TOKEN_MINT_FAILED: 20,         // Token minting failed (non-fatal, ZIP created without token)
  TOKEN_MINT_TIMEOUT: 21,        // Token minting timeout
  TOKEN_MINT_NETWORK_ERROR: 22,  // Token minting network/RPC error
  TOKEN_MINT_INSUFFICIENT_BALANCE: 23, // Insufficient balance for token minting
  TOKEN_MINT_GAS_ERROR: 24,      // Gas estimation/submission error
  TOKEN_MINT_USER_CANCELLED: 25, // User cancelled token minting
  BLOCKCHAIN_CONFIG_ERROR: 26,   // Blockchain configuration error (wallet, network)
  OTS_CREATE_FAILED: 27,         // OpenTimestamp creation failed
  OTS_MERKLE_ERROR: 28,          // OpenTimestamp merkle root calculation error
} as const;

/**
 * Exit codes for NEOUNZIP application
 * Based on InfoZip UNZIP exit codes
 */
export const UNZIP_EXIT_CODES = {
  SUCCESS: 0,                    // Success
  WARNING: 1,                   // Warning errors (but completed)
  ZIP_FORMAT_ERROR: 2,          // Generic ZIP format error
  SEVERE_ZIP_ERROR: 3,          // Severe ZIP format error
  MEMORY_ERROR: 4,              // Memory allocation error
  MEMORY_PASSWORD_ERROR: 5,     // Memory/password error
  MEMORY_DECOMPRESS_ERROR: 6,   // Memory error during decompression
  MEMORY_INMEMORY_ERROR: 7,     // Memory error (in-memory decompression)
  FILES_NOT_FOUND: 9,           // Specified files not found
  INVALID_OPTIONS: 10,          // Invalid options on command line
  NO_MATCHING_FILES: 11,        // No matching files found
  DISK_FULL: 50,                // Disk full
  UNEXPECTED_END: 51,           // Unexpected end of ZIP file
  USER_ABORTED: 80,             // User aborted (Ctrl-C)
  UNSUPPORTED_COMPRESSION: 81,  // Unsupported compression/decryption
  BAD_PASSWORD: 82,             // Bad password
  // NeoZip-specific exit codes (83-89)
  TOKEN_VERIFY_FAILED: 83,       // Token verification failed
  TOKEN_VERIFY_TIMEOUT: 84,      // Token verification timeout
  TOKEN_VERIFY_NETWORK_ERROR: 85, // Token verification network/RPC error
  TOKEN_VERIFY_METADATA_ERROR: 86, // Token metadata missing or invalid
  TOKEN_VERIFY_MERKLE_MISMATCH: 87, // Merkle root mismatch during verification
  TOKEN_VERIFY_USER_CANCELLED: 88, // User cancelled verification
  OTS_VERIFY_FAILED: 89,         // OpenTimestamp verification failed
} as const;

/**
 * Exit codes for NEOLIST application
 * Based on InfoZip ZIPINFO exit codes
 */
export const ZIPINFO_EXIT_CODES = {
  SUCCESS: 0,                    // Success
  WARNING: 1,                   // One or more warnings (but completed)
  ZIP_FORMAT_ERROR: 2,          // Error in ZIP file format
  SEVERE_ZIP_ERROR: 3,          // Severe error in ZIP file format
  MEMORY_ERROR: 4,              // Memory allocation error
  FILES_NOT_FOUND: 9,           // Specified files not found
  INVALID_OPTIONS: 10,          // Invalid command-line options
  NO_MATCHING_FILES: 11,        // No matching files found
  USER_ABORTED: 80,             // User aborted (Ctrl-C)
  PASSWORD_PROTECTED: 82,       // Archive is password-protected (can't list without password)
  // NeoZip-specific exit codes (83-89)
  TOKEN_VERIFY_FAILED: 83,       // Token verification failed
  TOKEN_VERIFY_TIMEOUT: 84,      // Token verification timeout
  TOKEN_VERIFY_NETWORK_ERROR: 85, // Token verification network/RPC error
  TOKEN_VERIFY_METADATA_ERROR: 86, // Token metadata missing or invalid
  TOKEN_VERIFY_MERKLE_MISMATCH: 87, // Merkle root mismatch during verification
  TOKEN_VERIFY_USER_CANCELLED: 88, // User cancelled verification
  OTS_VERIFY_FAILED: 89,         // OpenTimestamp verification failed
} as const;

/**
 * Exit codes for `neozip prune`.
 * Parameter / missing-archive codes match ZIP; 2 is an integrity failure on restore.
 */
export const PRUNE_EXIT_CODES = {
  SUCCESS: 0,                    // Success
  PRUNE_ERROR: 1,                // Unreadable input, write failure, or other library error
  INTEGRITY_FAILED: 2,           // A restored file did not match its size, CRC-32 or SHA-256
  PARAMETER_ERROR: 10,           // Invalid verb, option, or payload
  CANT_FIND_ARCHIVE: 18,         // Archive file not found
} as const;

/**
 * Reverse lookup: numeric exit code -> symbolic name, per application.
 */
function symbolicName(
  table: Record<string, number>,
  code: number
): string {
  for (const [name, value] of Object.entries(table)) {
    if (value === code) return name;
  }
  return 'UNKNOWN_ERROR';
}

/**
 * Suggested recovery command for an agent, keyed by symbolic error name.
 * Only a subset of codes have a meaningful next step.
 */
const NEXT_COMMAND_HINTS: Record<string, string> = {
  BLOCKCHAIN_CONFIG_ERROR: 'neozip connect',
  TOKEN_MINT_FAILED: 'neozip connect status',
  TOKEN_MINT_TIMEOUT: 'neozip upgrade <archive> --wait',
  TOKEN_MINT_INSUFFICIENT_BALANCE: 'neozip connect status',
  TOKEN_MINT_USER_CANCELLED: 'neozip connect status',
  BAD_PASSWORD: 'neounzip -P <password> <archive>',
  TOKEN_VERIFY_FAILED: 'neounzip --skip-blockchain <archive>',
};

/**
 * Emit a structured JSON error (when in JSON mode) and exit.
 *
 * In text mode this preserves the original behavior: print the message to stderr
 * and exit with the numeric code. In JSON mode a structured error object is
 * written to stdout so callers can parse it, and the human message (if any) goes
 * to stderr as a hint.
 */
function exitWithError(
  app: 'zip' | 'unzip' | 'zipinfo',
  table: Record<string, number>,
  code: number,
  message?: string
): never {
  if (isJsonOutput()) {
    const name = symbolicName(table, code);
    const cleanMessage = (message ?? getExitCodeDescription(app, code)).replace(
      /^Error:\s*/i,
      ''
    );
    emitError({
      app,
      code: name,
      exitCode: code,
      message: cleanMessage,
      ...(NEXT_COMMAND_HINTS[name] ? { nextCommand: NEXT_COMMAND_HINTS[name] } : {}),
    });
    if (message) {
      console.error(message);
    }
    process.exit(code);
  }

  if (message) {
    console.error(message);
  }
  process.exit(code);
}

/**
 * Helper function to exit with a ZIP exit code
 */
export function exitZip(code: typeof ZIP_EXIT_CODES[keyof typeof ZIP_EXIT_CODES], message?: string): never {
  return exitWithError('zip', ZIP_EXIT_CODES, code, message);
}

/**
 * Helper function to exit with an UNZIP exit code
 */
export function exitUnzip(code: typeof UNZIP_EXIT_CODES[keyof typeof UNZIP_EXIT_CODES], message?: string): never {
  return exitWithError('unzip', UNZIP_EXIT_CODES, code, message);
}

/**
 * Helper function to exit with a ZIPINFO exit code
 */
export function exitZipinfo(code: typeof ZIPINFO_EXIT_CODES[keyof typeof ZIPINFO_EXIT_CODES], message?: string): never {
  return exitWithError('zipinfo', ZIPINFO_EXIT_CODES, code, message);
}

/**
 * Get exit code description for documentation
 */
export function getExitCodeDescription(app: 'zip' | 'unzip' | 'zipinfo', code: number): string {
  if (app === 'zip') {
    const descriptions: Record<number, string> = {
      0: 'Normal (no errors)',
      2: 'Unexpected end of ZIP file',
      3: 'Structural error in ZIP file',
      4: 'Memory allocation error',
      5: 'Write error (disk full?)',
      6: 'Can\'t create file',
      7: 'Can\'t create directory',
      9: 'User interrupt (Ctrl-C)',
      10: 'Parameter error',
      11: 'No files matched pattern',
      12: 'Bad archive format',
      13: 'Can\'t open archive',
      14: 'Read error',
      15: 'Can\'t write archive',
      18: 'Can\'t find archive',
      20: 'Token minting failed (non-fatal, ZIP created without token)',
      21: 'Token minting timeout',
      22: 'Token minting network/RPC error',
      23: 'Insufficient balance for token minting',
      24: 'Gas estimation/submission error',
      25: 'User cancelled token minting',
      26: 'Blockchain configuration error (wallet, network)',
      27: 'OpenTimestamp creation failed',
      28: 'OpenTimestamp merkle root calculation error',
    };
    return descriptions[code] || 'Unknown exit code';
  } else if (app === 'unzip') {
    const descriptions: Record<number, string> = {
      0: 'Success',
      1: 'Warning errors (but completed)',
      2: 'Generic ZIP format error',
      3: 'Severe ZIP format error',
      4: 'Memory allocation error',
      5: 'Memory/password error',
      6: 'Memory error during decompression',
      7: 'Memory error (in-memory decompression)',
      9: 'Specified files not found',
      10: 'Invalid options on command line',
      11: 'No matching files found',
      50: 'Disk full',
      51: 'Unexpected end of ZIP file',
      80: 'User aborted (Ctrl-C)',
      81: 'Unsupported compression/decryption',
      82: 'Bad password',
      83: 'Token verification failed',
      84: 'Token verification timeout',
      85: 'Token verification network/RPC error',
      86: 'Token metadata missing or invalid',
      87: 'Merkle root mismatch during verification',
      88: 'User cancelled verification',
      89: 'OpenTimestamp verification failed',
    };
    return descriptions[code] || 'Unknown exit code';
  } else {
    const descriptions: Record<number, string> = {
      0: 'Success',
      1: 'One or more warnings (but completed)',
      2: 'Error in ZIP file format',
      3: 'Severe error in ZIP file format',
      4: 'Memory allocation error',
      9: 'Specified files not found',
      10: 'Invalid command-line options',
      11: 'No matching files found',
      80: 'User aborted (Ctrl-C)',
      82: 'Archive is password-protected (can\'t list without password)',
      83: 'Token verification failed',
      84: 'Token verification timeout',
      85: 'Token verification network/RPC error',
      86: 'Token metadata missing or invalid',
      87: 'Merkle root mismatch during verification',
      88: 'User cancelled verification',
      89: 'OpenTimestamp verification failed',
    };
    return descriptions[code] || 'Unknown exit code';
  }
}

