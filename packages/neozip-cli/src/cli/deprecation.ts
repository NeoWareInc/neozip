/**
 * Deprecation notices for legacy bin wrappers (neounzip / neolist).
 * Suppressed in JSON / quiet modes so agent stdout stays clean.
 */

import { isJsonOutput } from './output';

let warnedNeounzip = false;
let warnedNeolist = false;

function shouldWarn(argv: string[] = process.argv): boolean {
  if (isJsonOutput()) return false;
  if (argv.includes('-q') || argv.includes('--quiet')) return false;
  if (argv.includes('--format') && argv.some((a, i) => a === '--format' && argv[i + 1] === 'json')) {
    return false;
  }
  return true;
}

export function warnNeounzipDeprecated(argv?: string[]): void {
  if (warnedNeounzip || !shouldWarn(argv)) return;
  warnedNeounzip = true;
  console.error(
    'Warning: `neounzip` is deprecated; use `neozip extract` (or `neozip unzip`). ' +
      'OpenTimestamps verify/upgrade remains available only via `neounzip` until a future major ' +
      '(library OTS APIs removed in neozip-blockchain ≥1.6 — prefer Token Service: `neozip -ts`).'
  );
}

export function warnNeolistDeprecated(argv?: string[]): void {
  if (warnedNeolist || !shouldWarn(argv)) return;
  warnedNeolist = true;
  console.error(
    'Warning: `neolist` is deprecated; use `neozip list` (or `neozip ls`).'
  );
}
