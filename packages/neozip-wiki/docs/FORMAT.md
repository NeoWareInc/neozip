# The `.zipwiki` package

A `.zipwiki` is an ordinary ZIP archive written with the NeoZip profile. Any ZIP tool can list and extract it. The normative spec is the ZipWiki profile in the zipwiki repository (`doc/ZIPWIKI_APPNOTE.md`) on top of the NeoZip wire format (`doc/format/NEOZIP_APPNOTE.md`). This page summarizes what neozip-wiki reads and writes.

`.nzip` is the legacy extension; it is read the same way.

## Entry order

```
META-INF/manifest.json          first, so readers find it without a full scan
wiki/okf/index.md               OKF index (when OKF is present)
wiki/okf/{stem}.md              one OKF card per document
wiki/okf/topics/{tag}.md        topic pages
wiki/parsed/{P}.md              parsed markdown for a non-text primary P
{P}                             originals, unless omitted
```

`P` is the primary's path in the package, so `report.pdf` parses to `wiki/parsed/report.pdf.md`. When two inputs map to the same path, later ones go under `content/<n>/`.

`wiki/`, `parsed/` and `wiki/okf/` are what this writer uses. Readers take the locations from the manifest (`ai.root`, `ai.parsedDir`, `ai.okf.root`, `ai.okf.index`), so packages with another AI root (`ai/`, `context/`) open the same way.

## Primaries of any type

A package can hold any kind of file. What the writer does depends on the file type:

| Input | Stored as | `wiki/parsed/{P}.md` | OKF card | Searchable |
| --- | --- | --- | --- | --- |
| Known text type (`.md`, `.txt`, `.csv`, `.json`, `.yaml`, `.html`, source code, `README`, `Makefile`, …) with UTF-8 bytes | the original, once | never | yes | yes, the stored file itself |
| A type a parser plug-in accepts (PDF with LiteParse, …) | the parse; the original too unless omitted | yes | yes | yes, the parse |
| Anything else: images, archives, unknown extensions, PDFs with no parser | the original, compressed as usual | no | no | no |

Text files are never parsed: the stored primary is already the readable text, so a parse would only duplicate it. The manifest records `hasParsed: false` and a textual `mimeType` (`text/*`, `application/json`, …) for each text primary, and its OKF card cites the primary (`../../lease.md`) and no parse. Text is recognised by name only. A file with an unknown extension is not opened to guess its contents, even if it happens to be text.

Files of other types are plain primaries. They are listed in `ai.primaries` with their `mimeType` (`application/octet-stream` when unknown) and `hasParsed: false`, but the package has no extract or OKF card for them and search does not see them. A reader or AI agent that needs them opens the stored bytes itself (`read --entry {P}`). When a parser accepts a file and fails, the writer warns and stores the file the same way.

Packages written before this rule may still hold `wiki/parsed/lease.md.md` beside `lease.md`. Readers search the parse and skip the duplicate primary.

## Manifest

`META-INF/manifest.json` carries `format: "neozip"`, `specVersion`, `profiles: ["zipwiki"]` and an `ai` block:

| Field | Meaning |
| --- | --- |
| `root`, `parsedDir` | `wiki`, `parsed` |
| `primaryCount`, `parsedCount`, `originalBytes` | counts for the overview |
| `digest` | one-paragraph package summary |
| `notice` | optional notice shown with the package (also prepended to the OKF index) |
| `okf` | `present`, `root`, `index`, `version` |
| `parser` | engine used for parsed markdown, with complexity / OCR details when known |
| `primaries[]` | `path`, `mimeType` (textual for text primaries), `documentType`, `hasParsed`, optional `origin` |

## Origins (Extra Field `0x014F`)

When an original is not stored, its parse entry carries Extra Field `0x014F` with what is known about the original: URI, CRC-32 or SHA-256, size and mtime. The default is to omit a PDF, Office file or image only after a parser has written its parse; an unparsed image or PDF stays in the package. A primary with no parse (a text primary, or an unparsed binary) carries `0x014F` on its own entry. The manifest `primaries[].origin` mirrors the URI and size. `neozip-wiki origin --fetch` downloads the original and checks it against those values. When the package recorded no CRC-32, SHA-256 or size, the result says `verified: false`.

An OKF card for an original that is not stored cites its origin URI, or its path in the package when there is none, plus the parse. Cards never contain a path on the computer that made the package.

## Integrity

Every entry has a ZIP CRC-32. With `--sha256`, entries also get Extra Field `0x014E` (SHA-256). `verify` inflates every entry and checks the SHA-256 when there is one, otherwise the CRC-32. The browser `testArchiveIntegrity` also checks the manifest's `content[].sha256` when present.

## Paths a package must not contain

These are never written, and the next `update` removes them from older packages:

- `wiki/search.json` — search reads the OKF markdown directly
- `wiki/okf/log.md` — optional in OKF; ZipWiki does not emit it
- `wiki/okf/topics/pdf.md` — a file-type tag is not a topic

`verify` lists any of them it finds under `forbidden`. That is a warning. `verify` fails when a parse or asset belongs to a document that is neither stored nor declared as omitted (`orphans`), or when there is material under a second AI root (`mixedRoots`).

## Compression

Entries use Zstandard (method 93) by default; `--compression deflate` uses method 8 for older ZIP readers, and `--compression store` stores everything. Already-compressed files (PDFs, images, archives) are always stored.
