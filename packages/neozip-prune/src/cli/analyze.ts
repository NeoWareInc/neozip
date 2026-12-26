import type { Command } from 'commander';
import { analyzeFiles } from '../archive/analyze';
import { PRUNE_PART_TYPES } from '../zip/classify';
import { expandInputs, formatBytes, pct, printJson, table } from './util';

/** Rows of the "parts by name" summary. */
const TOP_PARTS = 15;

export function registerAnalyze(program: Command): void {
  program
    .command('analyze')
    .description('Dry run: list ZIP members and PDF streams and report the shared parts')
    .argument('<files...>', 'files or directories')
    .option('--pdf', 'scan PDF stream bodies (default)', true)
    .option('--no-pdf', 'treat each PDF as a plain file')
    .option('--json', 'print the report as JSON')
    .action((files: string[], opts: { json?: boolean; pdf?: boolean }) => {
      const report = analyzeFiles(expandInputs(files), { pdf: opts.pdf });
      if (opts.json) return printJson(report);
      const zips = report.files.filter((f) => f.container === 'zip').length;
      const pdfs = report.files.filter((f) => f.container === 'pdf').length;
      console.log(
        `${report.files.length} files, ${formatBytes(report.inputBytes)} (${zips} ZIP containers, ${pdfs} PDFs, ${report.files.length - zips - pdfs} other)\n`
      );
      const rows: (string | number)[][] = [
        ['part type', 'parts', 'stored', 'duplicates', 'dup bytes', 'dup %'],
      ];
      for (const type of PRUNE_PART_TYPES) {
        const t = report.byType[type];
        if (!t) continue;
        rows.push([
          type,
          t.parts,
          formatBytes(t.bytes),
          t.duplicates,
          formatBytes(t.duplicateBytes),
          pct(t.duplicateBytes, t.bytes),
        ]);
      }
      console.log(table(rows));
      console.log(
        `\nPart pruning would remove ${formatBytes(report.prunableBytes)} from the documents.`
      );
      if (report.parts.length > 0) {
        const partRows: (string | number)[][] = [
          ['part', 'files', 'stored', 'duplicates', 'dup bytes'],
        ];
        for (const p of report.parts.slice(0, TOP_PARTS)) {
          partRows.push([
            p.name,
            p.count,
            formatBytes(p.bytes),
            p.duplicates,
            formatBytes(p.duplicateBytes),
          ]);
        }
        console.log('\n' + table(partRows));
      }
    });
}
