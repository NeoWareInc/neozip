/**
 * Utility functions for NeoZip CLI
 */

import * as fs from 'fs';
import * as path from 'path';
import { ZipOptions } from './types';

/**
 * Format bytes into human readable string
 */
export function formatBytes(bytes: number): string {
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
 * Logging function that respects quiet mode
 */
export function log(message: string, options: ZipOptions = { verbose: false, quiet: false }): void {
  if (!options.quiet) {
    console.log(message);
  }
}

/**
 * Error logging function (always shows errors)
 */
export function logError(message: string): void {
  console.error(message);
}

/**
 * Debug logging function (only shows in debug mode)
 */
export function logDebug(message: string, options: ZipOptions = { verbose: false, quiet: false }): void {
  if (options.debug && !options.quiet) {
    console.log(`🐛 DEBUG: ${message}`);
  }
}

/**
 * Convert line endings in text content
 */
export function convertLineEndings(content: Buffer, options: ZipOptions): Buffer {
  if (!options.toCrlf && !options.fromCrlf) {
    return content;
  }

  // Convert to string for line ending processing
  let text = content.toString('utf8');
  
  if (options.toCrlf) {
    // Convert LF to CRLF (Unix to Windows)
    text = text.replace(/\r?\n/g, '\r\n');
  } else if (options.fromCrlf) {
    // Convert CRLF to LF (Windows to Unix)
    text = text.replace(/\r\n/g, '\n');
  }
  
  return Buffer.from(text, 'utf8');
}

/**
 * Check if a file is likely a text file based on extension
 */
export function isTextFile(filename: string): boolean {
  const textExtensions = [
    '.txt', '.md', '.json', '.js', '.ts', '.jsx', '.tsx', '.css', '.scss', '.sass', '.less',
    '.html', '.htm', '.xml', '.yaml', '.yml', '.ini', '.cfg', '.conf', '.config',
    '.py', '.rb', '.php', '.java', '.c', '.cpp', '.h', '.hpp', '.cs', '.go', '.rs',
    '.sh', '.bash', '.zsh', '.fish', '.ps1', '.bat', '.cmd',
    '.sql', '.r', '.m', '.pl', '.pm', '.t', '.pod',
    '.log', '.diff', '.patch', '.gitignore', '.dockerignore',
    '.env', '.properties', '.gradle', '.maven', '.pom',
    '.dockerfile', '.makefile', '.cmake', '.ninja',
    '.tex', '.rst', '.adoc', '.org', '.wiki'
  ];
  
  const ext = filename.toLowerCase().substring(filename.lastIndexOf('.'));
  return textExtensions.includes(ext);
}

/**
 * Move a finished temp file over `destPath`. The temp directory can be on another
 * filesystem, where rename fails with EXDEV: copy next to the destination first, so
 * the final step is still an atomic rename and a failure leaves `destPath` untouched.
 */
export function moveFileSync(srcPath: string, destPath: string): void {
  try {
    fs.renameSync(srcPath, destPath);
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
  }
  const stagedPath = path.join(
    path.dirname(destPath),
    `.${path.basename(destPath)}.${process.pid}.${Date.now()}.tmp`
  );
  try {
    fs.copyFileSync(srcPath, stagedPath);
    fs.renameSync(stagedPath, destPath);
  } catch (error) {
    fs.rmSync(stagedPath, { force: true });
    throw error;
  }
  fs.rmSync(srcPath, { force: true });
}

/**
 * Get temporary directory for operations
 */
export function getTempDir(options: ZipOptions): string {
  if (options.tempPath) {
    return options.tempPath;
  }
  
  // Use system temp directory
  const os = require('os');
  return os.tmpdir();
}
