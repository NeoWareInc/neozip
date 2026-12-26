/**
 * `neozip-wiki` commands over the library: create, open, list, search, query,
 * phrase, read, extract, verify, origin, update. `--json` prints the API result.
 */
import { Command } from "commander";
import { formatZipListing, listZipEntries, useZipHandle } from "../archive/zip-list.js";
import { createPackage } from "../access/create.js";
import { buildCatalog, formatCatalogText, formatSearchText } from "../access/catalog.js";
import { formatPhraseHits, queryContext, readFollow, searchPhrase } from "../access/evidence.js";
import { formatFollowWindow } from "../query/text.js";
import { extractEntries } from "../access/extract.js";
import { formatReadStdout, readEntries, readEntry, readOkf, readParsed } from "../access/open.js";
import { extractWithOrigin, fetchOrigin, lookupOrigin } from "../access/origin.js";
import { AccessError, resolvePackagePath } from "../access/resolve.js";
import { searchPackage, type SearchScope } from "../access/search.js";
import { parseUpdateSpecs, updatePackage } from "../access/update.js";
import { ingestHooksFromPlugins } from "../plugins/index.js";
import { liteParseAdapter } from "../plugins/liteparse.js";
import { formatVerifyText, verifyPackage } from "../access/verify.js";
import { VERSION } from "../version.js";

export type BuildProgramOptions = {
  /** Command name in help, error prefixes, and catalog hints (default `neozip-wiki`). */
  name?: string;
};

function collect(value: string, prev: string[]): string[] {
  return prev.concat(value.split(",").map((v) => v.trim()).filter(Boolean));
}

function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

