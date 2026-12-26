import {
  closeSync,
  fstatSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  utimesSync,
  writeSync,
} from 'fs';
import { dirname } from 'path';
import { scanZipLayoutFromFd } from '../zip/scan-cd';
import { readPruneMethodExtra, readSha256Extra, PRUNE_ITEM_METHOD, PRUNE_METHOD } from './manifest';
import { isMetaEntry, openPrunedArchive } from './open';
import { safeOutputPath } from './paths';
import {
  restoreNzp1Entry,
  restorePlainEntry,
  type FlatePackCache,
  type MemberLocation,
} from './restore';

export interface EntryOutcome {
  name: string;
  size: number;
  ok: boolean;
  pruned: boolean;
  error?: string;
}

export interface ExtractOptions {
  /** Only these entry names. */
  entries?: readonly string[];
}

export interface ExtractResult {
  ok: boolean;
  entries: EntryOutcome[];
}

export function dosToDate(dosDate: number, dosTime: number): Date {
  return new Date(
    ((dosDate >> 9) & 0x7f) + 1980,
    ((dosDate >> 5) & 0x0f) - 1,
    dosDate & 0x1f,
    (dosTime >> 11) & 0x1f,
    (dosTime >> 5) & 0x3f,
    (dosTime & 0x1f) * 2
  );
}

/** Appends chunks to a file through a descriptor. */
class FileSink {
  private readonly fd: number;
  private offset = 0;

  constructor(path: string) {
    this.fd = openSync(path, 'w');
  }

  write = (chunk: Buffer): void => {
    for (let p = 0; p < chunk.length;) {
      const n = writeSync(this.fd, chunk, p, chunk.length - p, this.offset);
      p += n;
      this.offset += n;
    }
  };

  close(): void {
    closeSync(this.fd);
  }
}

/**
 * Shared walk for extract and verify: restores each content entry as a stream,
 * checking size, CRC-32 and SHA-256, and writes it under `outDir` when given.
 */
export async function processEntries(
  path: string,
  opts: ExtractOptions,
  outDir?: string
): Promise<ExtractResult> {
  const archive = openPrunedArchive(path);
  const fd = openSync(path, 'r');
  try {
    const realMethodByName = new Map(
      archive.reader
        .entries()
        .map((e) => [e.name.toUpperCase(), readPruneMethodExtra(e.centralExtra)] as const)
    );
    const members = new Map<string, MemberLocation>();
    for (const m of scanZipLayoutFromFd(fd, fstatSync(fd).size).members) {
      members.set(m.name.toUpperCase(), {
        name: m.name,
        dataStart: m.dataStart,
        compressedSize: m.compressedSize,
        method: m.method,
        realMethod: realMethodByName.get(m.name.toUpperCase()) ?? null,
      });
    }
    const sha256ByName = new Map(
      (archive.manifest?.entries ?? []).flatMap((e) =>
        e.sha256 ? [[e.name, Buffer.from(e.sha256, 'hex')] as const] : []
      )
    );
    const wanted = opts.entries ? new Set(opts.entries) : null;
    const packCache: FlatePackCache = {};
    const entries: EntryOutcome[] = [];

    for (const e of archive.reader.entries()) {
      if (isMetaEntry(e.name) || e.name.endsWith('/') || e.method === PRUNE_ITEM_METHOD) continue;
      if (wanted && !wanted.has(e.name)) continue;
      const pruned = e.method === PRUNE_METHOD;
      const target = outDir === undefined ? null : safeOutputPath(outDir, e.name);
      const tmpTarget = target ? `${target}.tmp.${process.pid}` : null;
      let sink: FileSink | null = null;
      try {
        const loc = members.get(e.name.toUpperCase());
        if (!loc) throw new Error('entry data not found');
        if (tmpTarget) {
          mkdirSync(dirname(tmpTarget), { recursive: true });
          sink = new FileSink(tmpTarget);
        }
        const restored = pruned
          ? restoreNzp1Entry({
              archiveFd: fd,
              entry: loc,
              uncompressedSize: e.uncompressedSize,
              declaredSha256: readSha256Extra(e.centralExtra),
              manifest: archive.manifest,
              members,
              packCache,
              onChunk: sink?.write,
            })
          : await restorePlainEntry({
              archivePath: path,
              entry: loc,
              uncompressedSize: e.uncompressedSize,
              crc32: e.crc32,
              sha256: sha256ByName.get(e.name) ?? null,
              onChunk: sink?.write,
            });
        if (sink && target && tmpTarget) {
          sink.close();
          sink = null;
          renameSync(tmpTarget, target);
          const t = dosToDate(e.dosDate, e.dosTime);
          if (!Number.isNaN(t.getTime())) utimesSync(target, t, t);
        }
        entries.push({ name: e.name, size: restored.size, ok: true, pruned });
      } catch (err) {
        sink?.close();
        if (tmpTarget) rmSync(tmpTarget, { force: true });
        entries.push({
          name: e.name,
          size: e.uncompressedSize,
          ok: false,
          pruned,
          error: (err as Error).message,
        });
      }
    }
    if (wanted) {
      for (const name of wanted) {
        if (!entries.some((e) => e.name === name)) {
          entries.push({ name, size: 0, ok: false, pruned: false, error: 'not in archive' });
        }
      }
    }
    return { ok: entries.every((e) => e.ok), entries };
  } finally {
    closeSync(fd);
    archive.close();
  }
}

/** Restore every file into `outDir`, verifying each against its recorded checks. */
export async function extractPrunedArchive(
  path: string,
  outDir: string,
  opts: ExtractOptions = {}
): Promise<ExtractResult> {
  return processEntries(path, opts, outDir);
}
