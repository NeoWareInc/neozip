# neozip-wiki

Create, open, search, read, extract and verify **ZipWiki** (`.zipwiki`) knowledge packages. A `.zipwiki` is a standard ZIP (NeoZip profile) holding:

| Path | Contents |
| --- | --- |
| `META-INF/manifest.json` | NeoZip manifest with the `ai` block (primaries, parser, OKF, digest, origins) |
| `wiki/parsed/{P}.md` | Parsed markdown for a non-text primary `P` (PDF, Office, images) when a parser ran |
| `wiki/okf/` | Open Knowledge Format cards: `index.md`, one card per document, `topics/*.md` |
| `{P}` | The original file of any type, unless it was omitted and recorded as an origin |

A package holds any kind of file. Text files (`.md`, `.txt`, `.csv`, `.json`, source code, …) are stored once and searched as stored; they are never parsed. PDFs are parsed to markdown when [LiteParse](https://www.npmjs.com/package/@llamaindex/liteparse) is installed. Everything else (images, unknown types, PDFs without LiteParse) is stored and compressed as usual but not indexed: an agent reading the package opens those files itself. See [docs/FORMAT.md](docs/FORMAT.md#primaries-of-any-type).

Originals that are not stored keep their URI, CRC-32, size and mtime in Extra Field `0x014F`: on the parse when one was written, and on the primary itself when there is no parse. `origin --fetch` downloads that original and checks it. ZIP I/O is [NeoZipKit](https://www.npmjs.com/package/neozipkit).

The same library serves the zipwiki CLI and MCP server, `neozip-cli`, and web portals (through the `neozip-wiki/browser` entry point).

## Install

```bash
npm install neozip-wiki neozipkit
```

`neozipkit` (`^1.6.3`) is a peer dependency. Node.js 22.15 or later.

For PDF parsing, also install the optional peer `@llamaindex/liteparse` (`^2.17.0`). Without it PDFs are stored as plain files.

## CLI

```bash
neozip-wiki create kb.zipwiki ./docs --title "Warehouse"   # pack any files with rules OKF
neozip-wiki open kb.zipwiki                                # catalog with read hints
neozip-wiki search kb.zipwiki "termination notice"
neozip-wiki query kb.zipwiki "Who maintains the roof?"     # hits, passages and gaps
neozip-wiki read kb.zipwiki --okf lease                    # or --entry lease.md, --parsed report.pdf
neozip-wiki extract kb.zipwiki ./out                       # verified extract
neozip-wiki verify kb.zipwiki                              # SHA-256 (or CRC-32) of every entry
neozip-wiki origin kb.zipwiki report.pdf --fetch           # download and verify an original
neozip-wiki update kb.zipwiki --add new.md --del old.md
```

Add `--json` for machine-readable output (`origin` always prints JSON). Errors print as `neozip-wiki: message`; exit status is `2` for integrity failures and `1` for other errors.

Run `neozip-wiki <command> --help` for all options (compression, origin templates, OKF profiles and more).

Host CLIs can mount the same commands under their own name:

```ts
import { buildProgram } from "neozip-wiki/cli";

await buildProgram({ name: "neozip wiki" }).parseAsync(argv, { from: "user" });
```

## Library

```ts
import { createPackage, openPackage, searchPackage, queryContext, verifyPackage } from "neozip-wiki";

await createPackage({ output: "kb.zipwiki", inputs: ["./docs"], title: "Warehouse" });
const catalog = openPackage("kb.zipwiki");
const { hits } = searchPackage({ package: "kb.zipwiki", query: "termination notice" });
const context = queryContext({ package: "kb.zipwiki", query: "Who maintains the roof?" });
const { ok } = verifyPackage("kb.zipwiki");
```

### Plug-ins

The library stores and searches text files as-is, stores other files unindexed, and builds OKF cards from local rules. The CLI adds `liteParseAdapter()` for PDFs when LiteParse is installed. Applications add the rest. A parser plug-in only sees non-text files, and files it does not accept stay plain primaries:

```ts
import { createPackage, setActivityReporter, type WikiPlugins } from "neozip-wiki";

const plugins: WikiPlugins = {
  parser: { name: "my-pdf-parser", accepts: (p) => p.endsWith(".pdf"), parse: async (p) => ({ markdown: await toMarkdown(p) }) },
  okf: myAiOkfAdapter,          // AI-written OKF cards
  digest: myDigestAdapter,      // package digest
};
await createPackage({ output: "kb.zipwiki", inputs: ["./pdfs"], plugins });
setActivityReporter((event) => telemetry.track(event));
```

### Entry points

| Import | Use |
| --- | --- |
| `neozip-wiki` | Node API: create, open, search, query, read, extract, verify, origin, update |
| `neozip-wiki/browser` | Browser API: `openPackage`, `searchPackage`, `queryPackage`, `testArchiveIntegrity` (ESM, no Node built-ins) |
| `neozip-wiki/core` | Constants, entry types, frontmatter, classification |
| `neozip-wiki/query` | Shared search and query steps (sync and async) |
| `neozip-wiki/archive` | Package writer, ZIP listing, origin Extra Field helpers |
| `neozip-wiki/okf` | Rules OKF: profiles, cards, index, digest |
| `neozip-wiki/access` | The Node API on its own (`createPackage`, `openPackage`, `searchPackage`, …) |
| `neozip-wiki/cli` | `buildProgram({ name })`: the CLI commands as a commander program for host CLIs |

See [docs/BROWSER.md](docs/BROWSER.md) for portals.

## Example

These commands run in the [NeoZip monorepo](https://github.com/NeoWareInc/neozip) at `packages/neozip-wiki`, not from the npm package.

```bash
pnpm example
```

Builds `examples/simple/out/simple.zipwiki` from three small files, runs `open`, `search`, `query`, `read`, `verify` and `extract`, and checks the extracted files against the inputs byte for byte.

```bash
pnpm example:florida-laws
```

Packs three Florida session-law PDFs, two markdown notes, two page images and an unknown `.dat` file. With LiteParse installed the PDFs are parsed and searchable and their originals are replaced by origin URLs (`https://laws.flrules.org/2025/117`); a second package built with `--no-parser` stores them as plain files. In both, the images and the `.dat` file are stored but not indexed.

Both scripts take an optional output directory (`node examples/simple/run.js /tmp/out`).

## Tests

Vitest, via the shared `neozip-test-kit` preset: `pnpm test` (unit + integration), `pnpm test:unit`, `pnpm test:integration`, `pnpm test:e2e` (runs the simple example against `dist`; build first), `pnpm test:watch`, `pnpm test:coverage`. Golden fixtures live in the repo-root `test-corpus/zipwiki/`; `pnpm fixtures` regenerates them.

## Docs

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — module layout and the shared query steps
- [docs/FORMAT.md](docs/FORMAT.md) — the `.zipwiki` package layout
- [docs/BROWSER.md](docs/BROWSER.md) — using the browser entry point in a portal
- [docs/MIGRATION.md](docs/MIGRATION.md) — moving from zipwiki's internal modules

## License

MIT. Copyright (c) 2026 NeoWare, Inc. See [LICENSE](LICENSE).
