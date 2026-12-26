import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from './repo.js';

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
  /** stdout + stderr, for assertions that do not care which stream. */
  output: string;
}

export interface RunCliOptions {
  cwd?: string;
  /** Data written to stdin. */
  input?: string | Buffer;
  /** Extra environment variables (merged over `process.env`). */
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
}

function binEnvName(bin: string): string {
  return 'NEOZIP_BIN_' + bin.toUpperCase().replace(/[^A-Z0-9]/g, '_');
}

/**
 * Command line for a NeoZip bin. Resolution order:
 *   1. `NEOZIP_BIN_<NAME>` (e.g. `NEOZIP_BIN_NEOUNZIP`), split on spaces; `NEOZIP_BIN` also works for `neozip`.
 *   2. `NEOZIP_TEST_BINS=path`: the bare name on PATH (installed tarballs).
 *   3. The workspace package that declares the bin, run with the current Node from its build output.
 */
export function resolveBin(bin: string): string[] {
  const override = process.env[binEnvName(bin)] ?? (bin === 'neozip' ? process.env.NEOZIP_BIN : undefined);
  if (override) return override.split(' ').filter(Boolean);
  if (process.env.NEOZIP_TEST_BINS === 'path') return [bin];
  const packages = join(repoRoot(), 'packages');
  for (const dir of readdirSync(packages)) {
    const pj = join(packages, dir, 'package.json');
    if (!existsSync(pj)) continue;
    const bins = (JSON.parse(readFileSync(pj, 'utf8')) as { bin?: Record<string, string> }).bin ?? {};
    if (bins[bin]) {
      const script = join(packages, dir, bins[bin]);
      if (!existsSync(script)) throw new Error(`${bin}: ${script} is missing; build ${dir} first`);
      return [process.execPath, script];
    }
  }
  throw new Error(`No workspace package declares bin "${bin}"`);
}

/** Run a NeoZip bin and capture its output. Never throws on a non-zero exit. */
export function runCli(bin: string, args: string[], opts: RunCliOptions = {}): CliResult {
  const [cmd, ...pre] = resolveBin(bin);
  const r = spawnSync(cmd, [...pre, ...args], {
    cwd: opts.cwd,
    input: opts.input,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', ...opts.env },
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 120_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) throw r.error;
  const stdout = r.stdout ?? '';
  const stderr = r.stderr ?? '';
  return { code: r.status ?? (r.signal ? 128 : 1), stdout, stderr, output: stdout + stderr };
}
