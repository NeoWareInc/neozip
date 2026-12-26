/**
 * Agent input parsing: `--params` and `--json`.
 *
 *  - `--params '<JSON>'`  control/options object (the "how": level, encrypt,
 *    blockchain, network, output dir, overwrite policy, ...). Maps onto the
 *    binary's options object.
 *  - `--json '<JSON>'`    payload object (the "what": archive + inputs/targets,
 *    e.g. {archive, files, include, exclude, entries, exdir}). Maps onto
 *    positional arguments.
 *
 * Either flag accepts `-` as its value to read the JSON document from stdin.
 *
 * Precedence: values from `--params`/`--json` seed the option/positional state
 * BEFORE the normal flag loop runs, so explicit CLI flags always win.
 */

import * as fs from 'fs';
import { ValidationError } from './validate';

export interface AgentInput {
  /** Parsed `--params` object (control options), if provided. */
  params?: Record<string, unknown>;
  /** Parsed `--json` object (payload), if provided. */
  payload?: Record<string, unknown>;
  /** argv with the `--params`/`--json` tokens (and their values) removed. */
  argv: string[];
}

/**
 * Parse a JSON object from a flag value. A value of `-` reads from stdin.
 * Throws ValidationError on invalid input or non-object JSON.
 */
export function parseJsonObjectArg(raw: string, flag: string): Record<string, unknown> {
  return readJsonValue(raw, flag);
}

function readJsonValue(raw: string, flag: string): Record<string, unknown> {
  let text = raw;
  if (raw === '-') {
    try {
      text = fs.readFileSync(0, 'utf8');
    } catch (err) {
      throw new ValidationError(
        `Failed to read ${flag} from stdin: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new ValidationError(
      `Invalid ${flag} JSON: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ValidationError(`${flag} must be a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

/**
 * Extract `--params` / `--json` from argv. Returns the parsed objects plus argv
 * with those tokens removed so the existing per-binary parser can run unchanged.
 *
 * Supports `--flag value`, `--flag=value`. A `-` value reads from stdin.
 */
export function extractAgentInput(argv: string[]): AgentInput {
  const out: AgentInput = { argv: [] };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (arg === '--params' || arg === '--json') {
      const value = argv[i + 1];
      if (value === undefined) {
        throw new ValidationError(`${arg} requires a JSON value (or '-' for stdin)`);
      }
      i++;
      const obj = readJsonValue(value, arg);
      if (arg === '--params') out.params = obj;
      else out.payload = obj;
      continue;
    }

    if (arg.startsWith('--params=') || arg.startsWith('--json=')) {
      const eq = arg.indexOf('=');
      const flag = arg.slice(0, eq);
      const value = arg.slice(eq + 1);
      const obj = readJsonValue(value, flag);
      if (flag === '--params') out.params = obj;
      else out.payload = obj;
      continue;
    }

    out.argv.push(arg);
  }

  return out;
}
