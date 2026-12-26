#!/usr/bin/env node

/**
 * NeoZip CLI — unified entry point (1.99, 2.0 command surface).
 *
 * Routing:
 *   basename neounzip → deprecated wrapper → extract (+ OTS recognition)
 *   basename neolist  → deprecated wrapper → list
 *   basename neozip   → subcommand or default create/update
 *
 *   neozip extract|unzip …
 *   neozip list|ls …
 *   neozip create|zip …   (explicit create verb)
 *   neozip [archive] …    (default: create/update)
 *   neozip prune <verb> …   (shared Office/PDF/ZIP parts via neozip-prune)
 *   neozip benchmark [prune] <files…>
 *   neozip schema|connect|skills|config|mint|upgrade|init …
 */

import path from 'path';
import chalk from 'chalk';
import { warnNeolistDeprecated, warnNeounzipDeprecated } from './cli/deprecation';

/** Resolve dynamic import path so ts-node loads .ts and compiled dist loads .js. */
function resolveScriptPath(jsPath: string): string {
  if (typeof __filename !== 'undefined' && __filename.endsWith('.ts')) {
    return jsPath.replace(/\.js$/, '.ts');
  }
  return jsPath;
}

/** First argv token that is not a flag (and not a flag value heuristic). */
function firstNonFlagToken(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') {
      return args[i + 1];
    }
    if (a.startsWith('-')) {
      // Skip known value-taking long/short flags when the next token looks like a value.
      // Subcommand names never start with `-`, so we only care about finding the first
      // non-flag token for dispatch.
      continue;
    }
    return a;
  }
  return undefined;
}

function spliceArgvToken(token: string): void {
  const idx = process.argv.indexOf(token, 2);
  if (idx >= 0) {
    process.argv.splice(idx, 1);
  }
}

const EXTRACT_CMDS = new Set(['extract', 'unzip']);
const TEST_CMDS = new Set(['test']);
const LIST_CMDS = new Set(['list', 'ls']);
const CREATE_CMDS = new Set(['create', 'zip']);
const WIKI_CMDS = new Set(['wiki', 'zipwiki']);
const PRUNE_CMDS = new Set(['prune']);
const BENCHMARK_CMDS = new Set(['benchmark']);

/**
 * Display top-level help when no command / archive is given.
 */
function showHelp(): void {
  console.log(chalk.cyan.bold('\nNeoZip CLI') + ' — create, extract, and list ZIP archives\n');

  console.log(chalk.yellow.bold('Usage:'));
  console.log('  neozip [options] <archive> [files…]     Create / update (default)');
  console.log('  neozip test [options] <archive>           Check integrity (unzip -t style; writes nothing)');
  console.log('  neozip extract|unzip [options] <archive>  Extract / test / list');
  console.log('  neozip list|ls [options] <archive>        List contents');
  console.log('  neozip create|zip [options] <archive> …   Explicit create verb');
  console.log('  neozip connect | skills | schema | config | mint | upgrade\n');

  console.log(chalk.yellow.bold('Beta (may change before 2.0):'));
  console.log('  neozip prune <verb> …                     Store shared Office/PDF/ZIP-container parts once');
  console.log('  neozip benchmark [prune] <files…>         Compare size and speed; prune is the pruning benchmark');
  console.log('  neozip wiki|zipwiki <verb> …              Query .zipwiki packages (AI search/extract)\n');

  console.log(chalk.yellow.bold('Deprecated wrappers:'));
  console.log('  neounzip …   → neozip extract  (OTS recognition retained here only)');
  console.log('  neolist …    → neozip list\n');

  console.log(chalk.yellow.bold('Options:'));
  console.log('  -h, --help       Command help (after a subcommand, shows that command)');
  console.log('  -V, --version    Version information\n');

  console.log(chalk.yellow.bold('Examples:'));
  console.log('  neozip out.nzip src/ README.md');
  console.log('  neozip extract -d out archive.nzip');
  console.log('  neozip list archive.nzip');
  console.log('  neozip prune create reports.nzip reports/');
  console.log('  neozip --format json --params \'{"level":9}\' --json \'{"archive":"out.zip","files":["a.txt"]}\'\n');

  console.log(chalk.blue('Docs: ') + 'https://neozip.io');
  console.log(chalk.blue('Agents: ') + 'see AGENTS.md\n');
}

