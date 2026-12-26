import type { Command } from 'commander';
import { extractPrunedArchive, type ExtractResult } from '../archive/extract';
import { verifyPrunedArchive } from '../archive/verify';
import { formatBytes, printJson } from './util';

function report(res: ExtractResult, verb: string, json?: boolean): void {
  if (json) {
    printJson(res);
  } else {
    for (const e of res.entries) {
      console.log(
        e.ok ? `  ok    ${e.name} (${formatBytes(e.size)})` : `  FAIL  ${e.name}: ${e.error}`
      );
    }
    const failed = res.entries.filter((e) => !e.ok).length;
    console.log(
      failed === 0
        ? `${verb} ${res.entries.length} files, all verified`
        : `${failed} of ${res.entries.length} files failed`
    );
  }
  if (!res.ok) process.exitCode = 1;
}

export function registerExtract(program: Command): void {
  program
    .command('extract')
    .description('Restore and verify every file into a directory')
    .argument('<archive>', 'pruned archive (.nzip)')
    .option('-d, --dir <dir>', 'output directory', '.')
    .option('--json', 'print the result as JSON')
    .action(async (archive: string, opts: { dir: string; json?: boolean }) => {
      report(await extractPrunedArchive(archive, opts.dir), 'extracted', opts.json);
    });

  program
    .command('verify')
    .description('Restore every file as a stream and check it without writing')
    .argument('<archive>', 'pruned archive (.nzip)')
    .option('--json', 'print the result as JSON')
    .action(async (archive: string, opts: { json?: boolean }) => {
      report(await verifyPrunedArchive(archive), 'verified', opts.json);
    });
}