export function buildProgram(options: BuildProgramOptions = {}): Command {
  const CLI = options.name ?? "neozip-wiki";

  function fail(err: unknown): never {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${CLI}: ${msg}\n`);
    process.exit(err instanceof AccessError && err.code === "integrity_failed" ? 2 : 1);
  }

  function action<A extends unknown[]>(fn: (...args: A) => void | Promise<void>) {
    return async (...args: A) => {
      try {
        await fn(...args);
      } catch (err) {
        fail(err);
      }
    };
  }

  const program = new Command(CLI)
    .description("Create, search, read, and verify .zipwiki knowledge packages")
    .version(VERSION)
    .showHelpAfterError();

  program
    .command("create")
    .description(
      "Create a .zipwiki from files or folders of any type: text is searched as-is, PDFs are parsed with LiteParse when installed, other files are stored unindexed",
    )
    .argument("<output>", "Destination .zipwiki")
    .argument("<inputs...>", "Input files or folders")
    .option("--title <title>", "Package title")
    .option("--no-parser", "Do not parse PDFs even when LiteParse is installed")
    .option("--no-okf", "Skip OKF concept cards")
    .option("--okf-profile <profile>", "auto, book, legislation, invoice, or earnings")
    .option("--keep-originals", "Store PDF / Office / image originals even when parsed")
    .option("--junk-paths", "Store files under their basenames")
    .option("--compression <alg>", "zstd, deflate, or store")
    .option("--level <n>", "Compression level", (v) => Number(v))
    .option("--sha256", "Write Extra Field 0x014E (SHA-256) on each member")
    .option("--origin-sha256", "Record SHA-256 of originals in Extra Field 0x014F")
    .option("--origins <file>", "Origins list (.json rule or .tsv)")
    .option("--origin-pattern <glob>", "Origin rule pattern")
    .option("--origin-url-template <url>", "Origin URL template")
    .option("--origin-file", "Record file: URIs for originals")
    .option("-q, --quiet", "No progress lines")
    .option("-j, --json", "JSON result")
    .action(
      action(
        async (
          output: string,
          inputs: string[],
          opts: {
            title?: string;
            parser: boolean;
            okf: boolean;
            okfProfile?: string;
            keepOriginals?: boolean;
            junkPaths?: boolean;
            compression?: "zstd" | "deflate" | "store";
            level?: number;
            sha256?: boolean;
            originSha256?: boolean;
            origins?: string;
            originPattern?: string;
            originUrlTemplate?: string;
            originFile?: boolean;
            quiet?: boolean;
            json?: boolean;
          },
        ) => {
          const parser = opts.parser ? liteParseAdapter() : undefined;
          const result = await createPackage({
            output,
            inputs,
            title: opts.title,
            ...(parser ? { plugins: { parser } } : {}),
            noOkf: opts.okf === false,
            okfProfile: opts.okfProfile,
            omitOriginalDocuments: opts.keepOriginals !== true,
            junkPaths: opts.junkPaths === true,
            compression: opts.compression,
            level: opts.level,
            sha256Extra: opts.sha256 === true,
            originSha256: opts.originSha256 === true,
            origins: opts.origins,
            originPattern: opts.originPattern,
            originUrlTemplate: opts.originUrlTemplate,
            originFile: opts.originFile === true,
            ...(opts.quiet || opts.json ? {} : { log: (line) => process.stderr.write(`[${CLI}] ${line}\n`) }),
          });
          if (opts.json) return printJson(result);
          for (const w of result.warnings) process.stderr.write(`${CLI}: warning: ${w}\n`);
          process.stdout.write(
            `Wrote ${result.package} (${result.documents.length} document${result.documents.length === 1 ? "" : "s"}, ${result.size} bytes)\n`,
          );
          if (result.digest) process.stdout.write(`Digest: ${result.digest}\n`);
        },
      ),
    );

  program
    .command("open")
    .description("Catalog: one row per document with OKF, parsed, original, and next-read hints")
    .argument("[package]", "Path to .zipwiki (default: wiki.zipwiki in cwd)")
    .option("-j, --json", "JSON catalog")
    .action(
      action((pkg: string | undefined, opts: { json?: boolean }) => {
        const catalog = buildCatalog(pkg);
        if (opts.json) return printJson(catalog);
        process.stdout.write(formatCatalogText(catalog, CLI));
      }),
    );

  program
    .command("list")
    .description("List archive entries (unzip -v style)")
    .argument("<package>", "Path to .zipwiki")
    .option("--prefix <prefix>", "Only entries under this prefix")
    .option("-j, --json", "JSON entries")
    .action(
      action((pkg: string, opts: { prefix?: string; json?: boolean }) => {
        const path = resolvePackagePath(pkg);
        const entries = useZipHandle(path, () => listZipEntries(path)).filter(
          (e) => !opts.prefix || e.name.startsWith(opts.prefix),
        );
        if (opts.json) {
          return printJson({
            package: path,
            entries: entries.map(({ extra: _extra, ...rest }) => rest),
          });
        }
        process.stdout.write(`${formatZipListing(entries, { archivePath: path })}\n`);
      }),
    );

  program
    .command("search")
    .description("Search OKF cards first; fall back to parsed text when nothing matches")
    .argument("<package>", "Path to .zipwiki")
    .argument("<query>", "Search query")
    .option("--in <scope>", "okf, parsed, or okf,parsed")
    .option("--limit <n>", "Max hits", (v) => Number(v), 10)
    .option("-j, --json", "JSON result")
    .action(
      action((pkg: string, query: string, opts: { in?: SearchScope; limit?: number; json?: boolean }) => {
        const result = searchPackage({ package: pkg, query, in: opts.in, limit: opts.limit });
        if (opts.json) return printJson(result);
        process.stdout.write(formatSearchText(result));
      }),
    );

  program
    .command("query")
    .description("Context for one question: hits, top bodies, cited passages, and gaps")
    .argument("<package>", "Path to .zipwiki")
    .argument("<query>", "Question or search terms")
    .option("-j, --json", "JSON result")
    .action(
      action((pkg: string, query: string, opts: { json?: boolean }) => {
        const result = queryContext({ package: pkg, query });
        if (opts.json) return printJson(result);
        process.stdout.write(formatSearchText({ package: result.package, query: result.query, hits: result.hits }));
        for (const passage of result.passages) {
          process.stdout.write(`\nPassage: ${passage.path}\n${passage.text}\n`);
        }
        for (const gap of result.gaps) {
          const origin = gap.originUri ? ` Original: ${gap.originUri}` : "";
          process.stdout.write(`Gap: ${gap.path} — ${gap.reason}${origin}\n`);
        }
        for (const skip of result.skipped) {
          process.stderr.write(`${CLI}: skipped ${skip.path} (${skip.reason})\n`);
        }
      }),
    );

  program
    .command("phrase")
    .description("Exact phrase scan of OKF cards, parsed markdown, and stored text")
    .argument("<package>", "Path to .zipwiki")
    .argument("<phrase>", "Phrase")
    .option("-j, --json", "JSON hits")
    .action(
      action((pkg: string, phrase: string, opts: { json?: boolean }) => {
        const path = resolvePackagePath(pkg);
        const hits = searchPhrase(path, phrase);
        if (opts.json) return printJson({ package: path, phrase, hits });
        process.stdout.write(`${formatPhraseHits(phrase, hits)}\n`);
      }),
    );

  program
    .command("follow")
    .description("Read one stored text file in windows (offset / next / total)")
    .argument("<package>", "Path to .zipwiki")
    .argument("<path>", "Entry path")
    .option("--offset <n>", "Start offset", (v) => Number(v), 0)
    .option("-j, --json", "JSON window")
    .action(
      action((pkg: string, entry: string, opts: { offset: number; json?: boolean }) => {
        const window = readFollow(resolvePackagePath(pkg), entry, opts.offset);
        if (opts.json) return printJson(window);
        if ("error" in window) throw new AccessError(window.error);
        process.stdout.write(`${formatFollowWindow(window)}\n`);
      }),
    );

  program
    .command("read")
    .description("Print an OKF card, parsed markdown, or entry bodies")
    .argument("<package>", "Path to .zipwiki")
    .argument("[paths...]", "Entry paths (when no --okf / --parsed / --entry)")
    .option("--okf <stem>", "OKF concept stem")
    .option("--parsed <name>", "Parsed primary name (e.g. notes.md)")
    .option("--entry <path>", "Any archive entry path")
    .option("--as-binary", "Force base64")
    .option("-j, --json", "JSON result")
    .action(
      action(
        (
          pkg: string,
          paths: string[],
          opts: { okf?: string; parsed?: string; entry?: string; asBinary?: boolean; json?: boolean },
        ) => {
          const selectors = [opts.okf, opts.parsed, opts.entry].filter(Boolean);
          if (selectors.length > 1) throw new AccessError("Provide one of --okf, --parsed, or --entry");
          const results = opts.okf
            ? [readOkf({ package: pkg, stem: opts.okf })]
            : opts.parsed
              ? [readParsed({ package: pkg, name: opts.parsed })]
              : opts.entry
                ? [readEntry({ package: resolvePackagePath(pkg), path: opts.entry, asBinary: opts.asBinary === true })]
                : readEntries({ package: pkg, paths, asBinary: opts.asBinary === true });
          if (opts.json) return printJson(results.length === 1 ? results[0] : results);
          for (const r of results) {
            if (r.truncated) process.stderr.write(`${CLI}: truncated ${r.path} (${r.totalBytes} bytes)\n`);
          }
          process.stdout.write(formatReadStdout(results));
        },
      ),
    );

  program
    .command("extract")
    .description("Extract verified entries (all, or --path); --fetch-origin also downloads originals")
    .argument("<package>", "Path to .zipwiki")
    .argument("[dest]", "Destination directory (default: under the package home)")
    .option("--path <entry>", "Entry path (repeatable)", collect, [] as string[])
    .option("--fetch-origin", "Download Extra Field 0x014F originals and verify CRC-32")
    .option("--overwrite", "Overwrite existing files")
    .option("-j, --json", "JSON result")
    .action(
      action(
        async (
          pkg: string,
          dest: string | undefined,
          opts: { path: string[]; fetchOrigin?: boolean; overwrite?: boolean; json?: boolean },
        ) => {
          const paths = opts.path.length > 0 ? opts.path : undefined;
          if (opts.fetchOrigin) {
            const result = await extractWithOrigin({
              package: pkg,
              dest,
              paths,
              fetchOrigin: true,
              overwrite: opts.overwrite === true,
            });
            if (opts.json) return printJson(result);
            process.stdout.write(`Extracted ${result.extracted.length} file(s) to ${result.dest}\n`);
            for (const o of result.origins) {
              process.stdout.write(`origin ${o.primaryPath}: ${o.verified ? "verified" : "NOT verified"}${o.path ? ` → ${o.path}` : ""}\n`);
            }
            return;
          }
          const result = extractEntries({ package: pkg, dest, paths, overwrite: opts.overwrite === true });
          if (opts.json) return printJson(result);
          process.stdout.write(`Extracted ${result.extracted.length} file(s) to ${result.dest}\n`);
        },
      ),
    );

  program
    .command("verify")
    .description("Inflate every member and check size, then SHA-256 when recorded or CRC-32 otherwise")
    .argument("<package>", "Path to .zipwiki")
    .option("-q, --quiet", "Exit status only")
    .option("-j, --json", "JSON result")
    .action(
      action((pkg: string, opts: { quiet?: boolean; json?: boolean }) => {
        const result = verifyPackage(pkg);
        if (opts.json) printJson(result);
        else if (!opts.quiet) process.stdout.write(formatVerifyText(result));
        if (!result.ok) process.exitCode = 2;
      }),
    );

  program
    .command("origin")
    .description("Show the Extra Field 0x014F origin of a document; --fetch downloads and verifies it")
    .argument("<package>", "Path to .zipwiki")
    .argument("<selector>", "Parsed path, primary path, or name")
    .option("--link", "Print only the origin URI")
    .option("--fetch", "Download the original and verify CRC-32 / SHA-256")
    .option("-o, --output <path>", "Write the downloaded original here")
    .option("--overwrite", "Overwrite the destination")
    .action(
      action(
        async (
          pkg: string,
          selector: string,
          opts: { link?: boolean; fetch?: boolean; output?: string; overwrite?: boolean },
        ) => {
          if (opts.fetch || opts.output) {
            const fetched = await fetchOrigin({
              package: pkg,
              path: selector,
              dest: opts.output,
              write: Boolean(opts.output),
              overwrite: opts.overwrite === true,
            });
            printJson(fetched);
            if (!fetched.verified) process.exitCode = 2;
            return;
          }
          const found = lookupOrigin({ package: pkg, path: selector });
          if (opts.link) {
            if (!found.originUri) throw new AccessError("No origin URI on this entry");
            process.stdout.write(`${found.originUri}\n`);
            return;
          }
          printJson(found);
        },
      ),
    );

  program
    .command("update")
    .description("Add, replace, or delete documents (OKF index and manifest are rebuilt)")
    .argument("<package>", "Path to .zipwiki")
    .option("--add <file>", "Add a file (repeatable)", collect, [] as string[])
    .option("--del <entry>", "Delete a document (repeatable)", collect, [] as string[])
    .option("--update <spec>", "Replace: FILE or ZIPPATH=FILE (repeatable)", collect, [] as string[])
    .option("-o, --output <path>", "Write to a new package")
    .option("--no-parser", "Do not parse PDFs even when LiteParse is installed")
    .option("--no-okf", "Skip OKF for added files")
    .option("--keep-originals", "Store PDF / Office / image originals even when parsed")
    .option("-q, --quiet", "No progress lines")
    .option("-j, --json", "JSON result")
    .action(
      action(
        async (
          pkg: string,
          opts: {
            add: string[];
            del: string[];
            update: string[];
            output?: string;
            parser: boolean;
            okf: boolean;
            keepOriginals?: boolean;
            quiet?: boolean;
            json?: boolean;
          },
        ) => {
          const parser = opts.parser ? liteParseAdapter() : undefined;
          const result = await updatePackage({
            package: resolvePackagePath(pkg),
            ...(parser ? { hooks: ingestHooksFromPlugins({ parser }) } : {}),
            output: opts.output,
            add: opts.add,
            del: opts.del,
            update: parseUpdateSpecs(opts.update),
            noOkf: opts.okf === false,
            noAiOkf: true,
            omitOriginalDocuments: opts.keepOriginals !== true,
            quiet: opts.quiet === true || opts.json === true,
            log: (line) => process.stderr.write(`[${CLI}] ${line}\n`),
          });
          if (opts.json) return printJson(result);
          for (const w of result.warnings) process.stderr.write(`${CLI}: warning: ${w}\n`);
          process.stdout.write(
            `Updated ${result.package}: +${result.added.length} ~${result.updated.length} -${result.removed.length}\n`,
          );
        },
      ),
    );

  return program;
}
