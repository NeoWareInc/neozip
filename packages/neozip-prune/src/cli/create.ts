import type { Command } from 'commander';
import { createPrunedArchive, type Compression } from '../archive/create';
import { isCompression } from '../archive/compress';
import { expandInputs, formatBytes, parseIntOption, pct, printJson } from './util';

interface CreateCliOptions {
  verify: boolean;
  compression?: Compression;
  level?: number;
  sha256?: boolean;
  merkle?: boolean;
  pdf?: boolean;
  unpack?: boolean;
  threads?: number;
  maxMemberMb?: number;
  json?: boolean;
  quiet?: boolean;
}

function parseCompression(value: string): Compression {
  if (isCompression(value)) return value;
  throw new Error(`compression must be zstd or deflate, got ${value}`);
}

export function registerCreate(program: Command): void {
  program
    .command('create')
    .description('Create a pruned .nzip archive (shared document parts stored once)')
    .argument('<out>', 'output archive (.nzip)')
    .argument('<files...>', 'files or directories to add')
    .option('--no-verify', 'skip restoring each file after writing')
    .option(
      '--compression <alg>',
      'zstd (default) or deflate, for every compressed entry',
      parseCompression
    )
    .option(
      '--level <n>',
      'level for files stored plain (zstd default 7, deflate default 6)',
      parseIntOption
    )
    .option('--sha256', 'store each file SHA-256 (Extra Field 0x014E)')
    .option('--merkle', 'store each file SHA-256 for an archive Merkle root')
    .option('--pdf', 'part-prune PDF stream bodies (default)', true)
    .option('--no-pdf', 'store each PDF whole')
    .option('--unpack', 'unpack Deflate/Flate into the solid pack (default)', true)
    .option('--no-unpack', 'PART_CRC32 sharing only (no solid pack)')
    .option('--threads <n>', 'preflate worker threads', parseIntOption)
    .option('--max-member-mb <n>', 'max compressed member size for unpack', parseIntOption)
    .option('--json', 'print the result as JSON')
    .option('-q, --quiet', 'only print the summary')
    .action(async (out: string, files: string[], opts: CreateCliOptions) => {
      const res = await createPrunedArchive(out, expandInputs(files), {
        verify: opts.verify,
        compression: opts.compression,
        level: opts.level,
        sha256: opts.sha256,
        merkle: opts.merkle,
        pdf: opts.pdf,
        unpack: opts.unpack,
        threads: opts.threads,
        maxMemberBytes:
          opts.maxMemberMb != null ? opts.maxMemberMb * 1024 * 1024 : undefined,
        onEntry:
          opts.json || opts.quiet
            ? undefined
            : (e) =>
                console.log(
                  e.mode === 'parts'
                    ? `  ${e.name}  ${formatBytes(e.size)} -> ${formatBytes(e.storedSize)}, ${e.restoredParts?.length ?? 0} restored parts`
                    : `  ${e.name}  ${formatBytes(e.size)} -> ${formatBytes(e.storedSize)} plain (${e.reason ?? opts.compression ?? 'zstd'})`
                ),
      });
      if (opts.json) return printJson(res);
      console.log(
        `${out}: ${res.manifest.entries.length} files, ${formatBytes(res.inputBytes)} -> ${formatBytes(res.archiveSize)} (${pct(res.archiveSize, res.inputBytes)})`
      );
      console.log(
        `  shared parts: ${res.prunedItems} stored once (${formatBytes(res.prunedItemBytes)}); skeletons ${formatBytes(res.skeletonBytes)}; plain ${formatBytes(res.plainBytes)}`
      );
      if (res.manifest.flatePack) {
        console.log(
          `  solid pack: ${res.manifest.flatePack.chunks} chunks, ${formatBytes(res.manifest.flatePack.compressedSize)} storing ${formatBytes(res.manifest.flatePack.uncompressedSize)} inflated`
        );
      }
    });
}
