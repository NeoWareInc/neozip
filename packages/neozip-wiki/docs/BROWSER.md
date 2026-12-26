# Using neozip-wiki in a web portal

`neozip-wiki/browser` opens a `.zipwiki` in the page and gives the same catalog, search, query passages and integrity results as the CLI and MCP. It is ESM with no Node built-ins; ZIP reads go through NeoZipKit's `ZipReaderBrowser`, using HTTP range requests for URLs and `Blob.slice` for files.

```bash
npm install neozip-wiki neozipkit
```

## Open a package

```ts
import { openPackage } from "neozip-wiki/browser";

// From a file input or drag-and-drop (the File name becomes pkg.filename):
const pkg = await openPackage(fileInput.files[0]);

// From a URL (range reads when the server supports them):
const remote = await openPackage(new URL("/packages/handbook.zipwiki", location.href));

// From bytes you already have:
const fromBytes = await openPackage(arrayBuffer, { filename: "handbook.zipwiki" });
```

`OpenedPackage` carries what an overview page needs: `filename`, `entryCount`, `methods` (e.g. `["Stored", "Zstd"]`), `digest`, `notice`, `primaries` (with origin URI, size and CRC-32), `parsed`, `okf` (`present`, `concepts`), plus `entries` and the shared `reader`.

## Search and query

```ts
import { searchPackage, queryPackage } from "neozip-wiki/browser";

const hits = await searchPackage(pkg, "termination notice");
// [{ kind: "okf" | "parsed" | "text", path, title, score, snippet, ... }]

const context = await queryPackage(pkg, "Who maintains the roof?");
// { hits, excerpts, passages, gaps, skipped }
```

`queryPackage` is what a chat or answer panel should send to a model: ranked hits, the top bodies, cited passages and the gaps (documents whose originals are not in the package, with their origin URIs).

## Read entries

```ts
import { readEntryText, readPackageFollow, searchPackagePhrase, originLink } from "neozip-wiki/browser";

const markdown = await readEntryText(pkg, "lease.md"); // text primaries are read as stored
const window = await readPackageFollow(pkg, "wiki/parsed/report.pdf.md", 0); // or { error }
const phraseHits = await searchPackagePhrase(pkg, "sixty days");
const href = originLink(pkg.entries, "wiki/parsed/report.pdf.md"); // original's URI, or null
```

`readPackageFollow` refuses binary originals with `NO_EXTRACT_REASON`, and reports `CRC-32 mismatch: <name>` or `SHA-256 mismatch: <name>` when an entry is corrupt.

## Integrity

```ts
import { testArchiveIntegrity, integritySummary } from "neozip-wiki/browser";

const lines = await testArchiveIntegrity(pkg, (line) => render(line)); // streams one line per entry
status.textContent = integritySummary(lines); // "No errors detected in 13 files."
```

Each line checks the entry's SHA-256 (Extra Field `0x014E`) or, without one, its CRC-32, and the manifest `content[].sha256` when present (through `crypto.subtle`). The loop yields to the event loop between entries so the page stays responsive.

## Vite

No special config is needed. A minimal page:

```ts
// main.ts
import { openPackage, searchPackage } from "neozip-wiki/browser";

const input = document.querySelector<HTMLInputElement>("#file")!;
const out = document.querySelector("#out")!;

input.addEventListener("change", async () => {
  const pkg = await openPackage(input.files![0]!);
  const hits = await searchPackage(pkg, "summary");
  out.textContent = `${pkg.filename}: ${pkg.entryCount} entries\n` + hits.map((h) => `${h.score.toFixed(1)}  ${h.path}`).join("\n");
});
```

```html
<input id="file" type="file" accept=".zipwiki,.nzip" />
<pre id="out"></pre>
<script type="module" src="/main.ts"></script>
```
