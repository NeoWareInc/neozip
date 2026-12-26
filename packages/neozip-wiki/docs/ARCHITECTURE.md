# Architecture

neozip-wiki is one TypeScript source tree with two builds:

- **CommonJS** (`dist/`) for Node: the CLI, zipwiki, MCP servers and neozip-cli.
- **ESM** (`dist/browser-esm/`) for web portals: `src/browser`, `src/query` and `src/core` only.

```
src/
├── core/       constants, entry types, frontmatter, document classification   (browser-safe)
├── query/      search, evidence, phrase/follow, context, origin, read hints   (browser-safe)
├── browser/    ZipReaderBrowser binding: openPackage, search, query, integrity (browser-safe)
├── archive/    package writer, ZIP listing/reading, origin Extra Field, rewrite (Node)
├── okf/        rules OKF: profiles, cards, index/topics sync, digest           (Node)
├── access/     Node API: create, open, search, query, read, extract, verify, origin, update
├── plugins/    ParserAdapter, OkfAdapter, DigestAdapter, HomeDirProvider, ActivityReporter
├── cli/        commander program (bin: neozip-wiki)
└── index.ts    Node entry: access + selected core + plugins + namespaces
```

ESLint forbids `node:*`, Node built-ins and `neozipkit/node` in `core/`, `query/` and `browser/`. `pnpm check:browser-bundle` bundles `dist/browser-esm` with esbuild for the browser platform to prove it.

## One query implementation, two runtimes

Search, evidence, phrase scans and query context are written once in `query/` as generators that **ask for entry text** instead of reading it:

```ts
type ReadStep<T> = Generator<ReadRequest, T, string | null>;
```

Each step yields `{ name, ... }` when it needs an entry body and receives the text (or `null`). Two drivers run the same step:

- `runSync(step, syncTextReader(source))` — Node, over an open ZIP file handle (`access/source.ts`, `runOnPackage`).
- `runAsync(step, asyncTextReader(source))` — browsers, over `ZipReaderBrowser` (`browser/source.ts`).

Because ranking, excerpts, passages and gaps come from the same code, the CLI, MCP and a portal return identical results for the same package. `tests/browser/parity.test.ts` checks this on every query type.

Reads are strict for search (a corrupt entry throws) and lenient for evidence, phrase and context (the entry is skipped and listed in `skipped`).

## Plug-ins

The library stores known text files as-is, classifies documents and writes OKF cards from local rules. It does not parse text. Everything that needs a network, a model or an app-specific home directory is a plug-in:

| Plug-in | Supplies | zipwiki implementation |
| --- | --- | --- |
| `ParserAdapter` | markdown for PDFs, Office files, images | LiteParse, LlamaParse |
| `OkfAdapter` | AI-written OKF cards | hosted / local AI OKF |
| `DigestAdapter` | package digest | AI digest |
| `HomeDirProvider` | default extract and fetch directory | `~/.zipwiki` |
| `ActivityReporter` | create/update events | telemetry |

`createPackage` takes `plugins` directly; `updatePackage` takes hooks, which `ingestHooksFromPlugins` builds from the same object.

## Writing a package

`createPackage` (and `updatePackage` for changes):

1. Walk the inputs; skip dot files, the notice file and origin list files.
2. Store files of a known text type as text primaries, with no parse. Send other files to `plugins.parser` when the caller supplies one. The CLI passes `liteParseAdapter()` for PDFs when LiteParse is installed. Files no parser accepts, and files whose parse fails, are plain primaries: stored, with no extract and no OKF card.
3. Build one OKF card per document from the rules profile (`auto`, `book`, `legislation`, `invoice`, `earnings`; `generic` is the default card), or from the OKF plug-in.
4. Sync `wiki/okf/index.md` and topic pages; fail on any card source that points outside the package.
5. Build the digest; resolve origins (`--origins`, templates, `file:` URIs) into Extra Field `0x014F`.
6. Write the ZIP with NeoZipKit (`writeNzipCollectionBundle`), manifest first.

The library computes no Merkle roots; applications that need one compute it from the written package.
