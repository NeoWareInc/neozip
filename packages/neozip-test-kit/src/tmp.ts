import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach } from 'vitest';

/** Create a fresh directory under the OS temp dir. The caller removes it. */
export function makeTempDir(prefix = 'neozip-test-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function removeDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

/** Run `fn` with a temp dir that is removed afterwards, even on failure. */
export async function withTempDir<T>(fn: (dir: string) => T | Promise<T>, prefix?: string): Promise<T> {
  const dir = makeTempDir(prefix);
  try {
    return await fn(dir);
  } finally {
    removeDir(dir);
  }
}

/**
 * Register a temp-dir factory for the current test file. Every directory it
 * hands out is removed after each test.
 */
export function useTempDir(prefix?: string): () => string {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) removeDir(d);
  });
  return () => {
    const d = makeTempDir(prefix);
    dirs.push(d);
    return d;
  };
}
