/**
 * `neozip wiki` / `neozip zipwiki` — ZipWiki L4 query surface (zipaccess).
 *
 * Verbs: open | search | query | read | extract | origin
 * Default package: wiki.zipwiki in cwd (matches ZipWiki / MCP).
 */

import * as fs from 'fs';
import * as path from 'path';
import { detectOutputFormat, setOutputFormat, isJsonOutput, emitResult, emitError } from '../cli/output';
import { exitAfterFlush } from '../cli/exit';
import { loadZipwikiAccess } from './load-access';

const WIKI_EXIT = {
  SUCCESS: 0,
  GENERIC: 1,
  INTEGRITY: 2,
  NOT_FOUND: 9,
  PARAMETER: 10,
} as const;

function exitWiki(code: number, message?: string): never {
  if (message) {
    if (isJsonOutput()) {
      const map: Record<number, string> = {
        [WIKI_EXIT.PARAMETER]: 'PARAMETER_ERROR',
        [WIKI_EXIT.NOT_FOUND]: 'NOT_FOUND',
        [WIKI_EXIT.INTEGRITY]: 'INTEGRITY_FAILED',
      };
      emitError({
        code: map[code] || 'WIKI_ERROR',
        exitCode: code,
        message,
        app: 'unzip',
      });
    } else {
      console.error(message);
    }
  }
  process.exit(code);
}

function mapAccessError(err: unknown): never {
  const access = err as { code?: string; message?: string; name?: string };
  const msg = access?.message || (err instanceof Error ? err.message : String(err));
  if (access?.code === 'not_found') {
    exitWiki(WIKI_EXIT.NOT_FOUND, msg);
  }
  if (access?.code === 'integrity_failed') {
    exitWiki(WIKI_EXIT.INTEGRITY, msg);
  }
  if (access?.code === 'invalid_args') {
    exitWiki(WIKI_EXIT.PARAMETER, msg);
  }
  exitWiki(WIKI_EXIT.GENERIC, msg);
}

function showWikiHelp(): void {
  if (isJsonOutput()) return;
  console.log(`
NeoZip wiki — query portable .zipwiki knowledge packages (ZipWiki L4)

Usage:
  neozip wiki open [package] [--format json]
  neozip wiki search [package] <query> [--limit N] [--in okf|parsed|okf,parsed]
  neozip wiki query [package] <query> [--limit N]
  neozip wiki read [package] (--okf <stem>|--parsed <name>|--path <entry>|--entry <entry>|--manifest)
  neozip wiki extract [package] [dest] [--path <entry>] [--fetch-origin]
  neozip wiki origin [package] --parsed <name> [--fetch] [-o <file>]

Default package when omitted: wiki.zipwiki in the current directory.
Alias: neozip zipwiki …

Create packages with ZipWiki (zipwiki pack / MCP pack). Hosted ask is not in this CLI yet.
See AGENTS.md and skills/neozip-wiki.
`);
}

type FlagMap = {
  format?: string;
  limit?: number;
  in?: string;
  okf?: string;
  parsed?: string;
  path?: string;
  manifest?: boolean;
  fetch?: boolean;
  fetchOrigin?: boolean;
  out?: string;
  help?: boolean;
  json?: boolean;
  positionals: string[];
};

function parseWikiArgs(argv: string[]): FlagMap {
  const out: FlagMap = { positionals: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      out.help = true;
    } else if (a === '-j' || a === '--json') {
      out.json = true;
    } else if (a === '--format') {
      out.format = argv[++i];
    } else if (a.startsWith('--format=')) {
      out.format = a.slice('--format='.length);
    } else if (a === '--limit') {
      out.limit = Number(argv[++i]);
    } else if (a === '--in') {
      out.in = argv[++i];
    } else if (a === '--okf') {
      out.okf = argv[++i];
    } else if (a === '--parsed') {
      out.parsed = argv[++i];
    } else if (a === '--path' || a === '--entry') {
      out.path = argv[++i];
    } else if (a === '--manifest') {
      out.manifest = true;
    } else if (a === '--fetch') {
      out.fetch = true;
    } else if (a === '--fetch-origin') {
      out.fetchOrigin = true;
    } else if (a === '-o' || a === '--out' || a === '--output') {
      out.out = argv[++i];
    } else if (a.startsWith('-')) {
      exitWiki(WIKI_EXIT.PARAMETER, `Unknown option: ${a}`);
    } else {
      out.positionals.push(a);
    }
  }
  return out;
}

