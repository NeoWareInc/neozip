import type { Command } from 'commander';
import { archiveInfo } from '../archive/info';
import { formatBytes, pct, printJson, table } from './util';

export function registerInfo(program: Command): void {
  program
    .command('info')
    .description('Show the Pruned Data Table and per-entry Restoration Tables')
    .argument('<archive>', 'pruned archive (.nzip)')
    .option('--json', 'print as JSON')
    .action((archive: string, opts: { json?: boolean }) => {
      const info = archiveInfo(archive);
      if (opts.json) return printJson(info);
      const m = info.manifest;
      console.log(
        `${archive}: ${formatBytes(info.archiveSize)} holding ${info.entries.length} files, ${formatBytes(info.totalSize)} (${pct(info.archiveSize, info.totalSize)})`
      );
      if (!m) {
        console.log('No META-INF/PRUNE.NZIP: not a pruned archive.');
        return;
      }
      console.log(`format ${m.format} v${m.version}, written by ${m.tool} at ${m.createdAt}`);
      console.log(
        `shared parts: ${info.prunedItems} stored once, ${formatBytes(info.prunedItemBytes)}`
      );
      if (m.flatePack) {
        console.log(
          `solid pack (matchMode 0x${m.matchMode.toString(16)}): ${m.flatePack.chunks} chunks, ${formatBytes(m.flatePack.compressedSize)} storing ${formatBytes(m.flatePack.uncompressedSize)} inflated`
        );
      }
      const rows: (string | number)[][] = [['entry', 'size', 'stored', 'mode', 'restored parts']];
      for (const e of info.entries) {
        rows.push([
          e.name,
          formatBytes(e.size),
          formatBytes(e.storedSize),
          e.mode ?? (e.pruned ? '?' : 'plain'),
          e.pruned ? e.restoredParts : '-',
        ]);
      }
      console.log('\n' + table(rows));
    });
}
