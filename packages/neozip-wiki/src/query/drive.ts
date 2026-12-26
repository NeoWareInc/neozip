/**
 * Query algorithms are written once as generators that yield entry reads.
 * {@link runSync} drives them over a Node reader; {@link runAsync} over a
 * browser reader. Ranking and passages therefore match in both places.
 */
import { decodeUtf8, type ZipSource, type ZipSourceSync } from "../core/entry.js";

export type ReadRequest = {
  path: string;
  /**
   * Strict reads surface a failed read (integrity mismatch, missing entry) to the
   * caller. Lenient reads skip the entry.
   */
  strict?: boolean;
};

/** A query step: yields reads, receives the entry text (or null), returns `T`. */
export type ReadStep<T> = Generator<ReadRequest, T, string | null>;

export type SyncTextReader = (req: ReadRequest) => string | null;
export type AsyncTextReader = (req: ReadRequest) => Promise<string | null>;

export function runSync<T>(step: ReadStep<T>, read: SyncTextReader): T {
  let next = step.next();
  while (!next.done) {
    let text: string | null;
    try {
      text = read(next.value);
    } catch (err) {
      next = step.throw(err);
      continue;
    }
    next = step.next(text);
  }
  return next.value;
}

export async function runAsync<T>(step: ReadStep<T>, read: AsyncTextReader): Promise<T> {
  let next = step.next();
  while (!next.done) {
    let text: string | null;
    try {
      text = await read(next.value);
    } catch (err) {
      next = step.throw(err);
      continue;
    }
    next = step.next(text);
  }
  return next.value;
}

/** Entries a read could not return, with a short reason. */
export type QuerySkipped = { path: string; reason: string };

function skipReason(err: unknown): string {
  const code = (err as { code?: string } | null)?.code;
  if (code === "crc" || code === "integrity") return "CRC-32 mismatch";
  if (code === "sha256") return "SHA-256 mismatch";
  const message = err instanceof Error ? err.message : String(err);
  if (/SHA-256 mismatch/i.test(message)) return "SHA-256 mismatch";
  return /crc/i.test(message) ? "CRC-32 mismatch" : "Could not read entry";
}

/**
 * Text reader over a sync source. Strict reads rethrow through `onStrictError`
 * (or as-is); lenient reads return null.
 */
export function syncTextReader(
  source: ZipSourceSync,
  opts: { onStrictError?: (err: unknown) => never; skipped?: QuerySkipped[] } = {},
): SyncTextReader {
  const names = new Set(source.entries().map((e) => e.name));
  return (req) => {
    if (!names.has(req.path)) return null;
    try {
      return source.readTextSync(req.path);
    } catch (err) {
      if (req.strict) {
        if (opts.onStrictError) opts.onStrictError(err);
        throw err;
      }
      opts.skipped?.push({ path: req.path, reason: skipReason(err) });
      return null;
    }
  };
}

/** Text reader over an async source. Failed reads are recorded in `skipped`. */
export function asyncTextReader(source: ZipSource, skipped?: QuerySkipped[]): AsyncTextReader {
  const names = new Set(source.entries().map((e) => e.name));
  return async (req) => {
    if (!names.has(req.path)) return null;
    try {
      return await source.readText(req.path);
    } catch (err) {
      skipped?.push({ path: req.path, reason: skipReason(err) });
      return null;
    }
  };
}

/** Build a {@link ZipSource} text read from a bytes read. */
export async function readTextVia(
  readBytes: (name: string) => Promise<Uint8Array>,
  name: string,
): Promise<string> {
  return decodeUtf8(await readBytes(name));
}