/** Resolve package path: explicit arg, else default wiki.zipwiki via zipaccess. */
function takePackageAndRest(
  positionals: string[],
  looksLikeQuery: boolean
): { packagePath?: string; rest: string[] } {
  if (positionals.length === 0) {
    return { rest: [] };
  }
  const first = positionals[0];
  const looksLikePackage =
    /\.(zipwiki|nzip|zip)$/i.test(first) ||
    first.includes('/') ||
    first.includes(path.sep) ||
    fs.existsSync(first);

  if (looksLikePackage) {
    return { packagePath: first, rest: positionals.slice(1) };
  }
  // Bare query with no package → default wiki.zipwiki
  if (looksLikeQuery) {
    return { rest: positionals };
  }
  return { packagePath: first, rest: positionals.slice(1) };
}

async function cmdOpen(packagePath: string | undefined): Promise<void> {
  const access = await loadZipwikiAccess();
  try {
    const result = access.openPackage(packagePath);
    if (isJsonOutput()) {
      emitResult({ command: 'wiki', action: 'open', ...result });
    } else {
      console.log(access.formatCatalogText(result.catalog, 'neozip wiki'));
    }
  } catch (err) {
    mapAccessError(err);
  }
}

async function cmdSearch(
  packagePath: string | undefined,
  query: string,
  opts: { limit?: number; in?: string }
): Promise<void> {
  const access = await loadZipwikiAccess();
  try {
    const scope =
      opts.in === 'okf' || opts.in === 'parsed' || opts.in === 'okf,parsed'
        ? opts.in
        : undefined;
    const result = access.searchPackage({
      package: packagePath,
      query,
      limit: opts.limit,
      in: scope,
    });
    if (isJsonOutput()) {
      emitResult({ command: 'wiki', action: 'search', ...result });
    } else {
      console.log(
        access.formatSearchText({
          package: result.package,
          query: result.query,
          hits: result.hits as Parameters<typeof access.formatSearchText>[0]['hits'],
        })
      );
    }
  } catch (err) {
    mapAccessError(err);
  }
}

async function cmdQuery(
  packagePath: string | undefined,
  query: string,
  opts: { limit?: number }
): Promise<void> {
  const access = await loadZipwikiAccess();
  try {
    const result = access.queryArchive({
      package: packagePath,
      query,
      limit: opts.limit,
    });
    if (isJsonOutput()) {
      emitResult({ command: 'wiki', action: 'query', ...result });
    } else {
      console.log(
        access.formatSearchText({
          package: result.package,
          query: result.query,
          hits: result.hits as Parameters<typeof access.formatSearchText>[0]['hits'],
        })
      );
      for (const hit of result.hits || []) {
        for (const p of hit.passages || []) {
          console.log(`\n--- passage ${p.path} ---`);
          console.log(p.text + (p.truncated ? '…' : ''));
        }
        for (const g of hit.gaps || []) {
          console.log(`\n[gap] ${g.path}: ${g.reason}`);
        }
      }
    }
  } catch (err) {
    mapAccessError(err);
  }
}

async function cmdRead(
  packagePath: string | undefined,
  flags: FlagMap
): Promise<void> {
  const access = await loadZipwikiAccess();
  try {
    if (flags.manifest) {
      const result = access.readManifest({ package: packagePath });
      if (isJsonOutput()) {
        emitResult({ command: 'wiki', action: 'read', kind: 'manifest', ...result });
      } else {
        process.stdout.write(access.formatReadStdout([result]));
      }
      return;
    }
    if (flags.okf) {
      const result = access.readOkf({ package: packagePath, stem: flags.okf });
      if (isJsonOutput()) {
        emitResult({ command: 'wiki', action: 'read', kind: 'okf', ...result });
      } else {
        process.stdout.write(access.formatReadStdout([result]));
      }
      return;
    }
    if (flags.parsed) {
      const result = access.readParsed({ package: packagePath, name: flags.parsed });
      if (isJsonOutput()) {
        emitResult({ command: 'wiki', action: 'read', kind: 'parsed', ...result });
      } else {
        process.stdout.write(access.formatReadStdout([result]));
      }
      return;
    }
    if (flags.path) {
      const result = access.readEntry({ package: packagePath, path: flags.path });
      if (isJsonOutput()) {
        emitResult({ command: 'wiki', action: 'read', kind: 'entry', ...result });
      } else {
        process.stdout.write(access.formatReadStdout([result]));
      }
      return;
    }
    exitWiki(
      WIKI_EXIT.PARAMETER,
      'wiki read requires --okf <stem>, --parsed <name>, --path <entry> (or --entry), or --manifest'
    );
  } catch (err) {
    mapAccessError(err);
  }
}

