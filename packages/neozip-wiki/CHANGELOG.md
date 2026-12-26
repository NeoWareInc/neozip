# neozip-wiki

## 1.0.0

### Minor Changes

- dfb21a3: Match NeoZip Application Note 1.0.

  - OKF cards no longer contain the path of the source file on the computer that made the package. A card for an original that is not stored cites its origin URI, or its path in the package.
  - Readers use the locations that the manifest declares (`ai.root`, `ai.parsedDir`, `ai.okf`) instead of always `wiki/`, in Node and in the browser. New packages may only use a registered AI root (`wiki`, `ai`, `context`), and `wiki` for ZipWiki packages.
  - The manifest is found in any letter case. A package with two manifests is rejected.
  - `verify` fails when a parse or asset has no document (`orphans`) or there is a second AI root (`mixedRoots`). Creating or updating a package rejects orphan assets too.
  - `update` keeps the package notice in the OKF index and removes the `timestamped` profile together with the timestamp.
  - Search skips a binary file with a text extension when the manifest records a binary type, and more file types get their own MIME type.
  - An origin stored on a document that has no parse shows up in the catalog. `OriginSummary.parsedPath` is now optional: it is absent when the package has no parse for the document.
  - `OKF_PROFILES` and the command-line help list `earnings`.
  - Breaking: `buildZipWikiOkfSources` no longer takes `absolutePath` (pass `originUri`), and the unused `buildCollectionLlmsTxt`, `buildStructuredPack` and `readStructuredPackMember` helpers for the pre-0.2 layout are gone.

### Patch Changes

- Updated dependencies [6bc4921]
  - neozipkit@1.7.0

## 0.1.1

### Patch Changes

- 2a40529: Integrity checks are now enforced. `ZipReaderNode`, `ZipReaderBrowser` and neozip-wiki check an entry's SHA-256 when it has one, and its CRC-32 only when it does not, matching extraction. In neozip-wiki, `VerifyPayloadResult.crcOk` is absent when CRC-32 was not checked. `neozip extract` and `neozip test` exit with status 87 when an archive no longer matches its timestamp or token, and extract refuses before writing (`--skip-blockchain` overrides). Extract exits with status 1 when any entry fails, instead of 0. Directory entries are no longer Merkle leaves; proofs that included them still verify. Creating, stamping and overwriting files now works when the temp directory is on another disk.
- 2a40529: Republish from the NeoZip monorepo under the MIT license, with a LICENSE file in the tarball. npm cannot replace the earlier UNLICENSED 1.0.0 and 0.1.0 releases.
- Updated dependencies [2a40529]
- Updated dependencies [2a40529]
  - neozipkit@1.6.4

## 0.1.0

### Initial release

- Create `.zipwiki` packages from any files. Known text types (`.md`, `.txt`, `.csv`, `.json`, source code, `README` and so on) with UTF-8 bytes are stored once as primaries and never parsed, so there is no duplicate `wiki/parsed/{P}.md`. The manifest records `hasParsed: false` and a textual `mimeType`, and OKF cards cite the primary. Rules profiles are `auto`, `book`, `legislation`, `invoice` and `generic`, plus topic pages, a package digest and an optional notice.
- Search, `query` evidence, `phrase`, `follow` and the browser entry point read text primaries directly. Document-text hits on them have `kind: "text"` with the hint `read --entry <path>`, and `read --parsed <name>` falls back to the text primary. Text primaries larger than 16 MiB are not scanned.
- Files of any other type (images, archives, unknown extensions, PDFs with no parser) are plain primaries: stored and compressed as usual and listed in the manifest, with no extract, no OKF card, no warning, and no search. Parser plug-ins only receive non-text files; `ParserAdapter.accepts` returning false makes a plain primary, and a parse that throws stores the file the same way with a warning.
- Optional PDF parsing with LiteParse: install `@llamaindex/liteparse` (optional peer dependency). The CLI `create` and `update` commands parse PDFs with it (text layer, no OCR) unless `--no-parser` is set. The library exports `liteParseAdapter()` and `liteParseAvailable()` for applications to pass as `plugins.parser`.
- `ingestHooksFromPlugins(plugins)` takes only the plug-ins object, and `UpdateIngestHooks.parse` may resolve `null` for "no parser for this type".
- `read --parsed <name>` finds a parse stored in a subfolder (`wiki/parsed/laws/Ch_2025-117.pdf.md`) by its file name when the name is unique.
- Primaries without a parse carry Extra Field `0x014F` on their own entry. `origin` and `open` find it there. Older packages that hold both `doc.txt` and `wiki/parsed/doc.txt.md` still work: search uses the parse and skips the duplicate primary.
- Source example `examples/florida-laws` (`pnpm example:florida-laws`): three Florida session-law PDFs, markdown notes, page images and an unknown data file, packed with and without LiteParse.
- Open, list, search, query (hits, excerpts, cited passages and gaps), phrase-scan, read, extract, verify and update packages.
- Origins: Extra Field `0x014F` from origin lists, URL templates or `file:` URIs; `origin --fetch` downloads and verifies originals.
- Plug-ins for document parsers, AI OKF, digests, the home directory and activity reporting.
- `neozip-wiki/browser`: an ESM entry point for web portals with the same search and query results as Node, plus streaming integrity checks.
- `neozip-wiki` CLI: `create`, `open`, `list`, `search`, `query`, `phrase`, `follow`, `read`, `extract`, `verify`, `origin`, `update`.
- `neozip-wiki/cli`: `buildProgram({ name })` so host CLIs (for example `neozip wiki` in NeoZip CLI) mount the same commands.
- Packages never contain `wiki/search.json`, `wiki/okf/log.md` or `wiki/okf/topics/pdf.md`; `update` removes them from older packages.