function showVersion(): void {
  const { APP_VERSION } = require('./version');
  console.log(chalk.cyan.bold('NeoZip CLI') + ' version ' + chalk.yellow(APP_VERSION));
  console.log(chalk.gray('Node: ') + process.version);
  console.log(chalk.gray('Platform: ') + process.platform + ' ' + process.arch);
}

async function main(): Promise<void> {
  try {
    const execName = path.basename(process.argv[1] || '');
    const args = process.argv.slice(2);

    // Deprecated wrappers keep their own argv / exit behavior.
    if (execName === 'neounzip') {
      warnNeounzipDeprecated(process.argv);
      const { runNeounzip } = await import(resolveScriptPath('./neounzip.js'));
      await runNeounzip(undefined, { allowOts: true });
      return;
    }
    if (execName === 'neolist') {
      warnNeolistDeprecated(process.argv);
      const { runNeolist } = await import(resolveScriptPath('./neolist.js'));
      await runNeolist(undefined, { agentEnvelope: false });
      return;
    }

    // Top-level help / version only when there is no subcommand/archive yet.
    if (args.length === 0) {
      showHelp();
      process.exit(0);
    }
    if (
      (args[0] === '--help' || args[0] === '-h') &&
      args.length === 1
    ) {
      showHelp();
      process.exit(0);
    }
    // `-V` / `--version` are version; `-v` means verbose on create — do not intercept.
    if (args[0] === '--version' || args[0] === '-V') {
      showVersion();
      process.exit(0);
    }

    const token = firstNonFlagToken(args);

    if (token && EXTRACT_CMDS.has(token)) {
      spliceArgvToken(token);
      const { runNeounzip } = await import(resolveScriptPath('./neounzip.js'));
      await runNeounzip(undefined, { allowOts: false });
      return;
    }

    // `neozip test <archive>`: integrity check only (same as `extract -t`), writes nothing.
    if (token && TEST_CMDS.has(token)) {
      const idx = process.argv.indexOf(token, 2);
      if (idx >= 0) process.argv[idx] = '-t';
      const { runNeounzip } = await import(resolveScriptPath('./neounzip.js'));
      await runNeounzip(undefined, { allowOts: false });
      return;
    }

    if (token && LIST_CMDS.has(token)) {
      spliceArgvToken(token);
      const { runNeolist } = await import(resolveScriptPath('./neolist.js'));
      await runNeolist(undefined, { agentEnvelope: true });
      return;
    }

    if (token && CREATE_CMDS.has(token)) {
      spliceArgvToken(token);
      const { runNeozipCreate } = await import(resolveScriptPath('./neozip.js'));
      await runNeozipCreate();
      return;
    }

    if (token && WIKI_CMDS.has(token)) {
      spliceArgvToken(token);
      const { runNeozipWiki } = await import(resolveScriptPath('./wiki/command.js'));
      await runNeozipWiki(process.argv.slice(2));
      return;
    }

    if (token && PRUNE_CMDS.has(token)) {
      spliceArgvToken(token);
      const { runNeozipPrune } = await import(resolveScriptPath('./prune/command.js'));
      await runNeozipPrune(process.argv.slice(2));
      return;
    }

    if (token && BENCHMARK_CMDS.has(token)) {
      spliceArgvToken(token);
      const { runNeozipBenchmark } = await import(resolveScriptPath('./benchmark/command.js'));
      await runNeozipBenchmark(process.argv.slice(2));
      return;
    }

    // Default: create/update (and meta commands handled inside neozip.ts).
    const { runNeozipCreate } = await import(resolveScriptPath('./neozip.js'));
    await runNeozipCreate();
  } catch (error) {
    console.error(
      chalk.red.bold('\n✗ Error:'),
      error instanceof Error ? error.message : String(error)
    );
    process.exit(1);
  }
}

export default main;

const isDirectRun =
  typeof require !== 'undefined' &&
  typeof module !== 'undefined' &&
  require.main === module;

if (isDirectRun) {
  main().catch((error) => {
    console.error(
      chalk.red.bold('\n✗ Error:'),
      error instanceof Error ? error.message : String(error)
    );
    process.exit(1);
  });
}