async function cmdExtract(
  packagePath: string | undefined,
  dest: string | undefined,
  flags: FlagMap
): Promise<void> {
  const access = await loadZipwikiAccess();
  try {
    const paths = flags.path ? [flags.path] : undefined;
    const result = flags.fetchOrigin
      ? await access.extractWithOrigin({
          package: packagePath,
          dest,
          paths,
          fetchOrigin: true,
        })
      : access.extractEntries({
          package: packagePath,
          dest,
          paths,
        });
    if (isJsonOutput()) {
      emitResult({ command: 'wiki', action: 'extract', ...result });
    } else {
      console.log(`Extracted ${result.extracted.length} entr${result.extracted.length === 1 ? 'y' : 'ies'} → ${result.dest}`);
      for (const f of result.extracted) {
        console.log(`  ${f.entry} → ${f.path}`);
      }
    }
  } catch (err) {
    mapAccessError(err);
  }
}

async function cmdOrigin(
  packagePath: string | undefined,
  flags: FlagMap
): Promise<void> {
  if (!flags.parsed) {
    exitWiki(WIKI_EXIT.PARAMETER, 'wiki origin requires --parsed <name>');
  }
  const access = await loadZipwikiAccess();
  try {
    if (flags.fetch) {
      const result = await access.fetchOrigin({
        package: packagePath,
        name: flags.parsed,
        dest: flags.out,
        write: true,
      });
      if (isJsonOutput()) {
        emitResult({ command: 'wiki', action: 'origin', fetched: true, ...result });
      } else {
        console.log(`Fetched origin → ${result.path || '(not written)'}`);
        if (!result.verified) {
          console.log('  Not verified: the package records no CRC-32, SHA-256 or size for this file');
        }
        if (result.originUri) console.log(`  URI: ${result.originUri}`);
      }
      return;
    }
    const result = access.lookupOrigin({
      package: packagePath,
      name: flags.parsed,
    });
    if (isJsonOutput()) {
      emitResult({ command: 'wiki', action: 'origin', fetched: false, ...result });
    } else {
      console.log(JSON.stringify(result, null, 2));
    }
  } catch (err) {
    mapAccessError(err);
  }
}

/**
 * Entry: argv after `wiki` / `zipwiki` token has been removed from process.argv
 * (or pass remaining args explicitly).
 */
export async function runNeozipWiki(argv: string[] = process.argv.slice(2)): Promise<void> {
  setOutputFormat(detectOutputFormat(argv));
  const flags = parseWikiArgs(argv);

  if (flags.json || flags.format === 'json') {
    setOutputFormat('json');
  }

  if (flags.help || flags.positionals.length === 0) {
    showWikiHelp();
    if (flags.positionals.length === 0 && !flags.help) {
      exitWiki(WIKI_EXIT.PARAMETER, 'wiki requires a verb: open | search | query | read | extract | origin');
    }
    await exitAfterFlush(WIKI_EXIT.SUCCESS);
  }

  const verb = flags.positionals[0];
  const restPos = flags.positionals.slice(1);

  switch (verb) {
    case 'open':
    case 'catalog': {
      const { packagePath } = takePackageAndRest(restPos, false);
      await cmdOpen(packagePath);
      break;
    }
    case 'search': {
      const { packagePath, rest } = takePackageAndRest(restPos, true);
      const query = rest.join(' ').trim();
      if (!query) {
        exitWiki(WIKI_EXIT.PARAMETER, 'wiki search requires a query string');
      }
      await cmdSearch(packagePath, query, { limit: flags.limit, in: flags.in });
      break;
    }
    case 'query': {
      const { packagePath, rest } = takePackageAndRest(restPos, true);
      const query = rest.join(' ').trim();
      if (!query) {
        exitWiki(WIKI_EXIT.PARAMETER, 'wiki query requires a query string');
      }
      await cmdQuery(packagePath, query, { limit: flags.limit });
      break;
    }
    case 'read': {
      const { packagePath } = takePackageAndRest(restPos, false);
      await cmdRead(packagePath, flags);
      break;
    }
    case 'extract': {
      const { packagePath, rest } = takePackageAndRest(restPos, false);
      const dest = rest[0];
      await cmdExtract(packagePath, dest, flags);
      break;
    }
    case 'origin': {
      const { packagePath } = takePackageAndRest(restPos, false);
      await cmdOrigin(packagePath, flags);
      break;
    }
    default:
      exitWiki(
        WIKI_EXIT.PARAMETER,
        `Unknown wiki verb '${verb}'. Use: open | search | query | read | extract | origin`
      );
  }

  await exitAfterFlush(WIKI_EXIT.SUCCESS);
}
