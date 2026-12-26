/**
 * Shared output layer for agent-friendly machine-readable output.
 *
 * Design rules (see AGENTS.md):
 *  - Human text is the default. JSON is opt-in via `--format json` (or, on
 *    neolist, the legacy `-j`/`--json` flag).
 *  - Structured results and structured errors are written to STDOUT as a single
 *    JSON object so a caller can parse stdout directly.
 *  - Human hints, progress, and decorative logs go to STDERR (or are suppressed)
 *    so they never corrupt JSON on stdout.
 */

export type OutputFormat = 'text' | 'json';

let currentFormat: OutputFormat = 'text';

/** Set the process-wide output format (call once, early, from each binary). */
export function setOutputFormat(format: OutputFormat): void {
  currentFormat = format;
}

/** Get the current process-wide output format. */
export function getOutputFormat(): OutputFormat {
  return currentFormat;
}

/** Convenience predicate: are we emitting machine-readable JSON? */
export function isJsonOutput(): boolean {
  return currentFormat === 'json';
}

/**
 * Detect the desired output format from raw argv.
 *
 * Recognizes `--format json|text` and `--format=json|text`. The bare `--json`
 * flag is intentionally NOT treated as an output switch here because on neozip /
 * neounzip `--json` carries an input payload value. neolist handles its own
 * legacy `--json`/`-j` output toggle and maps it to setOutputFormat('json').
 */
export function detectOutputFormat(argv: string[]): OutputFormat {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--format') {
      const value = argv[i + 1];
      if (value === 'json') return 'json';
      if (value === 'text') return 'text';
    } else if (arg.startsWith('--format=')) {
      const value = arg.slice('--format='.length);
      if (value === 'json') return 'json';
      if (value === 'text') return 'text';
    }
  }
  return 'text';
}

/**
 * Remove `--format <value>` / `--format=<value>` tokens from argv so the
 * existing per-binary parsers don't have to know about them.
 */
export function stripFormatFlag(argv: string[]): string[] {
  const result: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--format') {
      // Skip the flag and its value.
      i++;
      continue;
    }
    if (arg.startsWith('--format=')) {
      continue;
    }
    result.push(arg);
  }
  return result;
}

/**
 * Emit a successful structured result as pretty JSON on stdout.
 *
 * Writes directly to process.stdout so it bypasses any `quiet` handling used to
 * silence decorative human logs in JSON mode.
 */
export function emitResult(result: Record<string, unknown>): void {
  const payload = { ok: true, ...result };
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
}

export interface StructuredError {
  /** Symbolic error code, e.g. "PARAMETER_ERROR". */
  code: string;
  /** Numeric process exit code (InfoZip-compatible where applicable). */
  exitCode: number;
  /** Human-readable message. */
  message: string;
  /** Which application produced the error. */
  app?: 'zip' | 'unzip' | 'zipinfo' | 'connect';
  /** Optional recovery command the agent can run next. */
  nextCommand?: string;
}

/**
 * Emit a structured error as pretty JSON on stdout. Used by the exit-code
 * helpers when running in JSON mode.
 */
export function emitError(error: StructuredError): void {
  const payload = { ok: false, error };
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
}
