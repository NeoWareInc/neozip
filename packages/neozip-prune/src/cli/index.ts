#!/usr/bin/env node
import { Command } from 'commander';
import { VERSION } from '../version';
import { registerAnalyze } from './analyze';
import { registerCreate } from './create';
import { registerExtract } from './extract';
import { registerInfo } from './info';

export function buildProgram(): Command {
  const program = new Command();
  program
    .name('neozip-prune')
    .description('NeoZip archives that store parts shared across documents once')
    .version(VERSION);
  registerAnalyze(program);
  registerCreate(program);
  registerExtract(program);
  registerInfo(program);
  return program;
}

if (require.main === module) {
  buildProgram()
    .parseAsync(process.argv)
    .catch((err: Error) => {
      console.error(`neozip-prune: ${err.message}`);
      process.exit(2);
    });
}
