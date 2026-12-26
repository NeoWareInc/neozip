/**
 * Input hardening for agent-driven (and adversarial) input.
 *
 * Agents hallucinate. Treat all CLI/JSON-supplied strings as untrusted:
 *  - Reject control characters and dangerous Unicode (zero-width, bidi
 *    overrides) that can hide intent in file names and paths.
 *  - Prevent zip-slip: extracted entries must resolve inside the target dir.
 *
 * Adapted from the patterns in the Google Workspace CLI `validate.rs`.
 */

import * as path from 'path';

/** Raised when input fails a hardening check. */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

// C0 controls (0x00-0x1F), DEL (0x7F), and C1 controls (0x80-0x9F).
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/;

// Zero-width and bidirectional-override characters that can disguise paths.
const DANGEROUS_UNICODE =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/;

/**
 * Reject control characters and dangerous Unicode in a value. Returns the value
 * unchanged when it is safe.
 */
export function rejectControlChars(value: string, label: string): string {
  if (CONTROL_CHARS.test(value)) {
    throw new ValidationError(`${label} contains control characters`);
  }
  if (DANGEROUS_UNICODE.test(value)) {
    throw new ValidationError(`${label} contains disallowed Unicode characters`);
  }
  return value;
}

/**
 * Validate an archive name / file path for control characters. Does not enforce
 * a sandbox (archives may legitimately live anywhere the user can write).
 */
export function assertSafeArchiveName(name: string): string {
  return rejectControlChars(name, 'Archive name');
}

/**
 * Validate an output directory string. Rejects control chars and returns the
 * resolved absolute path.
 */
export function validateSafeOutputDir(dir: string, label = 'Output directory'): string {
  rejectControlChars(dir, label);
  return path.resolve(dir);
}

/**
 * Resolve an archive entry name against a target extraction directory and ensure
 * the result stays inside that directory (zip-slip protection).
 *
 * - Rejects control characters / dangerous Unicode in the entry name.
 * - Rejects absolute entry paths.
 * - Rejects `..` traversal that escapes the target directory.
 *
 * Returns the safe absolute destination path for the entry.
 */
export function resolveSafeExtractPath(targetDir: string, entryName: string): string {
  rejectControlChars(entryName, `Entry "${entryName}"`);

  // Normalize Windows separators so checks are consistent cross-platform.
  const normalizedEntry = entryName.replace(/\\/g, '/');

  if (path.isAbsolute(normalizedEntry) || /^[A-Za-z]:[\\/]/.test(normalizedEntry)) {
    throw new ValidationError(`Entry "${entryName}" uses an absolute path (refusing to extract)`);
  }

  const resolvedTarget = path.resolve(targetDir);
  const destination = path.resolve(resolvedTarget, normalizedEntry);

  const withSep = resolvedTarget.endsWith(path.sep)
    ? resolvedTarget
    : resolvedTarget + path.sep;

  if (destination !== resolvedTarget && !destination.startsWith(withSep)) {
    throw new ValidationError(
      `Entry "${entryName}" escapes the extraction directory (path traversal)`
    );
  }

  return destination;
}
