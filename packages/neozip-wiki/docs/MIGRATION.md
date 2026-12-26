# Migrating from zipwiki's internal modules

neozip-wiki started as the shared parts of `@zipwiki/zipwiki` (`src/lib/archive`, `src/lib/access`, `src/lib/okf`) and the zipwiki portal's `apps/web/src/lib/nzip`. Packages written by either are byte-compatible: the golden fixtures in `test-corpus/zipwiki` (repo root) regenerate identically.

## Node (zipwiki CLI, MCP, other tools)

| zipwiki | neozip-wiki |
| --- | --- |
| `@zipwiki/zipwiki/archive` | `neozip-wiki/archive` |
| `@zipwiki/zipwiki/access` | `neozip-wiki` (or `neozip-wiki/access`) |
| `@zipwiki/zipwiki/okf` (rules) | `neozip-wiki/okf` |
| `@zipwiki/zipwiki/okf` (AI, providers, `enrichOkf`, ask) | stays in zipwiki; plug in through `OkfAdapter` / `DigestAdapter` |
| pack pipeline (LiteParse / LlamaParse) | stays in zipwiki; plug in through `ParserAdapter` |
| `~/.zipwiki` home | `setHomeDirProvider(() => join(homedir(), ".zipwiki"))` |
| telemetry after pack/update | `setActivityReporter(...)` |
| `[zipwiki] update …` progress lines | `updatePackage({ log })` (default still prints `[zipwiki] update …`) |

### Behavior changes

- **No Merkle roots.** `writeNzipBundle` / `writeNzipCollectionBundle` no longer accept `computeMerkle` or return `merkleRoot`, and `updatePackage` no longer computes one. Compute it in the application from the written package when needed.
- **Read hints name readable parses.** For an OKF hit, `read --parsed` now uses the card's parsed source (`lease.md`), and a primary's full name when the card cites only the primary. Previously a markdown primary produced `--parsed lease`, which did not resolve.
- **`readParsed({ name: "notes.md" })`** reads `wiki/parsed/notes.md` when that entry exists, then an older parse of a markdown primary (`wiki/parsed/notes.md.md`). When neither exists, it reads the text primary `notes.md` itself.
- **`buildWikiSearchIndex` / `serializeWikiSearchIndex`** are no longer exported; packages never contain `wiki/search.json`. The read-side helpers for older archives remain.
- **CLI name.** Library errors print as `neozip-wiki: …`. `formatCatalogText(catalog, cli)` takes the CLI name for its hints (default `zipwiki`).

## Browser (portals)

| `apps/web/src/lib/nzip` | `neozip-wiki/browser` |
| --- | --- |
| `openNzip(buffer, filename)` | `openPackage(input, { filename })` — also takes a `Blob`/`File` or URL |
| `NzipOpenSummary` | `OpenedPackage` |
| `ZipListEntry` | `BrowserEntry` |
| `listZipEntries(reader)` | `listEntries(pkg)` |
| `readZipEntryPayload(reader, entry)` | `readEntryBytes(pkg, entry)` |
| `queryPackage(reader, q)` | `queryPackage(pkg, q)` — identical to Node `queryContext` |
| `searchPackagePhrase`, `readPackageFollow` | same names; take `pkg` (or `{ reader }`) |
| `testArchiveIntegrity`, `integritySummary`, `IntegrityLine` | same names |
| `zipMethodLabel` | `zipMethodLabel` (alias of `zipMethodDisplayName`) |

Functions that took a `ZipReaderBrowser` accept the reader itself or anything with a `reader` property, so `OpenedPackage` can be passed directly.

`queryReadKind` now follows the Node definition: only omittable document types (PDF, Office, images) are binary. The portal previously treated every non-markdown extension as binary, so `.txt` and `.csv` primaries now show up as readable passages.

## Release order

1. **neozipkit 1.6.3** (released). The published 1.6.2 `dist/browser.js` requires `./ZipReaderBrowser`, which the browser build does not contain, so `neozip-wiki/browser` needs the fixed release.
2. **neozip-wiki 0.1.0** (released from the former `neozip-libs` repo; later releases come from the NeoZip monorepo).
3. **ZipWiki CLI, MCP and portal.** Replace the `file:../../../neozipkit/packages/neozip-wiki` dependency with `neozip-wiki@^0.1.0`; CI and hosted builds cannot resolve the sibling path.
4. **NeoZip CLI.** `pnpm switch:prod` moves `neozip-wiki` to `^0.1.0` (with `neozipkit` and `neozip-blockchain` at `^1.6.3`), then release.
