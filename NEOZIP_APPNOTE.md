# NeoZip Application Note

| | |
| :---- | :---- |
| **Format** | `.nzip` (ZIP profile) |
| **Specification version** | **1.0.0** |
| **Status** | Release — extends PKWARE APPNOTE 6.3.10 |
| **Document date** | 2026-12-26 |
| **Source** | `NEOZIP_APPNOTE.md` at the root of the NeoZip monorepo |
| **Canonical publication** | [https://neozip.io/spec/appnote](https://neozip.io/spec/appnote) |
| **Version history (web)** | [https://neozip.io/spec/appnote/history](https://neozip.io/spec/appnote/history) |
| **Base specification** | [APPNOTE.TXT](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT) (PKWARE `.ZIP` File Format Specification, Version 6.3.10) |
| **Related** | [ZIPWIKI_APPNOTE.md](https://github.com/NeoWareInc/format-specs/blob/main/ZIPWIKI_APPNOTE.md) (ZipWiki AI / `wiki/` extensions) · [OKF_SPEC.md](https://github.com/NeoWareInc/format-specs/blob/main/OKF_SPEC.md) · [OKF_ZIPWIKI_VS_SPEC.md](https://github.com/NeoWareInc/format-specs/blob/main/OKF_ZIPWIKI_VS_SPEC.md) |

This copy is NeoZip Application Note **1.0.0**, the first Application Note
published with the open-source NeoZip code. It re-audits every section against
the NeoZip open-source reference implementations (`neozipkit`, `neozip-cli`,
`neozip-wiki`, `neozip-prune`, `neozip-blockchain`, `neozip-mcp`) and documents
the full ZipWiki and part pruning wire formats. Where a reference
implementation currently deviates from this text, the deviation is an
implementation bug, and the relevant section says how readers tolerate
archives already written that way.

The latest revision is always published at **https://neozip.io/spec/appnote**;
earlier revisions and the full change log are linked from
**https://neozip.io/spec/appnote/history**. When `META-INF/manifest.json` is
present, it declares the specification version via `specVersion` (§4.1).

---

## 0. Purpose and relationship to PKWARE APPNOTE

This document defines the **NeoZip profile** of the ZIP format: a compatible ZIP
container with integrity extras, optional blockchain and recipient-access
sidecars, optional **part-pruned** Office/PDF content (§9.1.2), and optional AI /
knowledge payloads (ZipWiki).

1. Every NeoZip archive (whatever its file extension, §2.3) **MUST** be a valid
   ZIP file per PKWARE APPNOTE 6.3.10. In particular:
   - Central-directory variable fields **MUST** appear in PKWARE order:
     file name, then extra field, then file comment (APPNOTE §4.3.12).
   - `version needed to extract` **MUST** be set per §9.1 and **MUST NOT** be a
     copy of `version made by`.
   - Sizes, CRC-32, and offsets that do not fit their 16- or 32-bit fields
     **MUST** use Zip64 (§9.4).
2. This profile **adds** entry-name conventions, Extra Field IDs (§7.1),
   compression-method usage (§9.1), encryption forms (§9.2), optional reserved
   top-level AI roots (§1.2), and an optional advanced features manifest
   (`META-INF/manifest.json`, §2).
3. Features not present in a given archive are simply absent. Readers
   **MUST** ignore unknown Extra Fields and unknown `META-INF/` entries
   (APPNOTE §4.5 / §4.6).
4. Normative PKWARE record layouts are defined in
   [APPNOTE.TXT](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT).
   This note restates only the PKWARE rules NeoZip depends on (Zip64 §9.4, name
   encoding §9.5, data descriptors §9.8) and the NeoZip-specific choices within
   them.

Where this document conflicts with PKWARE on wire layout, **PKWARE wins**. Where
this document defines NeoZip-only conventions, this document wins for
NeoZip-aware tools.

**Integrity, minting, timestamping, and recipient decryption do not require
`META-INF/manifest.json`.** They rely on the central directory, Extra Field
`0x014E`, and optional `META-INF/*.NZIP` sidecars (§7–§9). Recipient decryption
uses `ACCESS.NZIP` plus content-entry AES (§9.3) and likewise **MUST NOT**
require `manifest.json`. The manifest is an optional structured control surface
for **advanced package features** (§2) — AI / ZipWiki discovery is one consumer,
not the only one.

This note is only the **on-wire** contract for a single NeoZip package.
Product architecture (ingest phases, UI, CLI flags) is out of scope except where
an informative note names reference-implementation behaviour. Wire-level rules
for omit-original packages, `0x014F` placement, parsed-entry timestamps,
collision rewrite, and integrity interaction are normative **here** (§3.2, §3.5,
§5.4, §7.1.1.2, §7.6). ZipWiki product conventions (`.zipwiki` filename, stage
tree, CLI flags, pack-time origin sidecar resolution, parser registry fields)
live in
[ZIPWIKI_APPNOTE.md](https://github.com/NeoWareInc/format-specs/blob/main/ZIPWIKI_APPNOTE.md).

*Informative:* the reference implementations are the `neozipkit` library, the
`neozip` command-line tools (`neozip-cli`), `neozip-blockchain`, `neozip-prune`,
and `neozip-wiki`. Where they do not yet follow a normative rule of this
revision, the rule stands and the implementation is expected to change.

---

## 1. Two reserved namespaces

### 1.1 `META-INF/` — package metadata

`META-INF/` holds optional package control, blockchain, access, and prune
metadata. The following names are **reserved** by this note. All of them are
subject to the case rules of §1.3.

| Entry | Status | Role |
| :---- | :---- | :---- |
| `META-INF/manifest.json` | Optional | Advanced features manifest (§2, §4). **REQUIRED** when package AI materials are present (§1.2, §2.1). **MAY** be used for other advanced discovery without AI |
| `META-INF/TOKEN.NZIP` | Optional | On-chain token binding (§8.3) |
| `META-INF/NZIP.TOKEN` | **Legacy, read-only** | Earlier spelling of `TOKEN.NZIP`. Writers **MUST NOT** emit it. Readers **SHOULD** accept it when `TOKEN.NZIP` is absent. When both are present, readers **MUST** use `TOKEN.NZIP` and ignore `NZIP.TOKEN`. Writers that add `TOKEN.NZIP` **SHOULD** remove `NZIP.TOKEN` |
| `META-INF/TIMESTAMP.NZIP` | Optional | Confirmed timestamp proof (§8.4) |
| `META-INF/TS-SUBMIT.NZIP` | Optional | Pending timestamp submit (§8.4) |
| `META-INF/ACCESS.NZIP` | Optional | Recipient / hybrid encryption sidecar (§9.3) |
| `META-INF/PRUNE.NZIP` | **REQUIRED when part pruning is used** | Part-prune manifest / Pruned Data Table (§9.1.2). An archive containing any method 208 or 209 entry **MUST** contain it |
| `META-INF/PRUNE/ITEMS/<TYPE>-<CRC32>.PRN` | Optional (per §9.1.2) | Shared container part (method 209) for method 208 rebuilds |
| `META-INF/PRUNE/FLATE.NZFP` | **REQUIRED when `matchMode` is `0x04` (or legacy `0x03`)** | Solid pack of inflated Deflate/Flate members (§9.1.2). **MUST** use compression method 0 (Store); its payload is internally compressed |
| `META-INF/TS-SUBMIT.OTS`, `META-INF/TIMESTAMP.OTS` | **Obsolete** | OpenTimestamps sidecars removed in 0.3.0. Writers **MUST NOT** emit them. Readers **MUST NOT** treat them as proofs; they **MAY** show a migration notice. Writers that rewrite `META-INF/` **MAY** drop them |

Rules for every `META-INF/**` entry:

1. `META-INF/**` entries are **metadata**, not content. They **MUST** be
   excluded from archive Merkle leaves (§7.3, §7.4). High-level "extract
   content" operations **MUST NOT** write them to the output tree unless the
   caller explicitly asks for metadata; low-level ZIP listing and raw-entry
   access **MAY** expose them.
2. `META-INF/**` entries **MUST NOT** be encrypted (general-purpose bit 0
   clear, no `0x024E` / `0x9901`), so discovery, proofs, and recipient wraps are
   readable without a password. If an entire package must be confidential, wrap
   it in an outer encrypted container instead.
3. Compression of `META-INF/**` entries follows §9.1.1.
4. Names under `META-INF/` other than those listed above are not reserved by
   this note. Readers **MUST** ignore unknown `META-INF/` entries. Future
   blockchain, integrity, or profile sidecars **MAY** use `META-INF/` when
   registered in a later revision of this note.
5. Writers **MUST** emit the canonical spellings shown in the table above
   (`META-INF/` and the `*.NZIP` / `*.NZFP` / `*.PRN` names in uppercase;
   `manifest.json` in lowercase).

**NeoZip discovery (any one is enough):** Extra Field `0x014E` on content
entries; or `META-INF/TOKEN.NZIP` / `META-INF/NZIP.TOKEN` /
`META-INF/TIMESTAMP.NZIP` / `META-INF/TS-SUBMIT.NZIP`; or `META-INF/ACCESS.NZIP`
(§9.3); or `META-INF/PRUNE.NZIP` (§9.1.2); or an entry with Extra Field `0x024E`
(§9.2.1); or `META-INF/manifest.json` with `"format": "neozip"`. Absence of all
of these means a plain ZIP (or another profile).

### 1.2 AI root — package AI namespace

ZipWiki and agent materials live under a **single top-level AI root directory**
named by the writer and declared in `META-INF/manifest.json` (`ai.root`). When
any material under an AI root is present — or when the package claims an AI
profile such as `"zipwiki"` or `"ai-aware"` — `META-INF/manifest.json` **MUST**
be present and include a valid `ai` object (§4.3). Product-specific CLI and
ingest conventions live in
[ZIPWIKI_APPNOTE.md](https://github.com/NeoWareInc/format-specs/blob/main/ZIPWIKI_APPNOTE.md).
Registered roots:

| Directory | Recommendation |
| :---- | :---- |
| **`wiki/`** | **ZipWiki standard layout** (**REQUIRED** for `"zipwiki"` profile writers) — parse + OKF as a readable wiki tree |
| **`ai/`** | Compact root for non-ZipWiki `"ai-aware"` profiles |
| **`context/`** | Retrieval-context root for non-ZipWiki `"ai-aware"` profiles |

Writers **MUST** emit `"wiki"` when claiming the `"zipwiki"` profile, or one of
`"wiki"`, `"ai"`, or `"context"` for general `"ai-aware"` packages (pre-0.2
prototypes used `"codex"`, which new writers **MUST NOT** emit). Mixing multiple
AI roots in one package is **invalid**. Readers **MUST** resolve the AI root
from `ai.root` (defaulting to `"wiki"` only when inspecting unmanifested legacy
layouts).

**Layout under the AI root** (example uses `wiki/`):

```text
archive.zipwiki
├── META-INF/
│   ├── manifest.json              # Advanced features manifest (REQUIRED for ZipWiki)
│   └── TOKEN.NZIP                 # Blockchain metadata (optional)
├── notes.md                       # Text primary (stored as-is, never parsed — §3.2.2)
├── photo.bin                      # Unindexed primary (no parse, no OKF card by default)
└── wiki/                          # AI root (ai.root)
    ├── okf/                       # Optional Open Knowledge Format tree (§6)
    │   ├── index.md               # Bundle listing + okf_version (ZipWiki SHOULD emit)
    │   ├── document.md            # Concept for document.pdf (stem = primary basename)
    │   ├── notes.md               # Concept for notes.md (cites ../../notes.md)
    │   └── topics/                # Optional shared-tag topic cards (§6.1)
    │       └── finance.md
    └── parsed/                    # Parsed markdown per non-text primary (§5)
        ├── document.pdf.md        # Parse for document.pdf (primary stored or omitted — §3.2.1)
        └── document.pdf.assets/
            └── image_1.png
```

ZipWiki producers **SHOULD** emit one OKF concept file (`{R}/okf/{stem}.md`,
where `stem` is the primary basename without its final extension) for each
parsed primary and each text primary (§3.2.2), plus `index.md` and optional
`topics/{tag}.md` pages (§6.1). Unindexed primaries **SHOULD** omit an OKF
concept card, though readers **MUST** accept a filename/type stub card when
present. A legacy package-level `document.md` alone remains valid OKF, but new
writers **SHOULD** prefer per-primary concepts. OKF **MAY** be omitted entirely
(`ai.okf` absent or `present: false`) while still shipping `parsed/` (and vice
versa).

Layouts with `ai/` or `context/` match this structure except for the top-level
directory name.

### 1.3 Path case rules

**Writers MUST** emit:

- `META-INF/` (uppercase) whenever any reserved meta entry is written
- `META-INF/manifest.json` (lowercase file name) when package AI materials are
  present, or when the writer chooses to emit advanced feature discovery (§2)
- Uppercase blockchain files: `META-INF/TOKEN.NZIP`, `META-INF/TIMESTAMP.NZIP`,
  `META-INF/TS-SUBMIT.NZIP` when those features are used. Writers **MUST NOT**
  emit the legacy `META-INF/NZIP.TOKEN` or the obsolete `*.OTS` names (§1.1)
- Uppercase recipient-access sidecar: `META-INF/ACCESS.NZIP` when hybrid
  encryption is used (§9.3)
- Uppercase prune sidecars: `META-INF/PRUNE.NZIP`, and under
  `META-INF/PRUNE/` the `ITEMS/<TYPE>-<CRC32>.PRN` names and `FLATE.NZFP` when
  part pruning is used (§9.1.2)
- AI root: `wiki/`, `ai/`, or `context/` exactly as declared in the
  manifest when AI materials are present

**Readers MUST** discover reserved `META-INF/` entries with **ASCII
case-insensitive** comparison: only `A`–`Z` fold to `a`–`z`; no Unicode case
folding or locale rules apply. For this comparison only, a `\` separator in a
stored name is treated as `/`. The reserved targets are:

`META-INF/manifest.json`, `META-INF/TOKEN.NZIP`, `META-INF/NZIP.TOKEN`,
`META-INF/TIMESTAMP.NZIP`, `META-INF/TS-SUBMIT.NZIP`, `META-INF/ACCESS.NZIP`,
`META-INF/PRUNE.NZIP`, and `META-INF/PRUNE/FLATE.NZFP`.

`META-INF/PRUNE/ITEMS/` names are matched the same way, as listed in
`PRUNE.NZIP` (§9.1.2).

**Duplicate reserved names.** If more than one central-directory entry matches
the **same** reserved target under this comparison (for example
`META-INF/TOKEN.NZIP` and `META-INF/token.nzip`), the archive is **malformed**.
A reader that looks up, verifies, or acts on that target **MUST** reject the
archive (or at minimum fail that operation with an error) and **MUST NOT**
silently pick one spelling. `META-INF/TOKEN.NZIP` and `META-INF/NZIP.TOKEN` are
**different** targets; both present is not malformed and is resolved by §1.1.

**Content and AI-tree paths** are case-preserving as stored. Readers **MUST
NOT** fold case when comparing content paths, sorting Merkle leaves (§7.3,
§7.4), or pairing primaries with parses. Extractors writing to case-insensitive
file systems **SHOULD** detect names that collide only by case and report or
rename them rather than silently overwrite.

Name bytes are decoded per §9.5 before any of the comparisons above.

---

## 2. `META-INF/manifest.json` — advanced features control surface

### 2.1 Role

`META-INF/manifest.json` is an **optional** structured control file for
**advanced package features**. It gives writers a place to declare profile
claims, discovery summaries, and feature-specific registries so tools can
understand the package without parsing only low-level ZIP headers.

It is **not** exclusive to AI. AI / ZipWiki packaging (§1.2, §4.3) is one
advanced consumer of this file. Other advanced uses include agent-facing profile
summaries (`"tokenized"`, `"timestamped"`, …), content indexes,
compression/encryption discovery hints, and future feature registries
registered in later revisions of this note.

It is **not** required for core cryptographic operations, and tools **MUST
NOT** require it for:

- Integrity verification (ZIP CRC-32, Extra Field `0x014E`, Merkle §7)
- Minting or verifying tokens (`TOKEN.NZIP`)
- Timestamp submit / confirm (`TS-SUBMIT.NZIP`, `TIMESTAMP.NZIP`)
- Recipient unwrap / content decrypt (`ACCESS.NZIP`, §9.3)
- Rebuilding part-pruned entries (`PRUNE.NZIP`, §9.1.2)

It **MUST** be present when any entry exists under an AI root (§1.2), or when
the writer claims the profile `"zipwiki"` or `"ai-aware"`. Writers **MAY** also
emit it for non-AI advanced discovery (for example tokenized or
access-controlled packages that want machine-readable summaries).

When present, it **MUST**:

1. Set `format` to `"neozip"`.
2. Set `specVersion` per §4.1 (a non-empty string naming the minimum revision of
   this note needed to interpret the manifest). Packages that use ZipWiki AI
   roots (`wiki/` / `ai/` / `context/`) **MUST** declare at least `"0.2.0"`.
3. Set `createdAt` per §4.1 (RFC 3339, UTC).
4. Include the `ai` object (§4.3) whenever any entry exists under an AI root or
   `profiles` contains `"zipwiki"` or `"ai-aware"`, and omit `ai` otherwise.

When present, it **MAY**:

1. List `profiles` for feature discovery (§4.2).
2. Include other feature-specific registries and informative fields (§4.2).

The **ZIP central directory** is authoritative for entry names, sizes, methods,
and offsets. Per-entry content hashes **SHOULD** use Extra Field `0x014E` (§7).
Sidecar proofs under `META-INF/*.NZIP` remain authoritative for chain and access
operations even when the manifest summarizes them. When the manifest and the
central directory or a sidecar disagree, the central directory and sidecar
win.

### 2.2 Placement (when written)

1. **Path:** `META-INF/manifest.json` (canonical spelling, §1.3).
2. **Position:** a writer that creates the archive with a manifest **SHOULD**
   write it as the first local-file entry and the first central-directory entry
   (APPNOTE §4.1.11 / §4.7.2), so streaming readers see it first (§10). A writer
   that adds or replaces the manifest in an existing archive **SHOULD** move it
   to the first position when it rewrites the archive anyway, and **MAY**
   otherwise append it. Readers **MUST NOT** assume the manifest is the first
   entry; they **MUST** locate it through the central directory (§1.3).
3. **Encoding:** UTF-8 JSON per §4.1 (no byte-order mark).
4. **Compression:** writers are **encouraged** to use Store (0), so a tool
   without a decompressor can still read the control file. Deflate (8) and Zstd
   (93) are allowed; readers **MUST** accept methods 0, 8, and 93 (§9.1.1).
5. **Encryption:** the manifest **MUST NOT** be encrypted (§1.1).
6. **Discovery:** if `META-INF/manifest.json` has `"format": "neozip"`, treat
   the archive as NeoZip-profiled with an advanced features manifest.
7. **Uniqueness:** at most one entry may match `META-INF/manifest.json` under
   §1.3; otherwise the archive is malformed.

### 2.3 Naming: `.nzip` and `.zipwiki`

General NeoZip archives **SHOULD** use the `*.nzip` filename extension. Packages
that declare the `"zipwiki"` profile in `META-INF/manifest.json` (§4.2)
**SHOULD** use the `*.zipwiki` filename extension (conventional default package
name: `wiki.zipwiki`).

Filename extensions are a discovery hint, not part of the cryptographic or ZIP
wire format: a `.zipwiki`, `.nzip`, or `.zip` file carrying NeoZip Extra Fields,
`META-INF/*.NZIP` sidecars, and/or a valid `META-INF/manifest.json`
(`"format": "neozip"`) is profile-conformant. ZipWiki readers **MUST** accept
`.zipwiki`, legacy `.nzip`, and `.zip` filenames whenever the manifest declares
`"format": "neozip"` and `"zipwiki"` in `profiles`.

---

## 3. Entry classes and package shapes

### 3.1 Classification

Without an AI root, every entry outside `META-INF/` is primary content.

When package AI materials or AI profile claims are present,
`META-INF/manifest.json` **MUST** be present. Let `R` be the AI root declared in
`ai.root` (`"wiki"`, `"ai"`, or `"context"`) and `D` be `ai.parsedDir` when
present, otherwise `"parsed"`:

```text
if path starts with META-INF/ (ASCII case-insensitive) → meta (manifest / blockchain / access / prune)
else if path starts with R + "/"                       → ai-namespace (parsed / okf / …)
else                                                   → primary content
```

Within the AI namespace:

```text
R/okf/index.md            → OKF bundle index (optional)
R/okf/<stem>.md           → OKF concept card (optional)
R/okf/topics/<tag>.md     → OKF shared-tag topic card (optional)
R/D/<P>.md                → parsed markdown for non-text primary <P> (optional per primary)
R/D/<P>.assets/**         → extracted figure binaries for primary <P>
```

**Prohibited AI-namespace paths:** Writers **MUST NOT** emit `R/search.json`,
`R/okf/log.md`, or `R/okf/topics/pdf.md`, and package updaters **SHOULD** strip
them if encountered. Verifiers **SHOULD** report these paths as warnings when
present (byte-level integrity still passes if hashes match). Readers **MAY**
consult a legacy `wiki/search.json` (`version: 1`) as a read-only search
fallback when reading pre-0.3 archives.

### 3.2 Pairing

Applies when an AI root is declared in `META-INF/manifest.json` (let `R` be
`ai.root` and `D` be `ai.parsedDir` or `"parsed"`):

- Parsed entry `R/D/P.md` **MUST** correspond either to a central-directory
  primary entry `P` **or** to an omitted primary declared in `ai.primaries[]`
  with `path === P` and `sourceIncluded: false` (§3.2.1). Orphan parse entries
  are invalid.
- Asset entries under `R/D/P.assets/` **MUST** likewise correspond to a stored
  or intentionally omitted (`sourceIncluded: false`) primary `P`, and **SHOULD**
  have a matching `R/D/P.md`.
- Writers **MUST** reject orphan `R/D/P.md` and `R/D/P.assets/**` entries before
  emitting an archive. Verifiers **SHOULD** check pairing alongside byte-level
  integrity.
- Absence of a parse or OKF card for a stored primary is **normal**.
- **Omit-original (extract-only) packages:** See §3.2.1.
- **Text primaries and unindexed primaries:** See §3.2.2. Text primaries have no
  parse entry by design; unindexed primaries have `hasParsed: false` and
  commonly have no OKF concept card.

**Tables** live **inside** `R/D/P.md` as markdown.

**Merkle construction** (§7) hashes every non-`META-INF/` central-directory file
entry (`P`, `R/okf/**`, `R/D/**`) without requiring or consulting
`META-INF/manifest.json`. Entry classification above is for discovery and
routing only.

### 3.2.1 Omit-original wire semantics

A writer **MAY** store only the parse for a non-text primary `P` when a
non-empty parse exists and `P` belongs to an **omittable document family**.
When it does:

1. There is **no** central-directory or local file header entry for `P`.
2. `ai.primaries[]` for `P` **MUST** set `sourceIncluded` to `false` (§4.3.1).
3. The parse path remains `{R}/{parsedDir}/{P}.md` (and optional
   `{R}/{parsedDir}/{P}.assets/**`) as if `P` were stored.
4. Readers **MUST** treat central-directory absence of `P` as intentional when
   `sourceIncluded` is `false` — not as an orphan-parse or orphan-asset failure.
   Orphan checks still apply when `sourceIncluded` is absent or `true`.
5. The parse member **SHOULD** carry Extra Field `0x014F` (§7.1.1) and/or
   `ai.primaries[].origin` (§7.1.1.2) recording every original attribute the
   writer actually observed (URI when resolved, CRC-32 or SHA-256, uncompressed
   size, Unix mtime). Unobserved attributes **MUST** be omitted; omit `0x014F`
   entirely when no attribute is carried on the extra field.
6. OKF `sources` for `P` **MUST** cite the in-package parse path relative to
   `{R}/okf/` and **MAY** also cite the logical relative primary path or a
   resolved `origin.uri` (§6.3). `0x014F` and `ai.primaries[].origin` answer
   “where are the original bytes and how are they verified?”; OKF remains
   provenance metadata.

**Omittable document families** (originals MAY be dropped when a parse exists):

| Family | Extensions |
| :---- | :---- |
| PDF | `.pdf` |
| E-books | `.epub` |
| Word-like | `.doc`, `.docx`, `.docm`, `.dot`, `.dotm`, `.dotx`, `.odt`, `.ott`, `.rtf`, `.pages` |
| Presentations | `.ppt`, `.pptx`, `.pptm`, `.pot`, `.potm`, `.potx`, `.odp`, `.otp`, `.key` |
| Spreadsheets | `.xls`, `.xlsx`, `.xlsm`, `.xlsb`, `.ods`, `.ots`, `.numbers` |
| Raster images | `.jpg`, `.jpeg`, `.png`, `.gif`, `.bmp`, `.tiff`, `.tif`, `.webp` |

**Never omit** (always store primary bytes): text primaries (§3.2.2), unknown
extensions, and any file without a non-empty parse. Whether a writer omits
originals in these families by default is product policy (the reference
`neozip-wiki` writer omits them by default unless configured to keep originals);
the table above bounds what is conformant to omit.

### 3.2.2 Text primaries and unindexed primaries

Every primary input to a ZipWiki writer falls into one of three categories:

1. **Text primary** — an input whose filename matches a recognized text
   extension or extensionless basename (never an omittable family in §3.2.1)
   **and** whose bytes are either empty (`0` bytes) or pass a UTF-8 check on the
   first 64 KiB (`65,536` bytes: no `0x00` NUL byte and valid UTF-8 code
   sequences).
   - **Recognized extensions** (ASCII lowercase, requiring at least one character
     before the final `.`):
     - *Prose & markup:* `.txt`, `.text`, `.md`, `.markdown`, `.mdx`, `.rst`,
       `.adoc`, `.asciidoc`, `.org`, `.tex`
     - *Tabular, data, web & config:* `.csv`, `.tsv`, `.json`, `.jsonl`,
       `.ndjson`, `.geojson`, `.yaml`, `.yml`, `.toml`, `.ini`, `.cfg`, `.conf`,
       `.properties`, `.xml`, `.html`, `.htm`, `.xhtml`, `.svg`, `.log`, `.srt`,
       `.vtt`, `.ics`, `.vcf`, `.eml`
     - *Code, query, build & patch:* `.sql`, `.graphql`, `.gql`, `.css`,
       `.scss`, `.sass`, `.less`, `.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.mts`,
       `.cts`, `.tsx`, `.vue`, `.svelte`, `.py`, `.rb`, `.go`, `.rs`, `.java`,
       `.kt`, `.kts`, `.scala`, `.groovy`, `.gradle`, `.c`, `.h`, `.cc`, `.cpp`,
       `.cxx`, `.hpp`, `.hh`, `.cs`, `.fs`, `.swift`, `.m`, `.mm`, `.php`,
       `.pl`, `.pm`, `.lua`, `.r`, `.jl`, `.dart`, `.ex`, `.exs`, `.erl`, `.hs`,
       `.clj`, `.sh`, `.bash`, `.zsh`, `.fish`, `.ps1`, `.bat`, `.cmd`, `.mk`,
       `.cmake`, `.dockerfile`, `.tf`, `.proto`, `.diff`, `.patch`
   - **Recognized extensionless basenames** (ASCII case-insensitive): `readme`,
     `license`, `licence`, `copying`, `notice`, `authors`, `changelog`,
     `contributing`, `makefile`, `dockerfile`, `gemfile`, `rakefile`,
     `procfile`, `vagrantfile`.
   - **Wire rules for text primaries:**
     1. Stored at `{P}` (compressed per §9.1) and **MUST NOT** be omitted
        (`sourceIncluded: false` is invalid).
     2. Writers **MUST NOT** invoke a document parser or write
        `{R}/{parsedDir}/{P}.md` (duplicating `{P}` under `parsed/` wastes space
        and double-counts search).
     3. `ai.primaries[]` **MUST** set `hasParsed: false` and a textual
        `mimeType` (`text/*`, `image/svg+xml`, or a structured-text
        `application/*` type such as `application/json`, `application/ld+json`,
        `application/x-ndjson`, `application/xml`, `application/xhtml+xml`,
        `application/yaml`, `application/x-yaml`, `application/toml`,
        `application/javascript`, `application/typescript`, `application/sql`,
        or `application/x-sh`; defaulting to `"text/plain"`).
     4. When OKF is enabled (and `{stem}` has not collided with an earlier
        primary), writers **SHOULD** emit `{R}/okf/{stem}.md` built directly
        from `{P}`’s UTF-8 text, citing `../../{P}` only (§6.3).
     5. When Extra Field `0x014F` is written for `{P}`, it **MUST** be placed on
        primary entry `{P}` itself (§7.1.1.2).
     6. Readers (`search`, `query`, `read`) **SHOULD** read text primaries
        directly as UTF-8 (honoring a non-textual `ai.primaries[].mimeType` when
        present to avoid decoding binary collisions) and **MAY** skip full-text
        search scans on text primaries whose uncompressed size exceeds 16 MiB
        (`16,777,216` bytes).

2. **Parsed primary** — a non-text file (such as PDF, EPUB, Office, or image)
   for which a parser produced non-empty markdown at `{R}/{parsedDir}/{P}.md`
   (and optional `.assets/`). `ai.primaries[]` sets `hasParsed: true`; `{P}`
   **MAY** be omitted when in an omittable family (§3.2.1); OKF is built from
   the markdown extract.

3. **Unindexed (“plain”) primary** — any input that is neither a text primary
   nor a parsed primary: files with unrecognized extensions or basenames
   (writers **MUST NOT** sniff unrecognized filenames to guess whether their
   bytes are text), binary files whose extension collides with a text extension
   (for example an MPEG transport stream named `clip.ts` that fails the 64 KiB
   UTF-8 check), or binary/document files for which no parser ran or parsing
   returned no text.
   - Stored at `{P}` (never omitted), with `hasParsed: false` and a non-textual
     `mimeType` (defaulting to `"application/octet-stream"` when unknown or when
     a text-extension file failed the UTF-8 check).
   - Writers **SHOULD** omit `{R}/okf/{stem}.md` for unindexed primaries, though
     readers **MUST** accept a filename/type stub concept if present.
   - Readers **MUST NOT** decode unindexed primaries as UTF-8 during text
     search.
   - When Extra Field `0x014F` is written for `{P}`, it **MUST** be placed on
     primary entry `{P}` itself (§7.1.1.2).

**Legacy text-parse compatibility:** Archives written prior to 0.3.2 may contain
both `{P}` and `{R}/{parsedDir}/{P}.md` for a text file. Readers **MUST** accept
this layout; search and query tools **SHOULD** read `{R}/{parsedDir}/{P}.md` and
skip indexing `{P}` a second time.

### 3.3 Minimal integrity-only archive

Manifest optional; blockchain optional:

```text
hello.txt.nzip
  hello.txt                       # Extra Field 0x014E recommended
```

With token binding only:

```text
hello.txt.nzip
  META-INF/TOKEN.NZIP
  hello.txt
```

### 3.4 ZipWiki archive (standard `wiki/` root)

**Full layout** (parsed documents + text primaries + unindexed primaries + OKF;
ZipWiki default omits parsed omittable originals):

```text
wiki.zipwiki
├── META-INF/
│   └── manifest.json              # format: "neozip", profiles: ["zipwiki"]
├── notes.txt                      # Text primary (never parsed; searched directly)
├── legacy.docx                    # Unindexed primary (kept when parse failed / skipped)
└── wiki/
    ├── okf/
    │   ├── index.md               # okf_version + optional notice + Files (+ Topics)
    │   ├── report.md              # Concept for omitted report.pdf
    │   ├── notes.md               # Concept for notes.txt (cites ../../notes.txt)
    │   └── topics/
    │       └── document.md        # Shared-tag topic card when >= 2 concepts share a tag
    └── parsed/
        └── report.pdf.md          # Carries Extra Field 0x014F (CRC-32 / SHA-256 of report.pdf)
```

**Parse-only layout** (no OKF tree — valid ZipWiki / L4 when `ai` declares
`parsed/` and omits `ai.okf` or sets `present: false`):

```text
wiki.zipwiki
├── META-INF/
│   └── manifest.json              # ai.okf omitted or present: false
├── report.pdf                     # Stored when keep-originals is requested, else omitted
└── wiki/
    └── parsed/
        └── report.pdf.md
```

**Multi-document packet with retained originals, extracted figures, and token
sidecar:**

```text
packet.zipwiki
  META-INF/manifest.json           # Advanced features control (§2, §4)
  META-INF/TOKEN.NZIP              # Optional blockchain proof (§8)
  report.pdf
  budget.xlsx
  notes.md
  cover.png                        # Unindexed image when no OCR parser ran
  wiki/
    okf/
      index.md
      report.md
      budget.md
      notes.md
      topics/
        finance.md
    parsed/
      report.pdf.md
      report.pdf.assets/
        image_1.png
      budget.xlsx.md
```

Single- and multi-primary packages use the same layout. ZipWiki writers
**SHOULD** order entries as `META-INF/manifest.json` → `{R}/okf/index.md` →
other `{R}/okf/**` → `{R}/{parsedDir}/**` → primary entries; except for placing
`META-INF/manifest.json` first (§2.2, §10), entry ordering is a producer
preference and readers **MUST** accept any central-directory order.

### 3.5 Path collisions (writer rewrite)

When two inputs would resolve to the same archive primary path `P` (either exact
relative path collision or basename collision when paths are flattened), a
writer **MAY** rewrite subsequent colliding primary paths as `content/2/{P}`,
`content/3/{P}`, … so every primary path is unique. Parse and asset paths
**MUST** follow the rewritten `P` (`{R}/{parsedDir}/content/2/{P}.md` and
`{R}/{parsedDir}/content/2/{P}.assets/**`).

OKF concept cards live in a flat namespace `{R}/okf/{stem}.md` keyed by basename
stem without extension. When multiple indexed primaries share the same `{stem}`
(for example `report.pdf` and `content/2/report.pdf`, or `report.pdf` and
`report.md`), a writer **MAY** emit `{R}/okf/{stem}.md` for the first indexed
primary and omit OKF concept cards for later stem-colliding primaries.

Collision rewrite is a producer convention. **Readers MUST treat
central-directory names and `ai.primaries[].path` as authoritative**, **MUST
NOT** assume a 1:1 mapping from OKF stems to primaries, and **SHOULD** resolve
concept-to-document links via `sources[].resource` (§6.3).

---

## 4. `META-INF/manifest.json` schema

Applies **when the advanced features manifest is present**. Body is a UTF-8 JSON
object. Unknown keys **MUST NOT** cause rejection. Writers **SHOULD** preserve
unknown keys on round-trip when practical.

Core crypto tools **MUST NOT** require this file for mint, stamp, recipient
decrypt, or Merkle verify.

The `ai` object (§4.3) is **AI-only**. Other top-level fields (`format`,
`specVersion`, `createdAt`, `profiles`, and future non-AI registries) apply to
advanced packages generally.

### 4.1 Required fields (when the file is present)

The body **MUST** be a single JSON object (RFC 8259) encoded as UTF-8 **without**
a byte-order mark. Readers **SHOULD** strip a leading U+FEFF before parsing so
manifests from other tools still load.

| Field | Type | Description |
| :---- | :---- | :---- |
| `format` | string | **MUST** be exactly `"neozip"` |
| `specVersion` | string | Non-empty string naming the **minimum** revision of this Application Note needed to interpret the manifest, in `MAJOR.MINOR.PATCH` form. ZipWiki AI-root packages **MUST** use at least `"0.2.0"`. Writers targeting this revision **MAY** emit `"1.0.0"` |
| `createdAt` | string | Creation time as an RFC 3339 `date-time` in UTC (`Z` suffix), e.g. `"2026-12-21T19:55:00.000Z"` |

Rules:

1. Writers **MUST** emit all three fields. Readers **MUST** treat a manifest
   missing any of them, or with `format` other than `"neozip"`, as invalid for
   NeoZip discovery (the archive itself remains a valid ZIP).
2. `specVersion` is **not** a compatibility gate for core operations: readers
   **SHOULD** make a best effort with any value, including revisions newer than
   they implement (§13). Readers **MUST NOT** use `specVersion` to choose the
   Merkle algorithm (§7.5).
3. Readers **MAY** accept any `createdAt` value that parses as an instant, but
   writers **MUST** emit RFC 3339 UTC.
4. Unknown top-level keys **MUST NOT** cause rejection and **SHOULD** be
   preserved when a writer updates an existing manifest.

*Informative — values written today:* `neozip-wiki` writes `"0.2.0"`; the
`neozipkit` manifest updater writes `"0.3.0"` when it creates a new manifest;
`neozip-cli` archive creation does not write a manifest. A JSON Schema for the
envelope (`format`, `specVersion`, `createdAt`, `profiles`) ships with the
reference kit.

**Recommended serialization.** For stable diffs and reproducible archives,
writers **SHOULD** emit the top-level keys in the order `format`, `specVersion`,
`createdAt`, `profiles`, followed by the remaining keys in ascending code-unit
order, pretty-printed with two-space indentation and a single trailing LF.
Readers **MUST NOT** depend on key order or whitespace.

### 4.2 Recommended fields

| Field | Type | Description |
| :---- | :---- | :---- |
| `profiles` | string[] | Feature claims, each a non-empty string; duplicates **SHOULD NOT** appear. Values registered by this note are listed below |
| `ai` | object | AI element registry (§4.3). **REQUIRED** when `profiles` contains `"zipwiki"` or `"ai-aware"`, or any entry exists under an AI root; **MUST** be omitted otherwise (§2.1) |
| `generator` | string or object | Optional, informative: the writing tool and version. Readers **MUST NOT** change behaviour based on it |
| `features` | object | Optional, informative summary of features used (e.g. compression, encryption form). The central directory, Extra Fields, and sidecars remain authoritative |
| `archive` | object | Optional, informative archive-level summary. Same authority rule as `features` |

**Registered `profiles` values:**

| Value | Meaning | Rule |
| :---- | :---- | :---- |
| `"integrity"` | Content entries carry `0x014E` | Writers claiming it **SHOULD** emit `0x014E` on every content entry (§7.6) |
| `"timestamped"` | A confirmed `META-INF/TIMESTAMP.NZIP` is present | **MUST NOT** be claimed for a pending `TS-SUBMIT.NZIP` alone |
| `"tokenized"` | `META-INF/TOKEN.NZIP` (or legacy `NZIP.TOKEN`) is present | — |
| `"zipwiki"` | ZipWiki package | Requires `ai` (§4.3) |
| `"ai-aware"` | Reserved for AI-root packages that are not ZipWiki | Requires `ai` (§4.3) |
| `"encrypted"`, `"pruned"`, `"access-controlled"` | Advisory only | Not written automatically by reference tools; readers **MUST** detect these features from the wire (§9) |

Writers that add or remove `TIMESTAMP.NZIP` or `TOKEN.NZIP` in an archive that
already has a manifest **SHOULD** update `"timestamped"` / `"tokenized"` to
match the sidecars actually present. They **SHOULD NOT** create a manifest only
for that purpose. Readers **MUST** treat `profiles` as a hint: a claim with no
matching sidecar or Extra Field is ignored, and a feature present on the wire is
honoured whether or not it is claimed.

### 4.3 The `ai` object (element registry)

`ai` declares where package AI materials live and summarizes the registered
primaries. It **MUST** be present whenever any entry exists under an AI root or
`"zipwiki"` / `"ai-aware"` appears in `profiles` (even when `parsedCount` is `0`
and OKF is absent), and **MUST** be omitted for non-AI archives.

| Field | Type | Required | Description |
| :---- | :---- | :---- | :---- |
| `root` | string | **REQUIRED** | AI root directory name: `"wiki"` (**REQUIRED** for `"zipwiki"` profile), `"ai"`, or `"context"` (no trailing slash) |
| `parsedDir` | string | RECOMMENDED | Relative parse directory under `root`; default `"parsed"` |
| `primaryCount` | number | RECOMMENDED | Count of logical primary documents registered in the package (both stored primaries and primaries omitted with `sourceIncluded: false`) |
| `parsedCount` | number | RECOMMENDED | Count of parse markdown files `{root}/{parsedDir}/{P}.md` (excludes `.assets/**`) |
| `originalBytes` | number | OPTIONAL | Sum of uncompressed byte lengths of all logical primary inputs at pack/update time, including primaries omitted via `sourceIncluded: false` |
| `assetEntryCount` | number | OPTIONAL | Count of ZIP entries under `{root}/{parsedDir}/**.assets/**` (writers **MAY** omit when `0` or write `0`) |
| `digest` | string | OPTIONAL | Package summary, at most `1000` characters, starting with `"<N> document: "` or `"<N> documents: "` where `<N>` is the number of OKF-indexed documents *(informative: writers may synthesize this deterministically from OKF descriptions or via an optional model summarization pass over `{root}/okf/index.md`)* |
| `notice` | string | OPTIONAL | Plain statement copied from `.zipwiki-notice.md` at pack time (whitespace-normalized, at most `500` characters; `.zipwiki-notice.md` itself is excluded from primaries). Not a document summary |
| `okf` | object | OPTIONAL | OKF bundle metadata (§4.4) |
| `parser` | object | OPTIONAL | Package-level or default parser metadata (§4.5) |
| `primaries` | array | OPTIONAL | Per-primary metadata (§4.3.1). **Not** a cryptographic inventory — the ZIP central directory and Extra Field `0x014E` remain authoritative for archive contents |

#### 4.3.1 `ai.primaries[]` (advisory)

Compact per-document metadata for agents and ZipWiki tools. Writers **SHOULD**
list every logical primary (stored or omitted) using its final archive path
after any collision rewrite (§3.5). Cryptographic verifiers and Merkle
construction **MUST NOT** require this array, though pairing checks (§3.2) read
`sourceIncluded` to distinguish intentional omit-original entries from orphans.

Do **not** duplicate data already authoritative elsewhere:

- Stored entry sizes, compression, and offsets → ZIP central directory
- Content SHA-256 of stored members → Extra Field `0x014E` on the member
- Original byte CRC-32 / SHA-256 → Extra Field `0x014F` (§7.1.1)
- Per-file prose summary → OKF concept `description` under `{ai.root}/okf/`

| Field | Type | Description |
| :---- | :---- | :---- |
| `path` | string | Logical primary entry path (e.g. `report.pdf` or `content/2/report.pdf`) |
| `mimeType` | string | OPTIONAL media type. Textual (`text/*`, `image/svg+xml`, or structured-text `application/*`) for text primaries (§3.2.2); binary or `"application/octet-stream"` for parsed and unindexed primaries |
| `documentType` | string | OPTIONAL document classifier label. Standard ZipWiki values: `"Financial_Report"`, `"Legal_Contract"`, `"Receipt_Scan"`, `"Technical_Doc"`, `"Generic"` |
| `okfProfile` | string | OPTIONAL OKF enrichment profile identifier used for this primary (e.g. `"book"`, `"earnings"`, `"invoice"`, `"legislation"`). Omitted when `"generic"` |
| `parser` | object | OPTIONAL per-primary parser descriptor `{ engine?: string, tier?: string, credential?: "zipwiki" \| "user" }`. Used when parser configurations differ across primaries (see §4.5) |
| `hasParsed` | boolean | `true` iff `{ai.root}/{parsedDir}/{path}.md` is present; always `false` for text primaries and unindexed primaries (§3.2.2) |
| `origin` | object | OPTIONAL original locator metadata `{ uri?: string, size?: number, mtime?: number }` (`uri`: RFC 3986 absolute URI; `size`: uint64 byte length; `mtime`: Unix seconds UTC). At least one subfield **MUST** be present when `origin` is written. Same semantics as `0x014F` tags `0x01` / `0x03` / `0x04` (§7.1.1.2); CRC-32 and SHA-256 are **never** stored here |
| `sourceIncluded` | boolean | OPTIONAL. `false` when primary bytes were intentionally omitted from the ZIP (§3.2.1). Omit the field or set `true` when `path` is stored in the central directory |

**Path construction:**

| Artifact | Path |
| :---- | :---- |
| OKF root | `{root}/okf/` (or `ai.okf.root` when set) |
| OKF concept for primary `P` | `{root}/okf/{stem}.md` where `stem` is the basename of `P` without its final extension (e.g. `report.pdf` → `report.md`) |
| OKF topic card | `{root}/okf/topics/{tag}.md` |
| OKF index | `{root}/okf/index.md` (or `ai.okf.index` when set) |
| Parsed text for primary `P` | `{root}/{parsedDir}/{P}.md` |
| Assets for primary `P` | `{root}/{parsedDir}/{P}.assets/{filename}` |

With defaults `root = "wiki"` and `parsedDir = "parsed"`:

| Primary `P` | Parsed text | OKF concept | Assets dir |
| :---- | :---- | :---- | :---- |
| `filing-10-k.pdf` | `wiki/parsed/filing-10-k.pdf.md` | `wiki/okf/filing-10-k.md` | `wiki/parsed/filing-10-k.pdf.assets/` |
| `docs/a/notes.md` | *(none — text primary)* | `wiki/okf/notes.md` | *(none)* |

**Example:**

```json
{
  "format": "neozip",
  "specVersion": "0.2.0",
  "createdAt": "2026-12-21T16:40:00.000Z",
  "profiles": ["integrity", "zipwiki"],
  "ai": {
    "root": "wiki",
    "parsedDir": "parsed",
    "primaryCount": 3,
    "parsedCount": 1,
    "originalBytes": 492180,
    "assetEntryCount": 1,
    "digest": "2 documents: Annual filing with audited statements; Field inspection notes.",
    "notice": "Evaluation packet — internal review only.",
    "okf": {
      "present": true,
      "root": "wiki/okf/",
      "index": "wiki/okf/index.md",
      "version": "0.2",
      "profiles": ["earnings"]
    },
    "parser": {
      "engine": "liteparse"
    },
    "primaries": [
      {
        "path": "filing-10-k.pdf",
        "mimeType": "application/pdf",
        "documentType": "Financial_Report",
        "okfProfile": "earnings",
        "hasParsed": true,
        "origin": {
          "uri": "https://example.org/filings/filing-10-k.pdf",
          "size": 490321,
          "mtime": 1730000000
        },
        "sourceIncluded": false
      },
      {
        "path": "notes.md",
        "mimeType": "text/markdown",
        "documentType": "Technical_Doc",
        "hasParsed": false
      },
      {
        "path": "cover.png",
        "mimeType": "image/png",
        "documentType": "Generic",
        "hasParsed": false
      }
    ]
  }
}
```

Tokenized or timestamped packages add `"tokenized"` and/or `"timestamped"` to
`profiles` and place proof sidecars under `META-INF/` (§8).

**AI read algorithm (when AI support is present):**

1. Open ZIP; parse `META-INF/manifest.json` (ASCII case-insensitively per §1.3).
2. Verify `format === "neozip"` (strict ZipWiki tool surfaces **MUST** also
   verify `"zipwiki"` is in `profiles`).
3. Inspect `ai.notice`, `ai.digest`, and `profiles` for context and trust claims.
4. Let `R = ai.root` and `D = ai.parsedDir ?? "parsed"`.
5. If `ai.okf?.present`, open `ai.okf.index` (when set) or concepts under
   `ai.okf.root` (§6).
6. For primary `P`: if `{R}/{D}/{P}.md` exists, read it (and resolve relative
   figure links under `{R}/{D}/{P}.assets/`); otherwise, if `P` is a text
   primary (§3.2.2), read `P` directly as UTF-8.
7. When original binary bytes are needed, read `P` from the central directory if
   stored (`sourceIncluded !== false`), or resolve `origin` (`ai.primaries[].origin`
   + Extra Field `0x014F`, §7.1.1.2).
8. Verify each entry read (Extra Field `0x014E` when present, otherwise CRC-32)
   and any blockchain sidecars per §7–§8.

### 4.4 `ai.okf` object

| Field | Type | Required | Description |
| :---- | :---- | :---- | :---- |
| `present` | boolean | **REQUIRED** | `true` when OKF markdown files are stored in the package |
| `root` | string | **REQUIRED** when `present` is `true` | ZIP prefix ending with `/`, normally `"{ai.root}/okf/"` (e.g. `"wiki/okf/"`) |
| `index` | string | OPTIONAL | Entry path to the bundle index when written, normally `"{ai.root}/okf/index.md"` |
| `version` | string | **REQUIRED** when `present` is `true` | OKF specification version (e.g. `"0.2"`) |
| `profiles` | string[] | OPTIONAL | Distinct non-generic OKF enrichment profile IDs used across `ai.primaries[]` (e.g. `["book", "earnings", "invoice", "legislation"]`). Omitted when every concept used `"generic"` |

If `ai.okf` is omitted or `present` is `false`, readers **MUST NOT** expect OKF
entries under `{ai.root}/okf/`.

### 4.5 `ai.parser` object (optional)

Describes the parser configuration used to produce `{R}/{parsedDir}/{P}.md`
entries. Writers **MAY** omit `ai.parser` when `parsedCount` is `0`, or **MAY**
record the configured default engine (for example `{ "engine": "liteparse" }`).

When every **parsed** primary in a package used the same `engine`, `tier`, and
`credential`, writers **SHOULD** lift those fields onto `ai.parser` and omit
`ai.primaries[].parser`. When parsed primaries used different parser settings,
writers **SHOULD** record `{ engine, tier?, credential? }` on each parsed
primary in `ai.primaries[].parser`, set `ai.parser.engine` to `"mixed"` when
multiple distinct engines were used, and omit `tier` / `credential` from
`ai.parser`. *(Compatibility note: `neozip-wiki` 0.1.0 left `parser` on parsed
entries in `ai.primaries[]` whenever unparsed or text primaries were present in
the same package; readers **MUST** accept both lifted and per-primary forms.)*

| Field | Type | Description |
| :---- | :---- | :---- |
| `engine` | string | Parser identifier, e.g. `"liteparse"`, `"llamaparse"`, `"supplied"` (caller-provided markdown), or `"mixed"` |
| `engineVersion` | string | OPTIONAL parser release version |
| `tier` | string | OPTIONAL engine tier name (for tiered cloud parsers; omitted when `engine` is `"mixed"`) |
| `credential` | string | OPTIONAL credential source: `"zipwiki"` or `"user"` (omitted when `engine` is `"mixed"`) |
| `notes` | string | OPTIONAL free-text parser note |
| `includeComplexity` | boolean | OPTIONAL — `true` when a parser plug-in collected per-page complexity telemetry (§4.5.1) |
| `complexity` | object | OPTIONAL — parser-plug-in rollup of page complexity / layout risk (§4.5.1) |
| `ocrConfidence` | object | OPTIONAL — parser-plug-in aggregate of per-item OCR confidence (§4.5.2) |
| `route` | object | OPTIONAL — parser-plug-in routing / escalation record (§4.5.3) |

*Informative:* `includeComplexity`, `complexity`, `ocrConfidence`, and `route`
(§4.5.1–§4.5.3) are optional **parser-plug-in telemetry** fields. The built-in
open-source LiteParse adapter extracts PDF text layers only and does not
populate these fields; hosted or custom parser plug-ins **MAY** populate them as
routing and inspection hints (they are not a document-level parse-accuracy
score).

#### 4.5.1 `ai.parser.complexity` (optional parser-plug-in telemetry)

| Field | Type | Description |
| :---- | :---- | :---- |
| `pageCount` | number | Pages inspected for complexity |
| `needsOcrCount` / `needsOcrRatio` | number | Count and fraction of pages flagged `needsOcr` |
| `layoutComplexCount` / `layoutComplexRatio` | number | Count and fraction of pages with layout complexity |
| `reasonCounts` | object | `Record<string, number>` histogram of OCR-need reasons (`"scanned"`, `"garbled"`, …) |
| `layoutReasonCounts` | object | `Record<string, number>` histogram of layout reasons (`"multi-column"`, …) |
| `maxColumnCount` | number | Maximum detected column count across pages |
| `pages` | array | Per-page objects: required `page` (`number`), `needsOcr` (`boolean`), `reasons` (`string[]`); optional `textCoverage` (`number`), `isGarbled` (`boolean`), `layoutComplex` (`boolean`), `layoutReasons` (`string[]`), `columnCount` (`number`), `ruledTableCount` (`number`), `textTableRunCount` (`number`), `figureCount` (`number`) |

#### 4.5.2 `ai.parser.ocrConfidence` (optional parser-plug-in telemetry)

| Field | Type | Description |
| :---- | :---- | :---- |
| `totalItemCount` | number | Text items inspected |
| `scoredItemCount` | number | Items carrying a numeric OCR confidence score (native PDF text typically has `0`) |
| `mean` / `min` / `max` | number | OPTIONAL aggregate confidence values; present only when `scoredItemCount > 0` |

#### 4.5.3 `ai.parser.route` (optional parser-plug-in telemetry)

Present when a multi-engine parser plug-in recorded automatic routing or
escalation decisions *(routing heuristics themselves are product-specific; see
ZIPWIKI_APPNOTE.md)*:

| Field | Type | Description |
| :---- | :---- | :---- |
| `mode` | string | `"fixed"` or `"auto"` |
| `escalatedFrom` | string | OPTIONAL initial engine identifier (e.g. `"liteparse"`) when escalation occurred |
| `reason` | string | OPTIONAL threshold or skip explanation |

**Example `ai.parser` with plug-in telemetry:**

```json
{
  "engine": "liteparse",
  "engineVersion": "2.9.0",
  "includeComplexity": true,
  "complexity": {
    "pageCount": 2,
    "needsOcrCount": 1,
    "needsOcrRatio": 0.5,
    "layoutComplexCount": 1,
    "layoutComplexRatio": 0.5,
    "reasonCounts": { "scanned": 1 },
    "layoutReasonCounts": { "multi-column": 1 },
    "maxColumnCount": 2,
    "pages": [
      {
        "page": 1,
        "needsOcr": false,
        "reasons": [],
        "layoutComplex": true,
        "layoutReasons": ["multi-column"],
        "columnCount": 2
      },
      {
        "page": 2,
        "needsOcr": true,
        "reasons": ["scanned"],
        "layoutComplex": false,
        "layoutReasons": [],
        "columnCount": 1
      }
    ]
  },
  "ocrConfidence": {
    "totalItemCount": 120,
    "scoredItemCount": 0
  }
}
```

---

## 5. Parsed artifacts

Parsed AI-readable output for a non-text primary `P` is stored as ZIP members
under `{ai.root}/{ai.parsedDir or "parsed"}/`.

### 5.1 Structured text — `{R}/{parsedDir}/{P}.md`

| Rule | Requirement |
| :---- | :---- |
| Presence | Optional per non-text primary; **MUST NOT** be written for a text primary (§3.2.2) |
| Path | `{ai.root}/{ai.parsedDir or "parsed"}/{P}.md` |
| Content | UTF-8 whole-document markdown body |
| Tables | Embedded as markdown inside this file |
| Pairing | Requires stored primary `P` in the central directory, **unless** `ai.primaries[]` sets `sourceIncluded: false` for `P` (§3.2, §3.2.1) |

### 5.2 Structured assets — `{R}/{parsedDir}/{P}.assets/`

| Rule | Requirement |
| :---- | :---- |
| Presence | Optional; emitted when a parser extracted figures or media for `P` |
| Path | `{ai.root}/{ai.parsedDir or "parsed"}/{P}.assets/{filename}` |
| Markdown links | Parsed markdown **SHOULD** reference sibling assets via relative paths (e.g. `{basename(P)}.assets/{filename}`) |
| Pairing | Requires stored primary `P` or `sourceIncluded: false` for `P` (§3.2.1); **SHOULD** have matching `{R}/{parsedDir}/{P}.md` |

### 5.3 Opening parsed content

1. Resolve `R = ai.root` and `D = ai.parsedDir ?? "parsed"` from
   `META-INF/manifest.json` (defaulting to `"wiki"` and `"parsed"` when absent).
2. If `{R}/{D}/{P}.md` is present, read it as UTF-8 and resolve relative asset
   links under `{R}/{D}/{P}.assets/`.
3. Otherwise, if `P` is a text primary (§3.2.2) stored in the central directory,
   `P` itself is the UTF-8 document text — read `P` directly.
4. Open stored `P` (or resolve `origin` per §7.1.1.2 when `sourceIncluded` is
   `false`) when original binary bytes are required.

### 5.4 Parsed entry timestamps

The ZIP DOS date/time on `{R}/{parsedDir}/{P}.md` and `.assets/` members is
**not** the original primary’s modification time:

- **Default:** writers stamp parsed markdown and asset members with **pack
  time**.
- **Optional:** a writer **MAY** stamp `{R}/{parsedDir}/{P}.md` with the source
  file’s modification time as a producer option (there is no wire flag).
- `META-INF/manifest.json` (`createdAt`) and OKF entries use **pack time**.
- Primary entries stored in the archive retain the source file’s modification
  time.
- When an original’s modification time is preserved for provenance (especially
  when `sourceIncluded` is `false`), writers record it in
  `ai.primaries[].origin.mtime` and/or Extra Field `0x014F` tag `0x04`
  (§7.1.1.2), never by relying on the parse member’s DOS timestamp alone.

---

## 6. OKF bundle

### 6.1 Placement

Open Knowledge Format (OKF v0.2) markdown lives under `{ai.root}/okf/` (or
`ai.okf.root` when declared):

```text
{wiki|ai|context}/okf/
```

Layouts follow
[OKF_SPEC.md](https://github.com/NeoWareInc/format-specs/blob/main/OKF_SPEC.md).
When OKF is enabled, ZipWiki writers emit:

| Entry (with `wiki/` root) | Role |
| :---- | :---- |
| `wiki/okf/index.md` | Bundle index with `okf_version: "0.2"`, optional `ai.notice` paragraph ahead of the listing, a `# Files` bullet list, and an optional `# Topics` bullet list |
| `wiki/okf/{stem}.md` | Concept card for an indexed primary (`stem` = primary basename without final extension; first indexed primary wins on stem collision, §3.5) |
| `wiki/okf/topics/{tag}.md` | Optional shared-tag topic card (`type: Topic`, linking `../{stem}.md` under `# Concepts`) emitted when at least `2` concept cards share a non-generic tag (capped at `8` topic pages; `pdf` and single-filename-family tags **MUST** be excluded) |
| `wiki/okf/document.md` | Legacy single-card package concept; readers **MUST** accept it, though new writers **SHOULD** emit per-primary `{stem}.md` cards |
| `wiki/okf/log.md` | **Prohibited** in ZipWiki packages (§3.1); writers **MUST NOT** emit it |

Consumers **MUST NOT** reject an OKF bundle for missing `index.md` or missing
`topics/`.

Concept cards generated without an external language-model enricher **MAY**
consist solely of YAML frontmatter (`type`, `title`, `description`, `tags`,
`sources`, `generated`) with an empty markdown body. When a model enricher writes
a markdown body (typically `# Key facts` and `# Contents`), writers **SHOULD**
record `content_sha256` (hex SHA-256 of the trimmed markdown body) in
frontmatter. Built-in enrichment profiles include `generic`, `book`
(auto-matched for `.epub`), `earnings` (auto-matched for `*-10-k*.pdf` and
`*-10-q*.pdf`), `invoice`, and `legislation`.

The entire `okf/` tree is **optional**: packages **MAY** ship `parsed/` without
OKF (`ai.okf` omitted or `present: false`). Writers **SHOULD** emit concept
cards for parsed primaries and text primaries (§3.2.2) and **SHOULD** omit
concept cards for unindexed primaries, though readers **MUST** accept stub
cards for unindexed primaries when present.

### 6.2 Declaration

Advertised via `META-INF/manifest.json` → `ai.okf` (§4.4). Writers **MUST** keep
`ai.okf` consistent with the central directory: when no OKF markdown entries
exist under `{ai.root}/okf/`, writers **MUST** either omit `ai.okf` or set
`ai.okf.present` to `false`.

### 6.3 Relation to primaries and parses

- **Stored primaries:** When primary `P` is stored in the package, its OKF
  concept card **MUST** cite `P` in `sources[].resource` as a relative path from
  `{R}/okf/` (for example `report.pdf` → `../../report.pdf`; for a topic page
  under `{R}/okf/topics/`, links to concept cards use `../{stem}.md`).
  - For a **text primary** (§3.2.2), `../../{P}` is the sole source entry; there
    is no parse entry to cite.
  - For a **stored parsed primary**, the concept card **MAY** additionally cite
    `../{parsedDir}/{P}.md` (for example `../parsed/report.pdf.md`).
- **Omitted primaries (`sourceIncluded: false`, §3.2.1):** The concept card
  **MUST** cite `../{parsedDir}/{P}.md` in `sources[].resource` and **MAY**
  additionally cite either the logical relative primary path `../../{P}`
  (paired with `sourceIncluded: false` in `ai.primaries[]`) or a resolved
  RFC 3986 `origin.uri` (`https:`, `http:`, or `file:`).
- **No host paths:** Writers **MUST NOT** record raw build-host filesystem paths
  in `sources[].resource`.
  *(Compatibility note: `neozip-wiki` 0.1.0 wrote the build host’s absolute
  filesystem path into `sources[0].resource` when omitting an original; readers
  validating in-package links **MUST** ignore `sources[].resource` values that
  start with `/` or carry a URI scheme rather than rejecting the archive.)*
- Prefer **one concept file per indexed primary** (subject to stem-collision
  deduplication, §3.5); a legacy shared `document.md` remains valid.

### 6.4 Agent open sequence

1. Read `ai` and `ai.okf` from `META-INF/manifest.json`.
2. If `ai.okf` is omitted or `ai.okf.present` is `false`, skip OKF and query
   `{ai.root}/{parsedDir}/` and text primaries directly.
3. When `ai.okf.present` is `true`, search or open concept cards under
   `ai.okf.root` (and `ai.okf.index` when full catalog context is needed;
   `topics/*.md` group related concepts by tag).
4. Follow `sources[].resource` from relevant concept cards to
   `{ai.root}/{parsedDir}/{P}.md` or stored text/binary primaries `P`.
5. Open OKF whenever `ai.okf.present` is `true`, independent of other `profiles`
   claims.

---

## 7. Integrity: Extra Field `0x014E` and merkle root

NeoZip integrity has three layers:

1. **ZIP CRC-32** and sizes on every entry (always present; the default check).
2. Optional per-entry **SHA-256** in Extra Field `0x014E` (§7.1).
3. An optional **archive Merkle root** over content entries (§7.2–§7.5), bound
   only by blockchain / Token Service sidecars (§8).

ZipWiki AI-root members are ordinary content entries for these purposes.
Compression, encryption (including recipient / hybrid access), Token Service,
and verify implementer rules are in §8–§9. §7.1 also registers every Extra
Field ID this profile reads or writes.

### 7.1 Extra Field `0x014E` (SHA-256)

```
Header ID   = 0x014E          (2 bytes, little-endian)  // NeoZip "N" family
Data Size   = 0x0020 (32)     (2 bytes, little-endian)
SHA-256     = <32 bytes>      // raw binary digest of this entry's uncompressed payload
```

Total record length: 36 bytes.

Placement:

- When written, `0x014E` **MUST** appear in the **central-directory** extra
  field of the entry and **SHOULD** also appear in the local-header extra field.
- When it appears in both headers, both copies **MUST** carry the same digest.
  A reader that sees two different digests for one entry **MUST** treat the
  entry as failing integrity.
- An entry **MUST NOT** carry more than one `0x014E` record per header.

Semantics:

- The digest **MUST** be SHA-256 over the entry's **uncompressed, decrypted**
  file data (the bytes a correct extract would write). For method 208 (PRUNE)
  entries this is the **rebuilt** original file, not the stored `NZP1` payload
  (§9.1.2).
- Writers **MAY** omit `0x014E`. ZIP CRC-32 in the local and central headers is
  always present and is the default integrity check. When the `"integrity"`
  profile is claimed, writers **SHOULD** emit `0x014E` on every content entry.
- When `0x014E` is present, readers that decompress the entry **MUST** verify
  it. It is the stronger check over the same uncompressed bytes, so a reader
  that verifies it **MAY** skip the CRC-32 check (§7.5).
- `Data Size` **MUST** be 32 on write. Readers **MUST** ignore a `0x014E` record
  whose `Data Size` is not 32, except that readers **MAY** accept a 64-byte
  payload of lowercase ASCII hex (written by early NeoZip prototypes) and decode
  it as the digest.
- Under Merkle **v1** (§7.4) the bare `0x014E` digest is **not** a leaf hash;
  under **v0** (§7.3) it equals the leaf hash.
- `0x014E` **MAY** appear on `META-INF/**` entries; it has no Merkle role there.

**Extra Field registry.** Every Extra Field ID that NeoZip writers emit or
NeoZip readers interpret:

| ID | Origin | Status in this profile | Placement | Section |
| :---- | :---- | :---- | :---- | :---- |
| `0x0001` | PKWARE | Zip64 extended information | Local and central, when Zip64 is used | §9.4 |
| `0x014E` | NeoZip | Per-entry SHA-256 of uncompressed payload | Central **MUST**, local **SHOULD** | §7.1 |
| `0x014F` | NeoZip | Original locator (`HDR_ID.ORIGIN` in the reference kit) | Local and/or central on parse members | §7.1.1 |
| `0x0150`–`0x0153` | NeoZip | Reserved for future Merkle / profile hints; **MUST NOT** be written | — | — |
| `0x024E` | NeoZip | NeoEncrypt metadata | Local **and** central, on every NeoEncrypt entry | §9.2.1 |
| `0x034E` | NeoZip | Prune real method; required on methods 208 and 209 | Central **MUST**, local **SHOULD** | §7.1.2 |
| `0x5455` | Info-ZIP | Extended timestamp (`UT`) | Local and/or central | §9.7 |
| `0x7075` | Info-ZIP | Unicode Path (`up`) | Local and central | §9.5 |
| `0x7855` | NeoZip use of an Info-ZIP ID | Symbolic-link target (NeoZip layout; **collides** with Info-ZIP `Ux`) | Central | §9.6 |
| `0x7865` | NeoZip | Hard-link reference | Central | §9.6 |
| `0x7875` | Info-ZIP | Unix UID/GID (`ux`) | Local and/or central | §9.6 |
| `0x9901` | WinZip | AES encryption (AE-1 / AE-2) | Local and central, with method 99 | §9.2.2 |

The NeoZip "N" family IDs (`0x014E`, `0x014F`, `0x024E`, `0x034E`) share the low
byte `0x4E` / `0x4F`. Readers **MUST** skip every Extra Field they do not
recognise (APPNOTE §4.5) and **MUST** skip a recognised NeoZip field whose
version byte or length they do not support, unless the section defining it says
otherwise. PKWARE `0x000A` (NTFS) and other registered IDs **MAY** be read by
NeoZip tools but are not written by the reference implementations (§9.7).

### 7.1.1 Extra Field `0x014F` (original locator — `HDR_ID.ORIGIN`)

Carries provenance and verification digests for the **original uncompressed
primary bytes** of primary `P` when `P` was omitted from the archive
(`sourceIncluded: false`, §3.2.1) or when an external origin locator is recorded
for `P`. Stock ZIP tools ignore unknown Extra Fields (APPNOTE §4.5).

- **Header location:** Writers **MUST** emit `0x014F` in the entry’s **central
  directory** Extra Field and **SHOULD** emit an identical block in the entry’s
  local file header (so streaming entry-copy updaters preserve it). Readers
  **MAY** inspect only the central directory Extra Field.
- **Carrier entry:** When `P` has a parse entry `{R}/{parsedDir}/{P}.md`,
  `0x014F` **MUST** be placed on `{R}/{parsedDir}/{P}.md` (never on `P`). When
  `P` has **no** parse entry (a text primary or an unindexed primary, §3.2.2),
  `0x014F` **MUST** be placed on the primary entry `P` itself.

Each TLV attribute is independently optional. Presence is the sole indicator
that a value was observed: `0` is a valid CRC-32 (empty original), a valid byte
size (empty original), and a valid Unix mtime (`1970-01-01T00:00:00Z`). Writers
**MUST NOT** fabricate a URI, CRC-32, size, mtime, or SHA-256, and **MUST** omit
Extra Field `0x014F` entirely when it would carry zero TLV attributes.

#### 7.1.1.1 v1 wire

`0x014F` (`HDR_ID.ORIGIN`) uses payload **version 1** (`0x01`). Unknown payload
versions **MUST** be skipped by readers.

```text
Header ID   = 0x014F          (2 bytes, little-endian)
Data Size   = 1 + Σ(3 + value_len)
Data:
  version   = 0x01            (1 byte)
  records   = one or more TLV:
    tag     = <uint8>         (1 byte)
    len     = <uint16 LE>     (2 bytes)
    value   = <len bytes>
```

Registered tags (writers **SHOULD** emit in ascending tag order; readers
**MUST** accept any order). Duplicate tags within a block: last occurrence wins.
Tag `0x00` **MUST NOT** be written. Unknown tags and known tags with an
unexpected `len` **MUST** be skipped so future tags can be introduced without
changing `version`.

| Tag | Name | `len` | Value |
| :---- | :---- | :---- | :---- |
| `0x01` | `uri` | `1..2048` | UTF-8 RFC 3986 absolute URI (`https:`, `http:`, or RFC 8089 `file:`), no NUL (`0x00`), no UTF-8 BOM. Writers **MUST NOT** emit a `uri` exceeding `2048` bytes and **MUST NOT** write relative paths or bare OS paths; readers **MUST** accept any valid UTF-8 `uri` fitting the Extra Field |
| `0x02` | `crc32` | `4` | Little-endian `uint32` ZIP/IEEE CRC-32 of the **original uncompressed primary bytes** (the CRC-32 `P` would carry in the central directory — **not** the CRC-32 of `{P}.md`). Omit when tag `0x05` is written |
| `0x03` | `size` | `8` | Little-endian `uint64` uncompressed byte length of the original primary. Omit if unknown |
| `0x04` | `mtime` | `8` | Little-endian `int64` modification time of the original primary in UTC Unix seconds since `1970-01-01T00:00:00Z` (negative values represent pre-epoch times; sub-second precision is truncated). Omit if unknown |
| `0x05` | `sha256` | `32` | Raw 32-byte SHA-256 digest of the **original uncompressed primary bytes** (**not** the SHA-256 of `{P}.md`, which lives in `0x014E`). Emitted only when original SHA-256 is requested; when written, writers **MUST** omit tag `0x02` |

When both `0x014E` and `0x014F` appear on the same member, `0x014E` hashes **that
member’s** uncompressed payload (for example the parse markdown), whereas
`0x014F` describes the **original primary `P`**. Writers **SHOULD** place
`0x014F` after `0x014E` when both are present.

Readers **MUST** skip any `0x014F` block whose payload is empty or whose first
byte is not `0x01`.

#### 7.1.1.2 Original-attribute placement profile

This profile applies to AI-root packages (§1.2) and defines how original
attributes split between `META-INF/manifest.json` and Extra Field `0x014F`
(wire layout in §7.1.1.1). Let the **carrier entry** for primary `P` be
`{R}/{parsedDir}/{P}.md` when `P` has a parse, or `P` itself when `P` has no
parse (§3.2.2).

| Attribute | Where it may appear |
| :---- | :---- |
| `uri`, `size`, `mtime` | `ai.primaries[].origin` in `META-INF/manifest.json` (`uri`, `size`, `mtime`), and/or `0x014F` tags `0x01` / `0x03` / `0x04` on the carrier entry |
| `crc32` (tag `0x02`) or `sha256` (tag `0x05`) | `0x014F` on the carrier entry **only**; **MUST NOT** be duplicated into `manifest.json` |

Rules:

1. **Default record mode (`manifest`):** When `P` is omitted (`sourceIncluded:
   false`) or has a resolved `uri`, writers write observed `uri`, `size`, and
   `mtime` to `ai.primaries[].origin` and write the original digest (`crc32` tag
   `0x02`, or `sha256` tag `0x05` when requested) to `0x014F` on the carrier
   entry. Writers **MAY** instead write `uri` / `size` / `mtime` to `0x014F`
   only (`cd` mode) or write both copies (`both` mode). Whenever any attribute
   is assigned to `0x014F`, `0x014F` **MUST** be emitted in the carrier entry’s
   central directory header.
2. **Reader precedence:** Readers **MUST** merge `ai.primaries[].origin` with
   `0x014F` from `{R}/{parsedDir}/{P}.md` (when present) or from `P` (when
   unparsed), taking `uri`, `size`, and `mtime` from `ai.primaries[].origin`
   ahead of `0x014F` when both exist, and taking `crc32` / `sha256` from
   `0x014F`.
3. **Omitted primaries:** Because an omitted primary has no central-directory
   entry, its carrier entry is always `{R}/{parsedDir}/{P}.md`.
4. **Single digest tag:** Writers **MUST** emit at most one original digest tag
   per `0x014F` block — `crc32` (`0x02`) by default, or `sha256` (`0x05`) when
   original SHA-256 was requested — and **MUST NOT** emit both tags together.
5. **Fetch verification:** Tools that fetch original bytes from `uri` **MUST**
   verify the fetched payload against every recorded `crc32`, `sha256`, and
   `size` before treating the payload as verified or writing it to a caller
   destination; if neither `crc32`, `sha256`, nor `size` was recorded, the
   fetched bytes **MUST** be reported as unverified (`verified: false`). A tool
   **MAY** still write unverified bytes to a destination the caller named.
   `mtime` is advisory.
6. **Distinct from `0x4f4c`:** Extra Field `0x014F` is distinct from
   PKWARE/Xceed `0x4f4c` (“original location”); readers **MUST** ignore unknown
   Extra Fields.
7. **Pack-time URI discovery is out of scope:** How a writer resolves `uri`
   (origin mapping files, URL templates, filesystem extended attributes, or CLI
   flags) is product-specific (see
   [ZIPWIKI_APPNOTE.md](https://github.com/NeoWareInc/format-specs/blob/main/ZIPWIKI_APPNOTE.md)).
   Pack-time origin mapping sidecars **MUST NOT** be stored as archive members.

### 7.1.2 Extra Field `0x034E` (prune real method)

**REQUIRED** in the Central Directory Extra Field — and **SHOULD** also be
written in the Local File Header Extra Field — on every method **208** (`0xD0`,
PRUNE) and **209** (`0xD1`, PRUNE-ITEM) entry (§9.1.2). Local and Central
Directory `compressionMethod` stay the prune marker; this field names how the
**stored payload bytes** are encoded so listing tools and future codecs do not
have to parse `NZP1`.

```
Header ID   = 0x034E          (2 bytes, little-endian)  // NeoZip "N" family
Data Size   = 4               (2 bytes, little-endian; writers MUST write 4)
Data:
  version     = 0x01          (1 byte)
  reserved    = 0x00          (1 byte; writers MUST write 0x00; readers MUST ignore)
  realMethod  = <uint16 LE>   ; 0 = store, 8 = raw deflate, 93 = zstd, …
```

1. **Placement:** Writers **MUST** emit `0x034E` in the Central Directory Extra
   Field and **SHOULD** emit an identical subblock in the Local File Header
   Extra Field. Readers **MUST** read `0x034E` from the Central Directory Extra
   Field.
2. **Method 208 (`PRUNE`):** `realMethod` names the skeleton codec inside the
   `NZP1` payload and **MUST** agree with the `NZP1` `flags` byte (bit 0 set →
   `93`, bit 1 set → `8`, neither set → `0`).
3. **Method 209 (`PRUNE-ITEM`):** `realMethod` names the codec of the
   shared-part payload bytes. Only `0` (Store) is defined in this revision;
   readers **MUST** fail any method 209 entry whose `realMethod` is not `0`
   unless a future revision defines that codec.
4. **Forward compatibility and unknown values:** Readers **MUST** skip any
   `0x034E` subblock whose `Data Size` is less than `4` or whose `version` byte
   is not `0x01` (when `version` is `0x01` and `Data Size >= 4`, readers
   **MUST** ignore `reserved` and any trailing bytes beyond byte 3). If no
   recognized `0x034E` subblock is present on a method 208 or 209 entry, or if
   `realMethod` is not a codec supported by the reader, the reader **MUST** fail
   the entry rather than guessing.

### 7.2 Purpose and algorithms

A single digest binds Token Service timestamps and blockchain tokens to
**content bytes**, not filenames alone.

| Algorithm | Status | Leaf | Interior | Odd-node rule |
| :---- | :---- | :---- | :---- | :---- |
| **v0** (§7.3) | Legacy, verify only | `SHA-256(data)` | `SHA-256(L ‖ R)` | Duplicate last node (Bitcoin-style) |
| **v1** (§7.4) | Current | `SHA-256(0x00 ‖ data)` | `SHA-256(0x01 ‖ L ‖ R)` | Promote odd node unhashed ([RFC 6962](https://datatracker.ietf.org/doc/html/rfc6962)–style) |

**Leaf set (both algorithms).** The leaves are the archive's **content
entries**: every central-directory entry except

1. entries whose name is under `META-INF/` (ASCII case-insensitive on the
   `META-INF/` prefix, §1.3), which also excludes all `META-INF/PRUNE/**`
   entries;
2. **directory entries** — entries whose name (decoded per §9.5) ends in `/`;
3. method **209** (PRUNE-ITEM) entries wherever they are stored.

Primary entries and AI-root members (`wiki/`, `ai/`, `context/`) are content
entries and are included. The leaf data for each content entry is its
uncompressed, decrypted payload; for method **208** (PRUNE) it is the
**rebuilt** original file (§9.1.2). No inventory in `manifest.json` is used.

**Empty leaf set.** When an archive has zero content entries (N = 0), **no
Merkle root is defined**. Writers **MUST NOT** create `TS-SUBMIT.NZIP`,
`TIMESTAMP.NZIP`, or `TOKEN.NZIP` for such an archive, and verifiers **MUST**
fail verification of any proof sidecar found in one.

**Root encoding.** The 32-byte root is bound in sidecars as 64 lowercase
hexadecimal characters (no `0x` prefix). Verifiers **SHOULD** accept upper-case
hex and an optional `0x` prefix when comparing.

New archives **MUST** compute the Merkle root with **v1** and bind it where
proofs require it (e.g. `TOKEN.NZIP` / `TIMESTAMP.NZIP` `merkleRoot`). Archives
that contain method 208 or 209 entries **MUST** use v1. Writers **MUST NOT**
require a stored Merkle root for ordinary ZIP / ZipWiki packages. Verifiers
**MUST** accept both algorithms under §7.5 so legacy on-chain bindings remain
checkable.

Rationale for v1 (hardening over v0):

1. **Odd-leaf duplication (CVE-2012-2459 class):** Bitcoin-style `H_n ‖ H_n`
   pairing allows second-preimage trees of different depth/structure that share
   a root. Pass-through promotion removes that class of ambiguity.
2. **Leaf vs interior collision:** Without domain separation, a 64-byte content
   file equal to `H_left ‖ H_right` can make a leaf digest collide with an
   interior node. Prefix bytes `0x00` / `0x01` separate the domains.
3. **Path sort ambiguity:** Writers and verifiers **MUST** normalize paths
   before sorting so Windows / `./` / Unicode NFC variants cannot reorder
   leaves.

### 7.3 v0 algorithm (legacy)

**Status:** legacy. Writers **MUST NOT** emit new proof-bound roots with v0.
Verifiers retain v0 only for the §7.5 fallback against existing on-chain /
Token Service records.

1. Collect the leaf set of §7.2 from the central directory.
2. For each content entry, `H_leaf = SHA-256(uncompressed bytes)` (32 bytes, no
   prefix). This equals the entry's `0x014E` digest when present; a verifier
   **MAY** use a present `0x014E` value instead of re-hashing only after it has
   verified that digest against the data, and **MUST** hash the data for
   entries that have no `0x014E`.
3. Sort leaves by the entry name's UTF-8 bytes (unsigned byte order) **as
   stored**, with no path normalization.
4. If N = 1, the root **equals** `H_leaf` of that entry.
5. Otherwise build a binary tree level by level: pair adjacent nodes as
   `H_parent = SHA-256(H_left ‖ H_right)` (64-byte input, no prefix). When a
   level has an odd count, pair the last node **with itself**:
   `SHA-256(H_last ‖ H_last)`.
6. Repeat until one node remains; that node is the root (encoding §7.2).

*Interoperability note:* some early writers computed v0 over only those content
entries that carried `0x014E`. A verifier whose v0 pass fails **MAY** retry v0
over that subset; a match obtained that way **MUST** be reported as legacy (v0)
security, like any v0 match.

### 7.4 v1 algorithm (RFC 6962–style, current)

**Status:** current. Writers **MUST** use v1 for new archives.

1. Collect the leaf set of §7.2 from the central directory.
2. **Normalize each entry path** (the name decoded per §9.5) before sorting:
   1. Replace every `\` with `/`.
   2. If the path starts with `./`, remove that one `./`.
   3. Remove all leading `/` characters.
   4. Convert to Unicode Normalization Form **C** (NFC).
   Case is preserved. No other normalization (such as collapsing `//` or
   resolving `..`) is applied.
3. Sort entries by the normalized path's UTF-8 bytes in unsigned byte order. If
   two content entries normalize to the same path, no v1 root is defined:
   writers **MUST NOT** bind a root and verifiers **MUST** fail.
4. **Leaf hash** for each entry (domain-separated):
   `H_leaf = SHA-256(0x00 ‖ uncompressed_bytes)`, where `uncompressed_bytes`
   are the same bytes `0x014E` covers (payload only — **not** the path; for
   method 208, the rebuilt file). Implementations **MUST NOT** use the bare
   `0x014E` digest as a v1 leaf.
5. If N = 1, the root **equals** that entry's `H_leaf` (domain-separated, not
   the bare `0x014E` digest).
6. Otherwise build the tree level by level: pair adjacent nodes as
   `H_parent = SHA-256(0x01 ‖ H_left ‖ H_right)` (65-byte input). When a level
   has an odd count, **promote** the last node to the next level unchanged (no
   duplication, no hashing).
7. Repeat until one node remains; that node is the root (encoding §7.2). Compute
   it only after every content entry is final.

**Part-pruned archives (§9.1.2).** A verifier **MUST** rebuild each method 208
entry (streaming is sufficient) and hash the rebuilt bytes, after checking the
rebuilt size and CRC-32 (and `0x014E` when present). Method 209 entries and
`META-INF/PRUNE/**` are not leaves. The resulting root equals the v1 root of a
plain archive holding the same files under the same names.

**Future consideration (not part of v1):** if per-file inclusion proofs need to
bind path identity into the leaf, a later algorithm version may use
`H_leaf = SHA-256(0x00 ‖ path_bytes ‖ 0x00 ‖ uncompressed_bytes)`. That change
would be a new algorithm id, not a silent tweak to v1.

### 7.5 Verification

**Per-entry verification.** Whenever a reader decompresses (and, if
applicable, decrypts) an entry, it **MUST**:

1. check that the output length equals the central-directory uncompressed size;
2. when a valid `0x014E` is present, check the SHA-256 (§7.1);
3. otherwise, check the CRC-32 against the central-directory value (skipped for
   WinZip AE-2 entries, whose stored CRC-32 is 0, §9.2.2).

SHA-256 and CRC-32 cover the same uncompressed bytes, so SHA-256 takes the place
of CRC-32 when both are present. A reader **MAY** check both, and **MAY** then
reject an entry whose CRC-32 does not match. A `0x014E` record that is ignored
under §7.1 does not count as present. Any check that a reader performs and that
fails is an integrity error for that entry. Part-pruned entries follow the
stricter rebuild checks in §9.1.2. Writers **MUST** still record a correct
CRC-32 on every entry (§7.6), because other ZIP tools rely on it.

**Archive root verification.** Verification rebuilds a candidate root from the
central-directory leaf set (§7.2) and compares it to the root recorded in a
sidecar (`TOKEN.NZIP`, `TIMESTAMP.NZIP`, `TS-SUBMIT.NZIP`) and/or on chain.
Optional `manifest.json` content is never used to choose an algorithm or as a
source of hashes.

1. If the leaf set is empty, verification **FAILS** (§7.2).
2. Compute the **v1** root (§7.4). Match → **SUCCESS** (current security).
3. Otherwise compute the **v0** root (§7.3, including its interoperability
   retry when implemented). Match → **SUCCESS** (legacy security); the verifier
   **MUST** warn that the archive uses the legacy algorithm (odd-leaf
   duplication, no domain separation), as a structured field when output is
   machine-readable. Verifiers **MAY** skip this step for archives that contain
   method 208 or 209 entries (they are v1-only, §7.2).
4. Otherwise verification **FAILS**.

The order is mandatory: v1 is always tried first, so an archive is never
reported as legacy-verified when v1 matches.

**Integrity failure and extraction.**

- A tool that verifies (per-entry or root) as part of an operation **MUST**
  report a failure as a failure (error result, non-zero exit status) and **MUST
  NOT** report the operation as successful.
- A tool that both verifies the root and extracts **SHOULD** verify before
  writing any output. If it writes output first and verification then fails, it
  **MUST** report failure and **SHOULD** remove (or clearly quarantine) the
  output it wrote.
- Extraction **MAY** proceed past an integrity failure only when the operator or
  API caller **explicitly** opts out of integrity enforcement for that
  operation.

### 7.6 Integrity interaction (defaults and opt-in)

| Feature | Rule |
| :---- | :---- |
| ZIP CRC-32 and sizes | **MUST** be written on every entry (local and central). This is the **default** integrity check, verified on decompression unless `0x014E` is verified instead (§7.5) |
| Extra Field `0x014E` | **Off by default.** **MAY** be written when requested. **SHOULD** be written on every content entry when the `"integrity"` profile is claimed or a Merkle root is bound (L1–L3, §11). Central header **MUST**, local header **SHOULD** (§7.1) |
| Extra Field `0x014F` | **MAY** be written on parse members (§7.1.1.2). Digest / size / mtime describe the **original** primary, not the parse |
| Merkle v1 root | Computed and bound **only** when a blockchain sidecar (`TS-SUBMIT.NZIP`, `TIMESTAMP.NZIP`, `TOKEN.NZIP`) requires it. Leaves are the §7.2 leaf set: non-`META-INF/`, non-directory, non-209 entries, **including** the AI root; method 208 hashed as rebuilt bytes |
| Merkle v0 | Legacy verify only (§7.5) |
| `META-INF/**` entries | **Excluded** from Merkle leaves (`manifest.json`, `TOKEN.NZIP`, `TIMESTAMP.NZIP`, `TS-SUBMIT.NZIP`, `ACCESS.NZIP`, `PRUNE.NZIP`, `PRUNE/**`, …) |
| Directory entries | **Excluded** from Merkle leaves |
| Manifest | Convenience for agents; **MUST NOT** be the sole source of content hashes |

*Informative:* reference writers emit `0x014E` when the caller asks for SHA-256
and whenever they create a blockchain-bound archive (timestamp or token);
plain archives carry CRC-32 only.

Because parses and OKF are Merkle leaves, changing any non-`META-INF/` entry
(enriching OKF, updating a primary, adding or removing a parse) changes the
Merkle root. Adding or removing a directory entry does **not**. Any sidecar
already bound to the old root is then stale: see §8.6.

---

## 8. Blockchain and Token Service

Optional blockchain timestamping and tokenization sidecars live under `META-INF/`:

| Entry | When written | Purpose |
| :---- | :---- | :---- |
| `META-INF/TOKEN.NZIP` | After successful on-chain mint | On-chain ERC-721 token binding (direct mint or timestamp-proof mint) |
| `META-INF/TIMESTAMP.NZIP` | After confirmed Token Service batch | Confirmed on-chain batch timestamp proof |
| `META-INF/TS-SUBMIT.NZIP` | After digest submit, before batch confirm | Pending Token Service timestamp submission |

1. **Canonical and legacy names.** Writers **MUST** emit the exact uppercase paths `META-INF/TOKEN.NZIP`, `META-INF/TIMESTAMP.NZIP`, and `META-INF/TS-SUBMIT.NZIP` (§1.3). Readers **MUST** also recognize legacy `META-INF/NZIP.TOKEN` as a read-only alias for `META-INF/TOKEN.NZIP` (preferring `META-INF/TOKEN.NZIP` if both appear) and **MUST** match reserved `META-INF/` sidecar names with ASCII case-insensitive comparison (§1.3).
2. **Entry encoding.** Each sidecar payload **MUST** be a single UTF-8 JSON object (`{ … }`) and **MUST NOT** be encrypted. Current reference writers store these sidecars uncompressed (`Store`, method `0`); readers **MUST** inflate according to the compression method recorded in the central directory (§9.1.1).
3. **Archive Merkle root binding.** New timestamp submissions and token mints **MUST** compute the **v1** archive Merkle root (§7.4) over all non-`META-INF/**` entries after content entries are final:
   - In `META-INF/TOKEN.NZIP` (and legacy `META-INF/NZIP.TOKEN`), the archive Merkle root is stored in **`merkleRoot`** (and duplicated in `timestampProof.digest` when `timestampProof` is present, §8.3).
   - In `META-INF/TS-SUBMIT.NZIP` and `META-INF/TIMESTAMP.NZIP`, the archive Merkle root is stored in **`digest`** (§8.3.1, §8.3.2). `TS-SUBMIT.NZIP` has no `merkleRoot` field; in `TIMESTAMP.NZIP`, **`merkleRoot`** holds the on-chain Token Service **batch** Merkle root, **not** the archive Merkle root.
4. **Merkle verification.** Verifiers **MUST** normalize the declared archive root (`TOKEN.NZIP.merkleRoot` or `TIMESTAMP.NZIP.digest` / `TS-SUBMIT.NZIP.digest`) as a 64-character hexadecimal SHA-256 digest (case-insensitive, optional `0x` prefix) and match it against the archive per §7.5 (**v1** §7.4 preferred; **v0** §7.3 accepted as a legacy fallback). If the declared archive root does not match the archive content, verification **MUST** fail.
5. **Manifest independence.** Neither stamping nor minting requires `META-INF/manifest.json`. When `manifest.json` is present, writers **MAY** maintain `profiles` claims (`"timestamped"`, `"tokenized"`), but `META-INF/*.NZIP` sidecars remain authoritative for cryptographic verification.

### 8.1 Networks

NeoZip tooling **defaults** to **Base Sepolia** (`base-sepolia`, chain ID `84532`) so development and automated workflows do not target mainnet unless explicitly configured.

Configured EVM networks for `NZIP-NFT` tokenization and `NZIPTimestampReg` batch timestamping:

| Profile key (aliases) | Network name | Chain ID | `NZIP-NFT` contract (version) | `NZIPTimestampReg` contract (version) | Token Service host |
| :---- | :---- | :---- | :---- | :---- | :---- |
| `base-sepolia` *(default)* (`base sepolia`, `basesepolia`, `base-sepolia-testnet`) | `Base Sepolia` | `84532` | `0xe4ee4f36CBAF2Bf2959740F6A0B326Acd175Ce77` (`2.51`) | `0x3CFc4E3886839dC859f611887660783a3EE241b4` (`0.90`) | `https://testnet.token-service.neozip.io` |
| `base` (`base-mainnet`, `base mainnet`, `basemainnet`) | `Base Mainnet` | `8453` | `0x13C7c45FA99856153AeD9e97d6Db8bDEc5320E42` (`2.51`) | `0x07A6a71444A974a7DcfC185966e56fF4809B39f4` (`0.90`) | `https://token-service.neozip.io` |
| `sepolia` (`sepolia-testnet`, `sepolia testnet`, `sepoliatestnet`, `ethereum-sepolia`, `ethereum sepolia`) | `Sepolia Testnet` | `11155111` | `0x007e8888D976b0b9B6073694Da32B7b6e393f890` (`2.11`) | — *(direct mint only)* | — |
| `arbitrum-sepolia` (`arbitrum sepolia`, `arbitrumsepolia`, `arbitrum-sepolia-testnet`) | `Arbitrum Sepolia` | `421614` | `0x3b99a72cCAc108037741cacb0D60d5571CF6412C` (`2.11`) | — *(direct mint only)* | — |
| `arbitrum-one` (`arbitrum one`, `arbitrumone`, `arbitrum`, `arbitrum-mainnet`, `arbitrum mainnet`) | `Arbitrum One` | `42161` | `0x2716c4609fD97DaEdF429BC4B4Ec2faa81e2cC60` (`2.10`) | — *(direct mint only)* | — |

1. **Chain ID authority.** Verifiers **MUST** select the target chain by numeric `networkChainId` (`TOKEN.NZIP`) or `chainId` (`TIMESTAMP.NZIP` / `TS-SUBMIT.NZIP`), **not** by human-readable `network` strings alone (names such as `"sepolia"` are ambiguous across L1 and L2 testnets).
2. **Contract version strings.** Sidecars record two-segment `major.minor` contract version strings (`"2.10"`, `"2.11"`, `"2.50"`, `"2.51"` for `NZIP-NFT`; `"0.90"` for `NZIPTimestampReg`), normalized from three-segment on-chain `getVersion()` responses (for example `"2.51.0"` → `"2.51"`). Contract versions `2.50` and `2.51` support both direct wallet minting and timestamp-proof minting against `NZIPTimestampReg`; `2.10` and `2.11` support direct wallet minting only (`2.11`+ adds `encryptedHash`).
3. **Legacy Base Mainnet v2.10 compatibility.** Prior to `NZIP-NFT` `2.51`, Base Mainnet (`8453`) archives were minted against `NZIP-NFT` `2.10` at `0xd871Fba59F85108aF29299786DD8243B38dD9686`. Writers **MUST** target the `2.51` contract above for new Base Mainnet mints; verifiers **SHOULD** accept `0xd871Fba59F85108aF29299786DD8243B38dD9686` on chain ID `8453` when verifying legacy archives.
4. **Deprecated Token Service hosts.** Legacy `*.zipstamp.io` service URLs are obsolete; Token Service clients **SHOULD** reject them with guidance to migrate to `*.token-service.neozip.io`.
5. **Token purchase.** Paid token purchase through the Token Service is **not** enabled in this specification revision (`purchaseAvailable` is `false`).

### 8.2 Mint flow (informative)

NeoZip supports two on-chain mint flows that both produce `META-INF/TOKEN.NZIP` bound to the archive's **v1** Merkle root (§7.4):

1. **Direct wallet mint (`publicMintZipFile` — all configured `NZIP-NFT` networks):**
   - Finalize all non-`META-INF/**` archive entries and compute the **v1** Merkle root (§7.4). If content entries are encrypted and the target contract is `2.11`+, the caller may also compute `encryptedHash` over the encrypted archive payload.
   - Submit `publicMintZipFile(merkleRootHash, encryptedHash, creationTimestamp, ipfsHash, metadataURI)` directly from the minter's wallet to `NZIP-NFT`. On `2.50` / `2.51` contracts, direct mints pass `0` for the on-chain `creationTimestamp` argument (signaling no prior timestamp-registry link) while recording the mint wall-clock Unix time in `TOKEN.NZIP.creationTimestamp`.
   - Write `META-INF/TOKEN.NZIP` (removing any pending `TS-SUBMIT.NZIP`).
2. **Timestamp-proof mint (`mintWithTimestampProof` — `NZIP-NFT` `2.50`+ with `NZIPTimestampReg`, Base Sepolia & Base Mainnet):**
   - Start from an archive containing a confirmed `META-INF/TIMESTAMP.NZIP` (§8.4) whose `digest` equals the archive's **v1** Merkle root.
   - Request mint parameters from the Token Service (`POST /prepare-mint`), obtaining the verified `digest`, `merkleProof`, `batchMerkleRoot`, registry/NFT contract addresses, and required `mintFeeWei` (checking `GET /nft-status/:digest` first so an already-minted digest reuses its existing `tokenId` instead of reverting).
   - Submit `mintWithTimestampProof(digest, merkleProof, batchMerkleRoot)` (with `mintFeeWei` value when required) from the minter's wallet to `NZIP-NFT`. The contract verifies the proof on-chain against `NZIPTimestampReg` and emits `TimestampProofMinted`.
   - Write `META-INF/TOKEN.NZIP` including the `timestampProof` object (§8.3), removing any leftover `TS-SUBMIT.NZIP` while retaining `META-INF/TIMESTAMP.NZIP`.
3. **Manifest sync.** On either flow, if `META-INF/manifest.json` is present, the writer **MAY** add `"tokenized"` to `profiles`.

### 8.3 `TOKEN.NZIP` logical fields

`META-INF/TOKEN.NZIP` (and read-only legacy `META-INF/NZIP.TOKEN`) is a UTF-8 JSON object with the following top-level fields:

| Field | JSON type | Requirement | Description |
| :---- | :---- | :---- | :---- |
| `tokenId` | `string` | **REQUIRED** | Decimal `uint256` ERC-721 token ID on `contractAddress` (e.g. `"42"`). |
| `contractAddress` | `string` | **REQUIRED** | `0x`-prefixed 40-hex EVM address of the `NZIP-NFT` contract (checksummed recommended). Verifiers **MUST** validate that `contractAddress` matches a known `NZIP-NFT` deployment for `networkChainId` (§8.1) unless explicitly configured for custom contracts. |
| `networkChainId` | `number` | **REQUIRED** | Numeric EVM chain ID (e.g. `84532`, `8453`). Readers **MUST** also accept legacy alias `chainId` when `networkChainId` is absent. |
| `network` | `string` | **REQUIRED** on write; optional on read | Human-readable network label or profile slug (e.g. `"Base Sepolia"`, `"base-sepolia"`). Informative for display; verifiers **MUST** use `networkChainId` for chain selection. |
| `merkleRoot` | `string` | **REQUIRED** | Archive Merkle root from §7 (64 hex chars, lowercase recommended; readers **MUST** accept an optional `0x` prefix). **MUST** match the archive content per §7.5. |
| `contractVersion` | `string` | **REQUIRED** on write; optional on read | Two-segment `NZIP-NFT` contract version (`"2.51"`, `"2.50"`, `"2.11"`, `"2.10"`). Legacy `2.10` archives may omit this field; verifiers **SHOULD** fall back to on-chain version detection when absent. |
| `transactionHash` | `string` | **SHOULD** on write; optional on read | `0x`-prefixed 64-hex mint transaction hash, or the literal string `"already-minted"` when a timestamp-proof mint reuses an existing token already minted for the same `digest`. |
| `blockNumber` | `number` | Optional | Block number of the mint transaction (`0` when `transactionHash` is `"already-minted"` and the original mint block was unavailable). |
| `creationTimestamp` | `number` | Optional | Mint-time Unix timestamp in seconds (emitted by direct wallet minters; omitted by timestamp-proof minters, which record batch time in `timestampProof.batchTimestamp`). |
| `mintedAt` | `string` | Optional | ISO-8601 UTC mint timestamp (e.g. `"2026-12-21T19:30:00.000Z"`). Readers **SHOULD** also accept legacy alias `timestamp` (ISO-8601 string) and `mintDate`. |
| `mintDate` | `string` | Optional | Human-readable mint timestamp string emitted by some direct-mint writers alongside or in place of `mintedAt`. New writers **SHOULD** prefer ISO-8601 `mintedAt`. |
| `owner` | `string` | Optional | `0x`-prefixed EVM address of the minter / owner at mint time (or `"unknown"` when reusing a prior mint whose owner was not returned). Readers **SHOULD** also accept legacy alias `ownerAddress`. |
| `encryptedHash` | `string` | Optional | Hex SHA-256 digest of the encrypted archive payload when bound on `NZIP-NFT` `2.11`+ direct mints. |
| `ipfsHash` | `string` | Optional | Optional IPFS CID string passed at mint time. |
| `timestampProof` | `object` | Optional | Present when minted via `mintWithTimestampProof` (`NZIP-NFT` `2.50`+); links the token to its `NZIPTimestampReg` batch proof (table below). |

When `timestampProof` is present in `TOKEN.NZIP`, it **MUST** be a JSON object with the following fields:

| `timestampProof` field | JSON type | Requirement | Description |
| :---- | :---- | :---- | :---- |
| `digest` | `string` | **REQUIRED** | 64-character hex **v1** archive Merkle root. **MUST** equal top-level `TOKEN.NZIP.merkleRoot` (after case / `0x` normalization). |
| `merkleProof` | `string[]` | **REQUIRED** | Ordered array of `0x`-prefixed 32-byte hex sibling hashes proving `digest` in `batchMerkleRoot` (§8.4.2). |
| `batchMerkleRoot` | `string` | **REQUIRED** | `0x`-prefixed 32-byte hex batch Merkle root anchored on `NZIPTimestampReg`. |
| `batchNumber` | `number` | **REQUIRED** | Sequential batch number in `NZIPTimestampReg`. |
| `batchTransactionHash` | `string` | **REQUIRED** | `0x`-prefixed 64-hex transaction hash that anchored the batch on `NZIPTimestampReg`. |
| `batchBlockNumber` | `number` | **REQUIRED** | Block number in which the batch was anchored. |
| `batchTimestamp` | `number` | **REQUIRED** | On-chain block timestamp (Unix seconds) recorded for the batch. |
| `registryAddress` | `string` | **REQUIRED** | `0x`-prefixed 40-hex `NZIPTimestampReg` contract address. |
| `nftContractAddress` | `string` | **REQUIRED** | `0x`-prefixed 40-hex `NZIP-NFT` contract address (**MUST** match top-level `contractAddress` after checksum normalization). |
| `serverUrl` | `string` | Optional | Token Service base URL used during mint preparation (empty string `""` or omitted if unavailable). |

### 8.3.1 `TS-SUBMIT.NZIP` logical fields

`META-INF/TS-SUBMIT.NZIP` records a **pending** Token Service submission before its batch is confirmed on-chain. It is a UTF-8 JSON object with the following fields:

| Field | JSON type | Requirement | Description |
| :---- | :---- | :---- | :---- |
| `digest` | `string` | **REQUIRED** | 64-character lowercase hex **v1** archive Merkle root (§7.4; readers **MUST** tolerate uppercase or `0x` prefix). Note: this field is named `digest`, **not** `merkleRoot`. |
| `status` | `string` | **REQUIRED** on write; optional on read | Literal `"pending"`. |
| `serverUrl` | `string` | **REQUIRED** | Token Service base URL to poll or query for upgrade/verification (e.g. `"https://testnet.token-service.neozip.io"`). |
| `submittedAt` | `string` | **REQUIRED** | ISO-8601 UTC timestamp when the digest was submitted. |
| `network` | `string` | Optional | Network profile slug or display name (e.g. `"base-sepolia"`, `"Base Sepolia"`). |
| `chainId` | `number` | Optional | Target EVM chain ID (`84532` or `8453`). |
| `batchId` | `string \| null` | Optional | Token Service batch identifier (e.g. `"base-sep-v0.90-n58"`), or `null` if not yet assigned to a batch. |
| `batchNumber` | `number` | Optional | Sequential batch number when assigned at submission time. |
| `contractAddress` | `string` | Optional | When present, **SHOULD** be the `0x`-prefixed `NZIPTimestampReg` registry contract address for `chainId`. |

### 8.3.2 `TIMESTAMP.NZIP` logical fields

`META-INF/TIMESTAMP.NZIP` records a **confirmed** Token Service batch timestamp anchored in `NZIPTimestampReg`. It extends the submission record as a UTF-8 JSON object with the following fields:

| Field | JSON type | Requirement | Description |
| :---- | :---- | :---- | :---- |
| `digest` | `string` | **REQUIRED** | 64-character hex **v1** archive Merkle root (§7.4). **MUST** match the archive content per §7.5. |
| `status` | `string` | **REQUIRED** | Literal `"confirmed"`. |
| `merkleRoot` | `string` | **REQUIRED** | `0x`-prefixed (or 64-hex) 32-byte **batch** Merkle root anchored on `NZIPTimestampReg`. (**Not** the archive Merkle root; the archive root is `digest`.) |
| `merkleProof` | `string[]` | **REQUIRED** | Ordered array of `0x`-prefixed (or 64-hex) 32-byte sibling hashes proving `digest` is a member of `merkleRoot` (§8.4.2). |
| `transactionHash` | `string` | **REQUIRED** | `0x`-prefixed 64-hex transaction hash that anchored `merkleRoot` on `NZIPTimestampReg`. |
| `blockNumber` | `number` | **REQUIRED** | Block number of the batch confirmation transaction. |
| `timestamp` | `number` | **REQUIRED** | On-chain block timestamp (Unix seconds) of the confirmed batch. |
| `contractAddress` | `string` | **SHOULD** | `0x`-prefixed 40-hex `NZIPTimestampReg` contract address on `chainId`. |
| `serverUrl` | `string` | **REQUIRED** | Token Service base URL used to confirm the submission. |
| `submittedAt` | `string` | **REQUIRED** | ISO-8601 UTC timestamp carried forward from `TS-SUBMIT.NZIP` (or stamp creation). |
| `confirmedAt` | `string` | **SHOULD** | ISO-8601 UTC timestamp when `TS-SUBMIT.NZIP` was upgraded to `TIMESTAMP.NZIP`. |
| `network` | `string` | Optional | Network profile slug or display name. |
| `chainId` | `number` | **SHOULD** | Numeric EVM chain ID (`84532` or `8453`). |
| `batchId` | `string \| null` | Optional | Token Service batch identifier. |
| `batchNumber` | `number` | Optional | Batch number in `NZIPTimestampReg`. |
| `tokenId` | `string` | Optional | Decimal ERC-721 token ID if an NFT was already minted for `digest` when queried. |

### 8.4 Timestamp lifecycle: TS-SUBMIT → TIMESTAMP → TOKEN

Token Service timestamping and tokenization are active, sequential proof stages over the same **v1** archive Merkle root (§7.4):

| Stage | Sidecar | Written when | Meaning |
| :---- | :---- | :---- | :---- |
| 1. Submit | `META-INF/TS-SUBMIT.NZIP` | Token Service accepts `digest` | **Pending** — archive root submitted to a batch, not yet confirmed on-chain |
| 2. Timestamp | `META-INF/TIMESTAMP.NZIP` | Batch is anchored in `NZIPTimestampReg` | **Confirmed** — archive `digest` proven in an on-chain batch `merkleRoot` (conformance **L2**) |
| 3. Token | `META-INF/TOKEN.NZIP` | Direct or timestamp-proof mint succeeds | **Tokenized** — ERC-721 token bound to the archive `merkleRoot` on `NZIP-NFT` (conformance **L3**) |

Normative transition and precedence rules:

| Sidecar being written | Sidecars writer **MUST** remove | Sidecars writer **MAY** keep |
| :---- | :---- | :---- |
| `META-INF/TS-SUBMIT.NZIP` | `META-INF/TIMESTAMP.NZIP`, `META-INF/TOKEN.NZIP`, `META-INF/NZIP.TOKEN` | — |
| `META-INF/TIMESTAMP.NZIP` | `META-INF/TS-SUBMIT.NZIP` | `META-INF/TOKEN.NZIP` |
| `META-INF/TOKEN.NZIP` | `META-INF/TS-SUBMIT.NZIP`, `META-INF/NZIP.TOKEN` | `META-INF/TIMESTAMP.NZIP` |

1. **Stage 1 (Submit).** Writers compute the **v1** Merkle root after all non-`META-INF/**` entries are final, submit that digest to the Token Service, and write `META-INF/TS-SUBMIT.NZIP` (§8.3.1). If the archive already contains a `TIMESTAMP.NZIP` or `TOKEN.NZIP` bound to the **same** Merkle root, writers **SHOULD** refuse to overwrite those proofs unless explicitly forced by the caller.
2. **Stage 2 (Upgrade to Timestamp).** Before upgrading `TS-SUBMIT.NZIP`, writers **SHOULD** verify that `TS-SUBMIT.NZIP.digest` still matches the archive's current **v1** Merkle root (§8.6). Once the batch is confirmed, writers write `META-INF/TIMESTAMP.NZIP` (§8.3.2) and **MUST** remove the superseded `META-INF/TS-SUBMIT.NZIP`. Readers **MUST NOT** treat a lone `TS-SUBMIT.NZIP` as a confirmed timestamp (L2).
3. **Stage 3 (Token).** Minting (§8.2) writes `META-INF/TOKEN.NZIP` (§8.3) and **MUST** remove any pending `TS-SUBMIT.NZIP` and legacy `NZIP.TOKEN`. Tokenization does not require a prior `TIMESTAMP.NZIP` (L3 does not require L2), and `TIMESTAMP.NZIP` **MAY** remain alongside `TOKEN.NZIP` as a standalone batch record; when both are present, `TIMESTAMP.NZIP.digest` **MUST** equal `TOKEN.NZIP.merkleRoot` (after hex normalization).
4. **Reader precedence.** When multiple sidecars exist in one archive, verifiers **MUST** evaluate the highest-precedence proof stage in order: `TOKEN.NZIP` (or legacy `NZIP.TOKEN`, if `TOKEN.NZIP` is absent) > `TIMESTAMP.NZIP` > `TS-SUBMIT.NZIP`.
5. **Manifest `profiles`.** When `META-INF/manifest.json` is present, writers **MAY** include `"timestamped"` in `profiles` **only** when a confirmed `META-INF/TIMESTAMP.NZIP` is present (never for a pending `TS-SUBMIT.NZIP` alone) and `"tokenized"` when `META-INF/TOKEN.NZIP` is present. Sidecars remain authoritative.

### 8.4.1 Optional features

1. **Legacy OpenTimestamps (`.OTS`) obsolete.** Earlier pre-0.3 drafts defined Bitcoin-backed OpenTimestamps sidecars (`META-INF/TS-SUBMIT.OTS`, `META-INF/TIMESTAMP.OTS`) and profile `"ots"`. Those artifacts are **obsolete**: writers **MUST NOT** create `.OTS` sidecars, and verifiers **MUST NOT** treat them as valid L2 timestamps (tools **MAY** recognize `.OTS` entry names solely to display migration guidance toward `META-INF/TS-SUBMIT.NZIP` / `META-INF/TIMESTAMP.NZIP`).
2. **Forward compatibility.** Other anchoring mechanisms and paid Token Service minting (`purchaseAvailable: false`, §8.1) are outside this specification revision. Readers **MUST** ignore unknown `profiles` strings in `META-INF/manifest.json` and unknown optional JSON keys in `*.NZIP` sidecars.

### 8.4.2 Batch proof verification

Both `META-INF/TIMESTAMP.NZIP` (`digest`, `merkleProof`, `merkleRoot`) and `META-INF/TOKEN.NZIP` `timestampProof` (`digest`, `merkleProof`, `batchMerkleRoot`) prove membership in an `NZIPTimestampReg` batch tree using **OpenZeppelin sorted-pair Keccak-256** (note: the batch tree uses **Keccak-256**, whereas the §7 archive tree uses **SHA-256**):

1. **Archive binding.** Verify that `digest` (normalized 64-character hex) matches the archive content per §7.5. If `merkleProof` or the batch root (`TIMESTAMP.NZIP.merkleRoot` / `timestampProof.batchMerkleRoot`) is missing or is not a valid 32-byte hex value (64 hex characters with optional `0x` prefix), the proof is **incomplete** / **invalid**.
2. **Leaf initialization.** Decode `digest` from hex into raw 32 bytes: `computedHash = hexDecode32(digest)`. Leaf nodes are raw `bytes32` digests and **MUST NOT** be hashed a second time before combining with siblings.
3. **Sorted-pair fold.** For each element `p` in `merkleProof` (in array order, index `0` to `merkleProof.length - 1`):
   - Decode `sibling = hexDecode32(p)` (32 bytes).
   - Compare `computedHash` and `sibling` as unsigned 32-byte big-endian integers (equivalently, unsigned lexicographic byte order from byte `0` to byte `31`):
     - If `computedHash <= sibling`: `computedHash = Keccak-256(computedHash ‖ sibling)`
     - Else: `computedHash = Keccak-256(sibling ‖ computedHash)`
4. **Root comparison (offline proof).** Decode the declared batch root `targetRoot = hexDecode32(batchRoot)`. The local batch proof is valid if and only if `computedHash` equals `targetRoot` (32-byte equality). For a single-digest batch (`merkleProof.length === 0`), this holds if and only if `hexDecode32(digest)` equals `targetRoot`.
5. **On-chain / service confirmation (online check).** An offline-valid proof confirms cryptographic inclusion in `targetRoot`; online verifiers **MAY** additionally query `NZIPTimestampReg` on `chainId` (or the Token Service `/verify/:digest` endpoint) to confirm that `targetRoot` is anchored on-chain at the declared `blockNumber` and `timestamp`.

### 8.5 Data Wallet / connection store (out of band)

User credentials — wallet private keys or passkeys, Token Service bearer tokens, verified email addresses, network preferences, and recipient decryption private keys — live out of band in an external user connection store or runtime environment (for example `~/.neozip/connection/` with cleartext public metadata and encrypted secret storage), **never** inside a `.nzip` archive. When Token Service email-based recipient keys (§9.3) are backed up remotely, the recipient's X25519 private key is wrapped client-side under a key derived from the user's wallet key before upload. Archives carry public proofs and wrapped key envelopes only, never private keys or bearer credentials.

### 8.6 Content change invalidates sidecars

`META-INF/TS-SUBMIT.NZIP`, `META-INF/TIMESTAMP.NZIP`, `META-INF/TOKEN.NZIP`, and legacy `META-INF/NZIP.TOKEN` are cryptographic claims over **one specific archive Merkle root**. When any non-`META-INF/**` content changes (an entry is added, removed, renamed, or its uncompressed bytes change — i.e. the §7 Merkle root changes):

1. Writers **MUST** remove `META-INF/TS-SUBMIT.NZIP`, `META-INF/TIMESTAMP.NZIP`, `META-INF/TOKEN.NZIP`, and `META-INF/NZIP.TOKEN` from the rewritten archive (unless simultaneously re-stamping or re-minting against the new Merkle root). Copying stale proof sidecars forward unchanged is **invalid**.
2. When `META-INF/manifest.json` is present and proof sidecars are removed, writers **SHOULD** remove **both** `"timestamped"` and `"tokenized"` from `manifest.json` `profiles`.
3. Readers that find a sidecar whose declared archive root (`TOKEN.NZIP.merkleRoot`, `TIMESTAMP.NZIP.digest`, or `TS-SUBMIT.NZIP.digest`) does not match the recomputed archive root (§7.5) **MUST** treat that proof as invalid for the archive (`merkle-mismatch`), not as a valid timestamp or token for the modified content.
4. Re-stamping or re-minting the modified archive produces fresh sidecars bound to the new **v1** Merkle root.

Changes confined exclusively to `META-INF/**` (for example updating `META-INF/manifest.json` summaries or upgrading `TS-SUBMIT.NZIP` to `TIMESTAMP.NZIP`) are excluded from §7 Merkle leaves and do not invalidate sidecars bound to the unchanged content root.

---

## 9. Compression and encryption

Compression method and encryption are set **per zip entry** on local headers;
readers use the central directory and local file headers (APPNOTE).

### 9.1 Compression methods

| Method | ID | NeoZip use | Version needed to extract | Notes |
| :---- | :---- | :---- | :---- | :---- |
| Store | 0 | Always allowed | 1.0 (`10`) | Encouraged for `META-INF/manifest.json` (§2.2) and already-compressed media |
| Deflate | 8 | Interop path | 2.0 (`20`) | Raw RFC 1951 stream. Readable by every ZIP tool |
| Zstandard | **93** | **Recommended default** for NeoZip writers | 6.3 (`63`) | PKWARE APPNOTE 6.3.8+ assignment (method 20 is deprecated and **MUST NOT** be written). Readable by Zstd-aware ZIP tools; stock Info-ZIP `unzip` generally cannot inflate it |
| WinZip AES | 99 | Encryption wrapper only | 5.1 (`51`) | Not a compression method; the real method is inside `0x9901` (§9.2.2) |
| PRUNE | **208 (`0xD0`)**, NeoZip private | `neozip-prune` | per §9.1.2 | `NZP1` part-pruned document (§9.1.2). CRC-32 / size / optional `0x014E` describe the **rebuilt** file. Extra Field **`0x034E`** required |
| PRUNE-ITEM | **209 (`0xD1`)**, NeoZip private | `neozip-prune` | per §9.1.2 | Shared part under `META-INF/PRUNE/ITEMS/*.PRN` (§9.1.2). Extra Field **`0x034E`** required (`realMethod = 0`). Outer `compressedSize` and `uncompressedSize` equal the stored part length and outer CRC-32 covers those stored bytes. Not a standalone user file |

**Version needed to extract.** Writers **MUST** set `version needed to
extract` (low byte; high byte 0) in both the local and central headers to the
**largest** of: the value for the entry's method in the table above (for
NeoEncrypt, the real method, §9.2.1); `20` when the entry uses traditional
PKWARE encryption (§9.2.3); `45` when the entry uses Zip64 (§9.4). Readers
**SHOULD NOT** refuse an entry only because this value is lower than the table
requires (older NeoZip writers used `10` for Deflate).

**Zstandard (93).**

1. The payload **MUST** be one or more complete Zstandard frames (RFC 8878)
   whose concatenated decoded output is exactly the entry's uncompressed data.
2. Frames **MUST NOT** depend on an external dictionary (Dictionary_ID absent
   or 0). `Frame_Content_Size` **MAY** be omitted.
3. General-purpose bits 1 and 2 have no meaning for method 93 and **SHOULD** be
   0.
4. Readers that do not understand method 93 **MUST** report a clear
   unsupported-method error (not silent data loss).
5. See §9.9 for frames written by early NeoZip builds.

**Method choice.** Compression method is per entry. A writer **MAY** store any
entry with method 0 when compression would not reduce its size, including empty
entries and very small ones, regardless of its default method. NeoZip product
writers **SHOULD** default to Zstandard (93) for content entries; libraries
**MAY** default to Deflate for interop. Compression level is not recorded on
the wire.

*Informative:* `neozip-cli`, `neozip-prune`, and `buildZipBuffer` in `neozipkit`
default to Zstandard; the CLI maps its levels 1–9 onto Zstandard levels
(default 6 → Zstandard 12). The `neozipkit` streaming writers default to Deflate
and store entries smaller than 100 bytes when Zstandard is requested.

**Other PKWARE methods** (1–7, 9, 10, 12, 14, 18, 19, …) are not written by
NeoZip writers. NeoZip readers that do not implement one **MUST** report an
unsupported-method error for that entry and **MUST NOT** write partial output as
if it succeeded.

Readers that do not implement PRUNE **MUST** report an unsupported-method error
for methods 208 and 209 (not silent data loss). NeoZip-aware readers **SHOULD**
rebuild method 208 via §9.1.2 and **MUST NOT** extract method 209 as a user
file. IDs 208–209 are outside PKWARE's assigned range today; if PKWARE later
assigns them, NeoZip will move PRUNE to new IDs and keep reading the old ones
only in archives that contain `META-INF/PRUNE.NZIP`.

**Legacy interoperability profile:** writers **MAY** emit Deflate (or Store)
instead of Zstd and omit NeoZip blockchain sidecars so stock Info-ZIP tooling
can fully extract the content entries. That interop path is product policy; the
on-wire methods remain 0 / 8 / 93 as above (methods 208 / 209 remain
NeoZip-only).

#### 9.1.1 Metadata entries

`META-INF/**` metadata entries (JSON sidecars such as `TOKEN.NZIP`,
`TIMESTAMP.NZIP`, `TS-SUBMIT.NZIP`, `ACCESS.NZIP`, `PRUNE.NZIP`, and extension
manifests) **MAY** use Store (0), Deflate (8), or Zstd (93). Metadata can grow
large (one record per content entry), and inflating it is cheap compared with
the bytes Store leaves in the archive. Exceptions: `META-INF/PRUNE/ITEMS/*.PRN`
uses method **209**, and `META-INF/PRUNE/FLATE.NZFP` **MUST** use Store (0)
(§1.1, §9.1.2).

1. Readers **MUST** inflate a metadata entry with the method recorded in its
   central-directory header, the same way as content entries, and **MUST**
   verify it per §7.5.
2. Metadata entries **MUST NOT** be encrypted (§1.1).
3. For `META-INF/manifest.json`, writers are **encouraged** to use Store
   (§2.2) so a reader without a decompressor can still discover the package's
   features.
4. Entries whose payload is already a compressed container (for example chunk
   packs) **SHOULD** stay Stored so they are not compressed twice.
5. Writers that need stock Info-ZIP `unzip` to read a metadata entry **SHOULD**
   use Store or Deflate rather than Zstd.
6. `0x014E` is optional on metadata entries (§7.1).

*Informative:* reference sidecar writers store `TOKEN.NZIP`,
`TIMESTAMP.NZIP`, `TS-SUBMIT.NZIP`, and `manifest.json` with Store;
`neozip-prune` compresses `PRUNE.NZIP` with the method used for plain entries.

#### 9.1.2 Part pruning (methods 208 / 209)

Optional **part pruning** deduplicates and/or unpacks internal parts across
ZIP-based containers (OOXML `.docx`/`.xlsx`/`.pptx`, ODF
`.odt`/`.ods`/`.odp`/`.odg`, EPUB, JAR/WAR, APK, XPI, Chrome CRX3 packages with
a `"Cr24"` header prefix, and general single-disk `.zip` archives) and
unencrypted PDF files (`%PDF-` within the first 1,024 bytes and no `/Encrypt`
dictionary), then rebuilds each original document **byte-for-byte** on
extraction. Encrypted PDFs, multi-disk ZIPs, unreadable or overlapping
containers, and non-container files are stored whole as plain entries. This
section is normative for NeoZip-aware tools that read or write methods **208**
(`0xD0`) and **209** (`0xD1`). *(Informative: the reference implementation is
`neozip-prune` 1.0.0.)*

Combining methods 208 or 209 with entry encryption (§9.2–§9.3) is not defined
in this revision; general-purpose flag bit 0 (encrypted) **MUST** be `0` on
every method 208 and 209 entry.

##### 9.1.2.1 Integer encodings

- Fixed-width integers (`u8`, `u16LE`, `u32LE`, `u64LE`) are unsigned and
  little-endian unless noted otherwise.
- `varint` is unsigned **LEB128** (7 payload bits per byte, least-significant
  group first, MSB `0x80` = continuation), bounded to IEEE-754 safe integers
  `0 .. 2^53 - 1` (`9,007,199,254,740,991`, at most 8 encoded bytes). Writers
  **MUST NOT** emit values above `2^53 - 1`; readers **MUST** reject any
  `varint` exceeding `2^53 - 1` or spanning more than 8 bytes.

##### 9.1.2.2 Archive member roles and ZIP headers

A pruned archive is a standard APPNOTE ZIP (with Zip64 records where sizes,
offsets, or entry counts require them) containing up to five member kinds:

1. **Part-pruned content entries** (path outside `META-INF/`):
   - Local and Central Directory `compressionMethod`: **`208` (`0xD0`, PRUNE)**.
   - `compressedSize`: byte length of the `NZP1` payload.
   - `uncompressedSize`: byte length of the **rebuilt** original file.
   - `crc32`: ZIP CRC-32 of the **rebuilt** original file.
   - `versionNeededToExtract`: `20` (`45` when Zip64 Extra Field `0x0001` is
     present).
   - General-purpose bit 11 (`0x0800`): set when the UTF-8 entry name contains
     bytes outside ASCII `0x20..0x7E`; bit 0 **MUST** be `0`.
   - Extra Field **`0x034E`** (§7.1.2): **REQUIRED** in the Central Directory
     Extra Field (**SHOULD** also appear in the Local File Header), setting
     `realMethod` to the `NZP1` skeleton codec (`0` = raw, `8` = raw deflate,
     `93` = zstd).
   - Extra Field **`0x014E`** (§7.1): **OPTIONAL**. When written, it **MUST**
     appear in the Central Directory Extra Field (**SHOULD** also appear in the
     Local File Header) and holds the 32-byte SHA-256 of the **rebuilt**
     original file. `0x014E` **MUST** be present in the Central Directory Extra
     Field **if and only if** `NZP1` `rebuiltSha256` is present
     (`(flags & 0x04) == 0`), and the two digests **MUST** be identical.

2. **Plain content entries** (path outside `META-INF/` — non-container files,
   encrypted PDFs, or containers with neither shared parts nor unpacked cuts):
   - Standard NeoZip entries using Store (`0`), Deflate (`8`), or Zstd (`93`;
     reference default), carrying the original file's `crc32`,
     `uncompressedSize`, `mtime`, and optional `0x014E`.

3. **Shared stored parts** (`META-INF/PRUNE/ITEMS/<TYPE>-<CRC32>.PRN`):
   - Emitted when a whole container part (`kind = 0`) occurs in two or more
     inputs and exact byte equality of the stored slice is confirmed (for
     example via SHA-256) so a 32-bit CRC collision never merges distinct parts;
     any colliding part that fails byte confirmation stays in its document
     skeleton.
   - `<TYPE>` is the uppercase `partType` name (§9.1.2.4) and `<CRC32>` is the
     part's match-key CRC-32 formatted as 8 uppercase hexadecimal digits (for a
     ZIP member, its inner Central Directory CRC-32; for a PDF stream, the
     CRC-32 of the stream body bytes).
   - Local and Central Directory `compressionMethod`: **`209` (`0xD1`,
     PRUNE-ITEM)**.
   - Extra Field **`0x034E`**: **REQUIRED** in the Central Directory Extra Field
     (**SHOULD** also appear in the Local File Header) with `realMethod = 0`.
   - Payload and outer sizes/CRC: the payload is the exact stored slice cut from
     the source container. When `realMethod = 0`, both outer ZIP
     `compressedSize` and `uncompressedSize` equal that stored slice byte
     length, and outer ZIP `crc32` is the CRC-32 of those stored payload bytes.
     *(Note: for a Deflate-compressed inner ZIP member, the outer `.PRN` header
     `crc32` hashes the compressed slice and therefore differs from `<CRC32>` in
     the entry name, which records the inner member's uncompressed CRC-32.)*
   - Readers **MUST NOT** extract method 209 entries as standalone user files.

4. **Solid pack of inflated pieces** (`META-INF/PRUNE/FLATE.NZFP`):
   - **REQUIRED** when `META-INF/PRUNE.NZIP` has `version: 3` (`matchMode`
     `0x04`) or legacy `version: 2` (`matchMode` `0x03`); **MUST** be absent
     when `META-INF/PRUNE.NZIP` has `version: 1` (`matchMode` `0x01`).
   - Local and Central Directory `compressionMethod`: **MUST** be **`0`
     (Store)** (no `0x034E`). Outer ZIP `crc32`, `compressedSize`, and
     `uncompressedSize` describe the `NZFP` byte stream itself.

5. **Prune manifest** (`META-INF/PRUNE.NZIP`):
   - **REQUIRED** in every archive that uses part pruning; UTF-8 JSON compressed
     with Store (`0`), Deflate (`8`), or Zstd (`93`) per §9.1.1 (§9.1.2.9).
   - Readers **MUST** reject an archive that has a method 208 or 209 entry but
     no prune manifest as malformed.
   - Writers **MUST** emit the canonical uppercase paths `META-INF/PRUNE.NZIP`,
     `META-INF/PRUNE/FLATE.NZFP`, and `META-INF/PRUNE/ITEMS/<TYPE>-<CRC32>.PRN`;
     readers **MUST** apply the §1.3 ASCII case-insensitive discovery and
     duplicate-rejection rules to all prune sidecar paths.

##### 9.1.2.3 Matching modes

| `matchMode` | Name | Manifest / NZP1 `version` | Status | Description |
| :---- | :---- | :---- | :---- | :---- |
| `0x01` (`1`) | `PART_CRC32` | `1` | **Normative** | Whole stored parts keyed by `(partType, crc32)` and byte-confirmed before deduplication, spliced from `META-INF/PRUNE/ITEMS/<TYPE>-<CRC32>.PRN`. |
| `0x02` (`2`) | `PART_DIGEST` | — | Reserved | Reserved for cryptographic-digest part keys. |
| `0x03` (`3`) | `FLATE_PACK` | `2` | **Legacy (read-only)** | PDF Flate bodies rebuilt with preset `4` from inflated pieces in `META-INF/PRUNE/FLATE.NZFP` (NZFP v1). Readers **SHOULD** support reading `0x03`; new writers **MUST NOT** emit it. |
| `0x04` (`4`) | `UNPACKED_SOLID` | `3` | **Normative** | Deflate/Flate members rebuilt via multi-preset zlib-exact (`kind = 1`) or preflate (`kind = 2`) from inflated pieces in `META-INF/PRUNE/FLATE.NZFP` (NZFP v2), combined with whole shared stored parts (`kind = 0`) in `ITEMS/*.PRN`. |
| `0x05`–`0xFF` | — | — | Reserved | Future modes. |

**Default mode, fallback, and per-entry versions:**

1. Solid unpacking (`matchMode` `0x04`, manifest `version: 3`) is the default
   write path when at least one Deflate/Flate chunk is written to
   `META-INF/PRUNE/FLATE.NZFP` (including single-document archives whose
   internal Deflate/Flate streams unpack into `FLATE.NZFP`).
2. Whenever zero chunks are written to `FLATE.NZFP` — either because solid
   unpacking was disabled by the caller or because no member qualified for
   unpacking — the writer **MUST** omit `META-INF/PRUNE/FLATE.NZFP` and emit
   manifest `version: 1` with `matchMode: 0x01` (`PART_CRC32`). A `version: 2`
   or `version: 3` manifest without a non-empty `FLATE.NZFP` pack is malformed
   and **MUST** be rejected.
3. Within a `version: 3` (`matchMode` `0x04`) or legacy `version: 2`
   (`matchMode` `0x03`) archive, an individual method 208 entry that restores
   only whole stored parts (`kind = 0`) and has zero unpacked Deflate/Flate cuts
   **MAY** carry an `NZP1` `version = 1` / `matchMode = 0x01` header alongside
   `NZP1` `version = 3` (or `2`) entries. In a `version: 1` (`matchMode` `0x01`)
   archive, every method 208 entry **MUST** use `NZP1` `version = 1` /
   `matchMode = 0x01`.

*(Informative: `neozip-prune` 1.0.0 skips solid unpacking for input files larger
than 256 MiB, skips ZIP Deflate members exceeding 64 MiB compressed, 256 MiB
inflated, or a 100× expansion ratio, and leaves PDF streams or inflated ZIP
members shorter than 256 bytes in the skeleton.)*

##### 9.1.2.4 Part type codes (`partType`)

| Code (`u8`) | JSON `type` | `<TYPE>` in `.PRN` path | Typical container classification |
| :---- | :---- | :---- | :---- |
| `0` | `"font"` | `FONT` | ZIP: `fonts/`, `res/font/`, `assets/fonts/`, `.ttf`, `.otf`, `.odttf`, `.woff`, `.woff2` · PDF: `/Length1`..`/Length3`, `/Subtype` `/Type1C` \| `/CIDFontType0C` \| `/OpenType` |
| `1` | `"image"` | `IMAGE` | ZIP: `media/`, `pictures/`, `thumbnails/`, `thumbnail.*`, `res/drawable*`, `res/mipmap*`, `icon(s)/`, `.png`, `.jpg`/`.jpeg`, `.gif`, `.tif`/`.tiff`, `.bmp`, `.emf`, `.wmf`, `.svg` · PDF: `/Subtype /Image` |
| `2` | `"style"` | `STYLE` | ZIP: `styles.xml`, `numbering.xml`, `fontTable.xml`, `.css` · PDF: ICC profile streams (`/N` `1` \| `3` \| `4` without `/Type` or `/Subtype`) |
| `3` | `"theme"` | `THEME` | ZIP: `theme/*.xml` |
| `4` | `"metadata"` | `METADATA` | ZIP: `docProps/*`, `meta.xml`, `manifest.rdf`, `.opf`, `.ncx` · PDF: `/Type /Metadata` |
| `5` | `"structure"` | `STRUCTURE` | ZIP: `mimetype`, `META-INF/*`, `[Content_Types].xml`, `_rels/*`, `AndroidManifest.xml`, `resources.arsc`, `manifest.json`, `WEB-INF/*`, `Configurations2/*`, `settings.xml`, and fallback ZIP members · PDF: `/Type /XRef` \| `/ObjStm` |
| `6` | `"content"` | `CONTENT` | ZIP: document/worksheet/slide XML (`word/document.xml`, `xl/worksheets/*`, `xl/sharedStrings.xml`, `ppt/slides/*`, `content.xml`, `index.xml`), EPUB `(x)html`, `.class`, `.dex`, `.so`, `.js`/`.mjs`/`.cjs` · PDF: all other streams |

Readers **MUST** reject any `partType` byte outside `0..6`.

##### 9.1.2.5 Method 208 `NZP1` payload layout

The method 208 payload (together with any `META-INF/PRUNE/ITEMS/*.PRN` and
`META-INF/PRUNE/FLATE.NZFP` sidecars it references) completely defines how to
reconstruct the original file; a reader **MUST NOT** require caller options or
`META-INF/PRUNE.NZIP` metadata to select the rebuild path.

```
NZP1 =
  magic              4 bytes    ; ASCII "NZP1" (4E 5A 50 31)
  version            u8         ; 1 = PART_CRC32, 2 = legacy FLATE_PACK,
                                ; 3 = UNPACKED_SOLID
  matchMode          u8         ; MUST be 0x01 for v1, 0x03 for v2, 0x04 for v3
  flags              u8         ; bit 0 (0x01): skeleton codec is zstd (93)
                                ; bit 1 (0x02): skeleton codec is raw deflate (8)
                                ; bit 2 (0x04): rebuiltSha256 is omitted
                                ; bit 3 (0x08): FLAG_SKELETON_CHUNKED (§9.1.2.6)
                                ; bits 4..7 MUST be 0.
                                ; bits 0 and 1 MUST NOT both be 1.
                                ; if bit 3 is 1, bit 0 or bit 1 MUST be 1.
  rebuiltSize        varint     ; MUST equal outer ZIP uncompressedSize
  rebuiltCrc32       u32LE      ; MUST equal outer ZIP crc32
  rebuiltSha256      32 bytes   ; PRESENT iff (flags & 0x04) == 0;
                                ; MUST match Central Directory Extra Field 0x014E
  restorationCount   varint
  restorationEntry * restorationCount
  skeletonSize       varint     ; byte length of skeletonBytes;
                                ; (offset of skeletonBytes) + skeletonSize
                                ; MUST equal outer ZIP compressedSize
  skeletonBytes      skeletonSize bytes
```

Each `restorationEntry` has the following exact field order:

```
restorationEntry =
  skeletonOffset     varint     ; byte offset in the uncompressed skeleton
  [kind              u8]        ; OMITTED in NZP1 version 1 (implicitly kind 0);
                                ; version 2: 0 = stored part, 1 = Flate body
                                ; version 3: 0 = stored part, 1 = zlib-exact,
                                ;            2 = preflate
  partType           u8         ; 0..6 (§9.1.2.4)
  crc32              u32LE      ; kind 0 ZIP: inner member Central Directory CRC-32
                                ; kind 0 PDF: stream body CRC-32
                                ; kind 1 / kind 2: CRC-32 of spliced raw DEFLATE bytes
  method             u16LE      ; kind 0 ZIP: inner member method (e.g. 0 or 8)
                                ; kind 0 PDF: 0
                                ; kind 1 / kind 2: 8
  compressedSize     varint     ; exact byte count spliced at skeletonOffset
  uncompressedSize   varint     ; kind 0 ZIP: inner member uncompressed size
                                ; kind 0 PDF: equals compressedSize
                                ; kind 1 / kind 2: total inflated byte length
  nameLength         varint
  name               nameLength bytes (UTF-8)
  kindTrailer                   ; determined by (version, kind):

; When version == 1, or kind == 0:
kindTrailer = (empty)

; When version == 2 and kind == 1 (legacy FLATE_PACK):
kindTrailer =
  pieceCount         varint
  piece * pieceCount

; When version == 3 and kind == 1 (KIND_ZLIB_EXACT):
kindTrailer =
  presetId           u8         ; 0..17 (§9.1.2.7)
  pieceCount         varint
  piece * pieceCount

; When version == 3 and kind == 2 (KIND_PREFLATE):
kindTrailer =
  reconFlags         u8         ; 1 = inline reconBlob (normative)
                                ; 0 = 32-byte reconBlobId (reserved)
  reconPayload                  ; if reconFlags == 1:
                                ;   reconLength varint + reconBlob[reconLength]
                                ; if reconFlags == 0 (reserved):
                                ;   reconBlobId[32]
  pieceCount         varint
  piece * pieceCount

piece =
  pieceFlags         u8         ; 0 = solid-pack chunk ID, 1 = inline bytes
                                ; (other values MUST be rejected)
  piecePayload                  ; if pieceFlags == 0:
                                ;   sha256[32] (key in META-INF/PRUNE/FLATE.NZFP)
                                ; if pieceFlags == 1:
                                ;   inlineLength varint + inlineBytes[inlineLength]
```

**Normative `NZP1` constraints:**

1. Readers **MUST** reject unknown `NZP1` versions, mismatched
   `(version, matchMode)` pairs, any unknown `flags` bit (`(flags & ~0x0F) != 0`),
   or unknown `kind` / `pieceFlags` / `reconFlags` values.
2. **`reconBlobId` reservation:** In `NZP1` version 3 `kind = 2`, `reconFlags`
   value `0` (`reconBlobId`, 32 bytes) is **reserved** for future pack-stored
   reconstruction blobs. Writers **MUST NOT** emit `reconFlags = 0` in this
   revision; readers **MAY** reject any entry with `reconFlags = 0` as
   unsupported.
3. **PDF `/FlateDecode` (`/Fl`) wrapper rule (kinds 1 and 2):** A PDF Flate
   stream body is zlib-wrapped (`2-byte CMF/FLG header ‖ raw DEFLATE ‖ 4-byte
   Adler-32`). Writers keep the 2-byte zlib header and trailing 4-byte Adler-32
   in the skeleton and cut only the raw DEFLATE slice, so `skeletonOffset`,
   `compressedSize`, and `crc32` describe the raw DEFLATE bytes identically to a
   method-8 ZIP member. *(Informative: for PDF `font` streams, `neozip-prune`
   1.0.0 splits inflated font programs with FastCDC — `min = 256`, `avg = 1,024`,
   `max = 8,192` bytes, gear table seeded from `0x9e3779b9` — emitting sub-256B
   pieces inline with `pieceFlags = 1` and pieces `>= 256` bytes via
   `FLATE.NZFP` with `pieceFlags = 0`; non-font PDF streams and ZIP Deflate
   members use a single piece.)*
4. **CRX3 prefix rule:** When pruning a Chrome CRX3 container (`"Cr24"` magic),
   the CRX3 header prefix (`12 + uint32LE_at_offset_8` bytes) remains at offset
   `0` of the skeleton and inner ZIP member offsets are shifted accordingly.

##### 9.1.2.6 Skeleton encoding

Let `uncompressedSkeletonSize = rebuiltSize - sum(restorationEntry.compressedSize)`.
`uncompressedSkeletonSize` **MUST** be `>= 0`.

- **Raw (`(flags & 0x03) == 0`, `realMethod = 0`):** `skeletonBytes` is the raw
  uncompressed skeleton; `skeletonSize` **MUST** equal
  `uncompressedSkeletonSize`, and `FLAG_SKELETON_CHUNKED` (`0x08`) **MUST** be
  `0`.
- **Single-stream compressed (`(flags & 0x03) != 0` and `(flags & 0x08) == 0`):**
  `skeletonBytes` is a single Zstd frame (`realMethod = 93`) or raw DEFLATE
  stream (`realMethod = 8`) whose decompressed length **MUST** equal
  `uncompressedSkeletonSize`.
- **Chunked frames (`(flags & 0x08) != 0`, `FLAG_SKELETON_CHUNKED`):** Used for
  arbitrarily large skeletons so readers can stream with bounded memory
  *(reference writer uses `blockSize = 1,048,576` = 1 MiB whenever
  `uncompressedSkeletonSize > 1 MiB` and compression shrinks the skeleton)*.
  `skeletonBytes` has the layout:

```
chunkedSkeleton =
  blockSize          varint     ; MUST be >= 1
  frameCount         varint     ; MUST be >= 1 and MUST equal
                                ; ceil(uncompressedSkeletonSize / blockSize)
  frameLength        varint * frameCount
  frames             concatenation of frameCount independent zstd or raw-deflate frames
```

Each frame `i < frameCount - 1` **MUST** decompress to `blockSize` bytes; frame
`frameCount - 1` **MUST** decompress to
`uncompressedSkeletonSize - (frameCount - 1) * blockSize` bytes; and the encoded
table header size plus `sum(frameLength)` **MUST** equal `skeletonSize`. Readers
**MUST** decompress one frame at a time rather than buffering the entire
uncompressed skeleton when streaming.

##### 9.1.2.7 Zlib-exact presets (`kind = 1`) and Preflate (`kind = 2`)

- **Kind 1 (`KIND_ZLIB_EXACT`):** Re-encodes the concatenated inflated pieces to
  raw DEFLATE using **pako 2.2.0** `deflateRaw` (`windowBits = 15`,
  `strategy = 0` = `Z_DEFAULT_STRATEGY`) with `(level, memLevel)` selected by
  `presetId`:

  | `presetId` | `level` | `memLevel` | `presetId` | `level` | `memLevel` |
  | :---- | :---- | :---- | :---- | :---- | :---- |
  | `0` | `6` | `8` | `9` | `4` | `9` |
  | `1` | `6` | `9` | `10` | `7` | `8` |
  | `2` | `9` | `8` | `11` | `7` | `9` |
  | `3` | `9` | `9` | `12` | `8` | `8` |
  | `4` | `1` | `8` *(also legacy v2 `0x03`)* | `13` | `8` | `9` |
  | `5` | `1` | `9` | `14` | `3` | `8` |
  | `6` | `5` | `8` | `15` | `3` | `9` |
  | `7` | `5` | `9` | `16` | `2` | `8` |
  | `8` | `4` | `8` | `17` | `2` | `9` |

  Readers **MUST** reject `presetId > 17`. Because distinct DEFLATE encoders
  (such as zlib-ng or hardware-accelerated zlib) produce different bitstreams at
  identical `(level, memLevel)` parameters, implementations **MUST** use a
  pako-2.2.0 / classic-zlib bit-compatible encoder and **MUST** verify the
  re-encoded length (`compressedSize`) and `crc32` on every rebuild.

- **Kind 2 (`KIND_PREFLATE`):** Re-encodes the concatenated inflated pieces
  together with `reconBlob` using the `preflate-rs` (`zthaw-preflate` `0.7.6`)
  whole-stream DEFLATE reconstruction format
  (`recreate_whole_deflate_stream`). Writers **MUST** round-trip verify that
  re-encoding reproduces the exact original raw DEFLATE bytes before emitting a
  `kind = 2` entry.

##### 9.1.2.8 Solid pack layout (`META-INF/PRUNE/FLATE.NZFP`)

`META-INF/PRUNE/FLATE.NZFP` **MUST** be stored in the outer ZIP with compression
method **`0` (Store)**.

```
; NZFP version 2 (normative — written for matchMode 0x04):
NZFP_v2 =
  magic              4 bytes    ; ASCII "NZFP" (4E 5A 46 50)
  version            u8         ; 2
  flags              u8         ; bit 0 (0x01): blocks use zstd when compressedLen < uncompressedLen
                                ; bits 1..7 MUST be 0
  blockCount         varint
  blocks             blockCount * (
    uncompressedLen  varint     ; reference target: <= 8 MiB (8,388,608) per block
    compressedLen    varint
  )
  chunkCount         varint
  index              chunkCount * (
    sha256           32 bytes   ; SHA-256 of the inflated chunk
    length           varint     ; inflated byte length of the chunk
    blockIndex       varint     ; 0-based index into blocks[]
    offsetInBlock    varint     ; byte offset within decompressed blocks[blockIndex]
  )
  payload            remaining bytes ; MUST equal sum(compressedLen); concatenation of blocks

; NZFP version 1 (legacy read-only — matchMode 0x03):
NZFP_v1 =
  magic              4 bytes    ; ASCII "NZFP" (4E 5A 46 50)
  version            u8         ; 1
  flags              u8         ; bit 0 (0x01): payload is zstd-compressed (bits 1..7 MUST be 0)
  chunkCount         varint
  index              chunkCount * (
    sha256           32 bytes
    length           varint
  )
  payloadSize        varint
  payload            payloadSize bytes ; no trailing bytes permitted;
                                       ; decompressed length MUST equal sum(length)
```

In `NZFP` version 2:

1. Writers **SHOULD** group chunks by content class (XML/text, fonts, media,
   other) before cutting solid blocks *(reference writer uses up to 8 MiB per
   block at Zstd level 10)*. When Zstd does not shrink a block
   (`zstdFrame.length >= uncompressedLen`) or when `(flags & 0x01) == 0`,
   writers **MUST** store the raw uncompressed block bytes so that
   `compressedLen == uncompressedLen`.
2. To decode block `b`: if `uncompressedLen == 0`, `compressedLen` **MUST** be
   `0` and the block is empty; if `(flags & 0x01) == 0` or
   `compressedLen == uncompressedLen`, the block bytes are already uncompressed;
   otherwise the reader Zstd-decompresses the `compressedLen`-byte slice and
   **MUST** verify that the result is `uncompressedLen` bytes.
3. For every chunk record, `blockIndex < blockCount` and
   `offsetInBlock + length <= blocks[blockIndex].uncompressedLen` **MUST** hold.

##### 9.1.2.9 Prune manifest schema (`META-INF/PRUNE.NZIP`)

`META-INF/PRUNE.NZIP` is a UTF-8 JSON object compressed with method `0`, `8`, or
`93` (§9.1.1). Readers **MUST** ignore unknown JSON properties for forward
compatibility.

| Field | Type | Presence | Requirements |
| :---- | :---- | :---- | :---- |
| `format` | string | **REQUIRED** | `"neozip-prune"` |
| `version` | integer | **REQUIRED** | `1` (`PART_CRC32`), `2` (legacy `FLATE_PACK`), or `3` (`UNPACKED_SOLID`) |
| `tool` | string | **REQUIRED** | Non-empty writer identifier (e.g. `"neozip-prune 1.0.0"`) |
| `createdAt` | string | **REQUIRED** | ISO-8601 UTC timestamp |
| `method` | integer | **REQUIRED** | `208` |
| `matchMode` | integer | **REQUIRED** | `1` when `version == 1`; `3` when `version == 2`; `4` when `version == 3` |
| `hash` | string | OPTIONAL | `"sha256"` when per-entry SHA-256 digests were recorded; omitted otherwise |
| `prunedItems` | array | **REQUIRED** | Array of `PrunedDataItem` objects (the Pruned Data Table; empty when only solid-unpacked cuts exist) |
| `flatePack` | object | CONDITIONAL | **REQUIRED** when `version` is `2` or `3`; **MUST** be omitted when `version` is `1` |
| `entries` | array | **REQUIRED** | Array of `ManifestEntry` objects describing content entries |

- **`PrunedDataItem` object:**
  - `type` (string, REQUIRED): one of `"font"`, `"image"`, `"style"`, `"theme"`,
    `"metadata"`, `"structure"`, `"content"`.
  - `crc32` (uint32 number, REQUIRED): part match-key CRC-32.
  - `storeName` (string, REQUIRED): `"META-INF/PRUNE/ITEMS/<TYPE>-<CRC32>.PRN"`
    (**MUST** start with `"META-INF/PRUNE/ITEMS/"`).
  - `method` (integer, REQUIRED): original inner member method (`0` for PDF).
  - `compressedSize` (integer, REQUIRED): stored byte size of the `.PRN` item.
  - `uncompressedSize` (integer, REQUIRED): inner member uncompressed size
    (equals `compressedSize` for PDF).
  - `refCount` (integer, REQUIRED): number of restored occurrences across
    archive entries.

- **`flatePack` (`FlatePackInfo`) object:**
  - `storeName` (string, REQUIRED): **MUST** be `"META-INF/PRUNE/FLATE.NZFP"`.
  - `method` (integer, REQUIRED): `0`.
  - `compressedSize` (integer, REQUIRED): byte size of `FLATE.NZFP` in the
    archive.
  - `uncompressedSize` (integer, REQUIRED): sum of unique inflated chunk bytes
    in `FLATE.NZFP`.
  - `chunks` (integer, REQUIRED): unique chunk count (`>= 1`).

- **`ManifestEntry` object:**
  - `name` (string, REQUIRED): content entry path.
  - `size` (integer, REQUIRED): original (rebuilt) byte size.
  - `sha256` (string, OPTIONAL): 64-character lowercase hex SHA-256 digest when
    `hash == "sha256"`.
  - `mode` (string, REQUIRED): `"parts"` (method `208`) or `"plain"` (method
    `0` / `8` / `93`).
  - `storedSize` (integer, REQUIRED): compressed payload size of this entry in
    the archive.
  - `reason` (string, OPTIONAL, `"plain"` entries): diagnostic reason why the
    input was stored plain (e.g. `"no shared parts"`, `"not a ZIP or PDF file"`,
    `"PDF pruning is off"`, `"encrypted PDF"`).
  - `stats` (object, OPTIONAL, `"parts"` entries):
    `{ "container": "zip" | "pdf", "parts": int, "duplicateParts": int, "duplicateBytes": int, "keptDuplicates": int }`.
  - `restoredParts` (array, OPTIONAL, `"parts"` entries): inspection summary of
    `restorationEntry` rows (`name`, `type`, `crc32`, `skeletonOffset`,
    `compressedSize`, `uncompressedSize`, `method`, plus for v3 entries `kind`,
    optional `presetId`, `flatePieces` count and `reconBytes`, the byte length of
    the `reconBlob`; writers **SHOULD** omit the raw `reconBlob` bytes, because
    the `NZP1` entry already holds them).

##### 9.1.2.10 Extraction and verification procedure

To extract a method **208** entry, a reader **MUST**:

1. **Validate outer headers and `NZP1` metadata:** Read `0x034E` (and optional
   `0x014E`) from the Central Directory Extra Field. Parse the `NZP1` header and
   verify that:
   - `realMethod` matches the `NZP1` `flags` codec;
   - `rebuiltSize` equals the outer ZIP `uncompressedSize`;
   - `rebuiltCrc32` equals the outer ZIP `crc32`;
   - `(offset of skeletonBytes) + skeletonSize` equals the outer ZIP
     `compressedSize`; and
   - Central Directory `0x014E` is present **if and only if** `rebuiltSha256` is
     present, with identical 32-byte digests.
2. **Order and validate splice offsets:** Sort `restorationEntry` records by
   `skeletonOffset` ascending (preserving table order for ties) and verify that
   every `skeletonOffset <= uncompressedSkeletonSize`.
3. **Stream the skeleton:** Decode `skeletonBytes` using `realMethod` (one frame
   at a time when `FLAG_SKELETON_CHUNKED` is set), copying skeleton bytes up to
   each `skeletonOffset`.
4. **Splice `kind = 0` (whole stored part):** Locate
   `META-INF/PRUNE/ITEMS/<TYPE>-<CRC32>.PRN` (applying §1.3 case-insensitive
   matching, or `manifest.prunedItems` when open). Verify that the item entry
   uses method `209`, carries Central Directory `0x034E` with `realMethod == 0`,
   and has `compressedSize` equal to `restorationEntry.compressedSize`; splice
   its `compressedSize` bytes into the output stream.
5. **Splice `kind = 1` or `kind = 2` (solid-unpacked Deflate/Flate):** Locate
   `META-INF/PRUNE/FLATE.NZFP` and verify its outer ZIP method is `0` (Store).
   Resolve each `piece` (looking up 32-byte SHA-256 chunk IDs in `FLATE.NZFP`
   and verifying SHA-256 / bounds, or reading inline bytes) and verify the
   concatenated inflated length equals `restorationEntry.uncompressedSize`.
   Re-encode the inflated bytes with the recorded `presetId` (`kind = 1`, or
   preset `4` for legacy `NZP1` version 2 `kind = 1`) or `reconBlob`
   (`kind = 2`). Verify that the re-encoded raw DEFLATE byte length equals
   `restorationEntry.compressedSize` and its CRC-32 equals
   `restorationEntry.crc32`, then splice those bytes into the output stream.
6. **Finish and verify whole-file integrity:** Emit any remaining skeleton bytes
   after the final splice and verify that the total skeleton bytes consumed
   equal `uncompressedSkeletonSize`. Verify that the rebuilt output byte length
   equals `rebuiltSize`, its CRC-32 equals `rebuiltCrc32` (and outer ZIP
   `crc32`), and — when `rebuiltSha256` / `0x014E` is present — its SHA-256
   equals `rebuiltSha256`.
7. **Hard-fail on mismatch:** Any format, missing-sidecar, size, CRC-32, or
   SHA-256 failure **MUST** fail extraction of the entry and **MUST NOT** return
   partial or unverified bytes as the reconstructed file.

### 9.2 Encryption

| Method | Role | Wire identification | Notes |
| :---- | :---- | :---- | :---- |
| None | Default for many workflows | Bit 0 clear | Allowed; common for AI-readable packages |
| NeoEncrypt (AES-256) | NeoZip **default** AES for confidential archives | Bit 0 set + **real compression method** (0 / 8 / 93) + Extra Field **`0x024E`** | Ciphertext framing identical to WinZip AES-256 (§9.2.1); headers do **not** use method 99 or `0x9901`. Stock Info-ZIP cannot extract it |
| WinZip AES-256 | Interop | Bit 0 set + **method 99** + Extra Field **`0x9901`** | Industry AE-1 / AE-2 encoding (§9.2.2) |
| Traditional PKWARE (ZipCrypto) | Legacy only | Bit 0 set, no `0x024E`, method ≠ 99 | Weak by modern standards (§9.2.3) |

General rules:

1. Encryption is per entry. Every encrypted entry **MUST** set general-purpose
   bit 0 in both the local and central headers.
2. Compression is applied **before** encryption; the encrypted payload is the
   compressed stream.
3. `META-INF/**` entries **MUST NOT** be encrypted (§1.1).
4. When a writer encrypts content with a password, it **MUST** encrypt every
   content entry it was asked to protect, including empty ones (a zero-length
   entry still carries the encryption header and authentication code).
5. Readers **MUST** select the decryption form from the wire, in this order:
   Extra Field `0x024E` present → NeoEncrypt (§9.2.1); method 99 with `0x9901` →
   WinZip AES (§9.2.2); otherwise bit 0 → traditional PKWARE (§9.2.3). An entry
   with bit 6 (strong encryption) set or with Extra Field `0x0017` uses PKWARE
   Strong Encryption, which NeoZip does not support; readers **MUST** report it
   as unsupported.
6. A reader that cannot decrypt an entry **MUST** report an error for that entry
   and **MUST NOT** emit ciphertext as if it were plaintext.

#### 9.2.1 NeoEncrypt (default NeoZip AES-256)

NeoEncrypt keeps the entry's **real** compression method in the headers and
marks encryption with Extra Field `0x024E`. Product defaults that emit NeoZip
AES-256 **MUST** use this form.

**Headers (local and central):**

| Field | Value |
| :---- | :---- |
| General-purpose bit 0 | 1 |
| Compression method | Real method of the compressed stream: 0, 8, or 93 |
| CRC-32 | CRC-32 of the **uncompressed plaintext** (never 0 unless the plaintext CRC is 0) |
| Uncompressed size | Plaintext length |
| Compressed size | `16 + 2 + C + 10` = `C + 28`, where `C` is the compressed-stream length |
| Version needed to extract | Per §9.1 for the real method (Zip64 → at least 45) |
| Extra Field `0x024E` | **MUST** be present in **both** the local and central extra fields |

**Extra Field `0x024E`** (15 bytes total):

```
Offset  Size  Field            Value
0       2     Header ID        0x024E   (uint16 LE; bytes 4E 02)
2       2     Data Size        0x000B   (uint16 LE; 11)
4       4     magic            4E 45 5A 00   ("NEZ\0")
8       1     payloadVersion   0x01
9       2     algorithm        0x0001   (uint16 LE; AES-256 v1)
11      2     flags            0x0000   (uint16 LE; reserved, MUST be 0 on write)
13      2     reserved         0x0000   (uint16 LE; MUST be 0 on write)
```

Readers **MUST** require the magic, **MUST** reject (as unsupported) an entry
whose `payloadVersion` or `algorithm` they do not implement, **MUST** ignore
`flags` and `reserved` bits in payload version 1, and **MUST** ignore any bytes
beyond offset 15 within `Data Size`. Writers **MUST NOT** place both `0x024E`
and `0x9901` on one entry.

**Payload (file data):**

```
salt[16] ‖ passwordVerifier[2] ‖ ciphertext[C] ‖ authCode[10]
```

**Key derivation:** `DK = PBKDF2-HMAC-SHA1(P, salt, 1000 iterations, 66 bytes)`,
where `P` is the password encoded as UTF-8 and `salt` is 16 bytes from a
cryptographically secure random source, fresh for every entry.

- `aesKey = DK[0..31]` (32 bytes)
- `hmacKey = DK[32..63]` (32 bytes)
- `passwordVerifier = DK[64..65]` (2 bytes)

**Cipher:** AES-256 in CTR mode over the compressed stream. The 16-byte counter
block starts as the little-endian 128-bit integer **1**
(`01 00 00 … 00`) and is incremented as a little-endian integer after each
16-byte keystream block (the WinZip AES convention). The final block may be
partial.

**Authentication:** `authCode = first 10 bytes of HMAC-SHA1(hmacKey, ciphertext)`
— over the ciphertext only (not the salt or verifier).

**Reader order:** compare `passwordVerifier` (mismatch → wrong password); verify
`authCode` before releasing any plaintext (mismatch → integrity error, constant-
time comparison **SHOULD** be used); decrypt; decompress with the real method;
then apply §7.5 (size, then `0x014E` or CRC-32).

The payload is byte-for-byte the WinZip AES-256 payload (§9.2.2), so only the
headers differ. Generic tools that assume ZipCrypto for "encrypted +
deflate/zstd" will not extract NeoEncrypt entries correctly — use a NeoZip-aware
reader.

#### 9.2.2 WinZip AES (recognized; different encryption codes)

WinZip AE-x is a separate on-wire profile (PKWARE method **99** + Extra Field
**`0x9901`**):

1. LO/CEN compression method is **99**; the real method lives inside `0x9901`.
2. Extra Field **`0x9901`**, in **both** local and central headers (11 bytes
   total):

```
Offset  Size  Field                  Value
0       2     Header ID              0x9901   (uint16 LE)
2       2     Data Size              0x0007   (uint16 LE)
4       2     vendorVersion          0x0001 = AE-1, 0x0002 = AE-2 (uint16 LE)
6       2     vendorId               41 45    ("AE")
8       1     strength               0x01 = AES-128, 0x02 = AES-192, 0x03 = AES-256
9       2     actualMethod           real compression method (uint16 LE)
```

3. Payload: `salt ‖ passwordVerifier[2] ‖ ciphertext ‖ authCode[10]`; for
   strength 3 this is exactly the NeoEncrypt payload (§9.2.1). Salt length is
   8 / 12 / 16 bytes for strength 1 / 2 / 3.
4. AE-1: the header CRC-32 is the plaintext CRC-32 and is verified per §7.5.
   AE-2: the header CRC-32 is 0 and **MUST NOT** be checked; `authCode` (and
   `0x014E`, when present) provide integrity.
5. Version needed to extract: at least 51 (§9.1).

Reference-implementation support (informative): only **AES-256 (strength 3)**
is implemented. Writers produce **AE-1** with `actualMethod` 0, 8, or 93;
readers accept AE-1 and AE-2. Readers that do not implement a strength **MUST**
report "unsupported AES strength", not a password error. Writers that need
third-party WinZip-compatible tools to read an entry **SHOULD** use
`actualMethod` 0 or 8.

| | NeoEncrypt (NeoZip default) | WinZip AES (interop) |
| :---- | :---- | :---- |
| Compression method in LO/CEN | Real method (**0**, **8**, **93**) | **99** |
| Extra Field ID | **`0x024E`** | **`0x9901`** |
| Header CRC-32 | Plaintext CRC-32 | Plaintext (AE-1) or 0 (AE-2) |
| Payload | WinZip AES-256 framing | Same (for AES-256) |
| Default product AES write | **Yes** | No (explicit interop write only) |
| NeoZip-aware extract | **Yes** | **Yes** |

Readers that support both **MUST** discriminate on Extra Field ID / method 99
(§9.2 rule 5), not on "encrypted + password" alone.

When `manifest.json` is written for a confidential package, writers **MAY** add
an informative encryption summary (§4.2 `features`), e.g. NeoEncrypt, WinZip
AES, ZipCrypto, or `"hybrid-recipient"` when §9.3 applies.

#### 9.2.3 Traditional PKWARE encryption (ZipCrypto)

Traditional PKWARE encryption (APPNOTE §6.1) is legacy. Writers **MAY** use it
only when the caller explicitly asks for maximum legacy compatibility and
**SHOULD** warn that it is weak.

1. Bit 0 set; compression method is the real method; no `0x024E` / `0x9901`.
2. Payload: 12-byte encryption header followed by the encrypted compressed
   stream; compressed size = `12 + C`.
3. The last header byte is the password check byte: the high byte of the CRC-32,
   or, when bit 3 (data descriptor) is set, the high byte of the DOS time field
   (`(dosTime >> 8) & 0xFF`). Readers **MUST** accept either per bit 3.
4. Version needed to extract: at least 20 (§9.1).
5. Readers **MUST** apply §7.5 after decryption; the check byte alone does not
   prove a correct password.

### 9.3 Recipient / hybrid encryption (`META-INF/ACCESS.NZIP`)

Optional **recipient access control** (**+Access**, §11) binds content decryption to holders of specific **secp256k1** or **X25519** private keys (resolved from Token Service email identities, ENS names, Ethereum addresses, or Lit PKPs). The on-wire format uses a **hybrid** design: a single high-entropy inner symmetric password encrypts content entries via NeoEncrypt or WinZip AES (§9.2), and that password is wrapped independently per recipient with **ECIES** (`ecies-secp256k1-aes256gcm` or `ecies-x25519-aes256gcm`) inside an unencrypted public sidecar at **`META-INF/ACCESS.NZIP`**.

This section is normative for NeoZip-aware implementations that **read or write** `META-INF/ACCESS.NZIP`. Base ZIP/integrity readers **MAY** omit recipient decryption support; access-aware tools implement the full wrap/unwrap pipeline without requiring `META-INF/manifest.json`.

#### 9.3.1 Write rules (when `ACCESS.NZIP` is present)

1. **Canonical path and discovery.** Writers **MUST** emit the entry path exactly as `META-INF/ACCESS.NZIP`. Readers **MUST** locate `META-INF/ACCESS.NZIP` using ASCII case-insensitive comparison and reject archives containing multiple case variants of `META-INF/ACCESS.NZIP` per §1.3.
2. **Compression method (`Store` required on write).** Although §9.1.1 permits `0` / `8` / `93` for general metadata entries, writers **MUST** write `META-INF/ACCESS.NZIP` with compression method **Store (`0`)** so any ZIP reader or inspection tool can read the access envelope directly without decompression. Readers **MUST** still honor the compression method (`0`, `8`, or `93`) recorded in the central directory (§9.1.1).
3. **Unencrypted sidecar.** `META-INF/ACCESS.NZIP` **MUST** be written **unencrypted** (general-purpose bit flag 0 clear; neither `0x024E` NeoEncrypt nor `0x9901` WinZip AES applied) and **MUST NOT** be encrypted under the inner content password. Generic ZIP listers and recipient-aware tools **MUST** be able to read `ACCESS.NZIP` prior to key unwrapping.
4. **Payload format.** The entry payload **MUST** be valid UTF-8 JSON conforming to §9.3.4 and §9.3.5.

#### 9.3.2 Hybrid model

1. **Inner layer (symmetric ZIP entry encryption):** Generate a fresh cryptographically random secret per archive (reference practice: 32 random bytes encoded as a 64-character lowercase hexadecimal ASCII string). Pass that string as the ZIP password to encrypt all non-`META-INF/` content entries using **NeoEncrypt** (`0x024E`, §9.2.1, recorded as `"neo-aes256"`) by default, or optionally **WinZip AES** (`0x9901` / method `99`, §9.2.2, recorded as `"aes-256-winzip"`). Content entries are compressed before encryption per §9.2.
2. **Outer layer (asymmetric per-recipient key wrap):** Convert the inner password string to its **UTF-8 byte sequence** (64 bytes for a 64-character hex password) and wrap those bytes independently for each recipient using **`ecies-secp256k1-aes256gcm`** (§9.3.3.1) or **`ecies-x25519-aes256gcm`** (§9.3.3.2), matching the curve of the recipient's `publicKeyHex`.
3. **Sidecar:** Serialize the recipient wrap records and inner encryption descriptor as UTF-8 JSON and write **`META-INF/ACCESS.NZIP`** per §9.3.1 (method `0` Store, unencrypted).

```
Inner password (UTF-8) ──► NeoEncrypt (0x024E) / WinZip AES (0x9901) ──► encrypted content entries
          │
          └──► ECIES wrap per recipient (secp256k1 or X25519) ──► META-INF/ACCESS.NZIP (Store, unencrypted)
```

#### 9.3.3 Outer wrap algorithms

Two outer key-wrapping algorithms are normative in `ACCESS.NZIP` version `"1.0"`. Both wrap the **UTF-8 bytes of the inner password string** (`plaintext`) with **AES-256-GCM** using:

- A fresh cryptographically random **12-byte IV** (`nonce`) generated per recipient entry;
- **Empty additional authenticated data (AAD)** (zero bytes);
- A **16-byte GCM authentication tag** (`authTag`); and
- `wrappedKey` encoded as standard **Base64** (RFC 4648 §4) over the concatenation:

```
wrappedKey = Base64( IV (12 bytes) ‖ authTag (16 bytes) ‖ ciphertext (len(plaintext) bytes) )
```

##### 9.3.3.1 `ecies-secp256k1-aes256gcm`

Used for recipients with 65-byte uncompressed secp256k1 public keys (`ens`, `address`, `lit-pkp`, and secp256k1 `did`):

1. **Recipient public key (`publicKeyHex`):** Uncompressed secp256k1 point `0x04 ‖ X (32 bytes) ‖ Y (32 bytes)` (65 bytes = 130 hex characters). Writers **MUST** emit 130 hex characters without a `0x` prefix (`04…`); readers **SHOULD** strip an optional leading `0x` before decoding.
2. **Ephemeral key pair:** Generate a fresh random secp256k1 private scalar `d_e` and compute its uncompressed public point `Q_e = 0x04 ‖ X_e (32) ‖ Y_e (32)`. Record `Q_e` in `ephemeralPublicKey` as 130 lowercase hex characters (no `0x` prefix).
3. **ECDH shared secret (`IKM`):** Compute the **uncompressed** shared elliptic-curve point `P = d_e × Q_r` encoded as 65 bytes `0x04 ‖ X_s (32 bytes) ‖ Y_s (32 bytes)`, and drop the leading `0x04` format byte so the HKDF input keying material is the **64-byte coordinate concatenation**:
   - `IKM = X_s ‖ Y_s` (64 bytes; **not** 32-byte X-only ECDH).
4. **HKDF-SHA256 wrapping key derivation (RFC 5869):**
   - Hash: `SHA-256`
   - `IKM`: `X_s ‖ Y_s` (64 bytes)
   - `salt`: absent / empty (defaults to 32 `0x00` bytes per RFC 5869 §2.2)
   - `info`: ASCII / UTF-8 string **`"neozipkit-pro/ecies/v1"`** (22 bytes)
   - Output length `L`: `32` bytes → `wrappingKey`
5. **Encrypt / unwrap:** Encrypt `plaintext` under `AES-256-GCM(wrappingKey, iv, aad = "")` and encode `wrappedKey` as above. To unwrap with recipient private scalar `d_r`, decode `Q_e` from `ephemeralPublicKey`, compute uncompressed `P = d_r × Q_e`, set `IKM = X_s ‖ Y_s` (64 bytes), derive the identical `wrappingKey` via HKDF-SHA256, split `Base64Decode(wrappedKey)` into `IV = [0..12]`, `authTag = [12..28]`, `ciphertext = [28..]`, and verify/decrypt with AES-256-GCM.

##### 9.3.3.2 `ecies-x25519-aes256gcm`

Used for recipients with 32-byte X25519 public keys (`zipstamp` Token Service email identities, or any X25519 recipient key):

1. **Recipient public key (`publicKeyHex`):** Raw 32-byte X25519 public key per RFC 7748 (64 hex characters). Writers **MUST** emit 64 hex characters without a `0x` prefix; readers **SHOULD** strip an optional leading `0x`. *(Note: When a key directory such as Token Service `GET /crypto/public` returns an ASN.1 DER `SubjectPublicKeyInfo` structure for OID `1.3.101.110` — 44 bytes beginning with the 12-byte SPKI header `302a300506032b656e032100` — writers **MUST** extract the trailing 32 raw key bytes `[12..44]` for `publicKeyHex`.)*
2. **Ephemeral key pair:** Generate a fresh random 32-byte X25519 private key `k_e` and compute `Q_e = X25519(k_e, 9)` (32 bytes). Record `Q_e` in `ephemeralPublicKey` as 64 lowercase hex characters (no `0x` prefix).
3. **X25519 shared secret (`IKM`):** Compute **`IKM = X25519(k_e, Q_r)`** (32 bytes per RFC 7748, rejecting low-order all-zero outputs).
4. **HKDF-SHA256 wrapping key derivation (RFC 5869):**
   - Hash: `SHA-256`
   - `IKM`: 32-byte X25519 shared secret
   - `salt`: absent / empty (defaults to 32 `0x00` bytes per RFC 5869 §2.2)
   - `info`: ASCII / UTF-8 string **`"neozipkit-pro/ecies-x25519/v1"`** (29 bytes)
   - Output length `L`: `32` bytes → `wrappingKey`
5. **Encrypt / unwrap:** Encrypt `plaintext` under `AES-256-GCM(wrappingKey, iv, aad = "")` and encode `wrappedKey` as `Base64(IV ‖ authTag ‖ ciphertext)`. To unwrap with recipient 32-byte X25519 private key `k_r`, decode `Q_e` from `ephemeralPublicKey`, compute `IKM = X25519(k_r, Q_e)` (32 bytes), derive `wrappingKey` via HKDF-SHA256 with `info = "neozipkit-pro/ecies-x25519/v1"`, and verify/decrypt `wrappedKey` with AES-256-GCM.

#### 9.3.4 `ACCESS.NZIP` logical schema

Top-level fields of the `META-INF/ACCESS.NZIP` UTF-8 JSON object:

| Field | JSON type | Requirement | Purpose |
| :---- | :---- | :---- | :---- |
| `version` | `string` | **REQUIRED** | Envelope format version. Writers for this specification **MUST** emit `"1.0"`. |
| `scheme` | `string` | **REQUIRED** | Homogeneous recipient resolution/wrap scheme: `"zipstamp-hybrid"` \| `"ens-hybrid"` \| `"address-hybrid"` \| `"lit-protocol"` \| `"did-hybrid"` (*`"did-hybrid"` reserved*). Derived from `recipients[0].identityType`: `"lit-pkp"` maps to `"lit-protocol"`; all other types map to `"<identityType>-hybrid"`. |
| `recipients` | `array` | **REQUIRED** | Non-empty array of per-recipient key-wrap objects (§9.3.5). |
| `encryption` | `object` | **REQUIRED** on write | Describes inner entry encryption: `{ "method": "neo-aes256" \| "aes-256-winzip", "note"?: string }`, where `"neo-aes256"` indicates NeoEncrypt (`0x024E`, §9.2.1) and `"aes-256-winzip"` indicates WinZip AES (`0x9901`, §9.2.2). |
| `created` | `string` | **SHOULD** on write; optional on read | ISO-8601 UTC creation timestamp (e.g. `"2026-12-21T19:30:00.000Z"`). |
| `proVersion` | `string` | Optional | Informative version string of the writer library or product. Readers **MUST NOT** depend on specific values. |

When `META-INF/manifest.json` is present for an access-controlled archive, writers **SHOULD** include `"access-controlled"` (and/or `"recipient-encrypted"`) in `profiles`.

#### 9.3.5 Each `recipients[]` entry

Each element of `recipients[]` in `META-INF/ACCESS.NZIP` is a JSON object with the following fields:

| Field | JSON type | Requirement | Purpose |
| :---- | :---- | :---- | :---- |
| `identity` | `string` | **REQUIRED** | Original recipient identifier: trimmed lowercase email (`zipstamp`), ENS name (`*.eth`), `0x` + 40-hex address (`address`), `pkp:0x` + 40-hex (`lit-pkp`), or DID URI (*reserved* `did`). |
| `identityType` | `string` | **REQUIRED** | `"zipstamp"` \| `"ens"` \| `"address"` \| `"lit-pkp"` \| `"did"` (*`"did"` reserved*). Readers **MUST** reject unknown `identityType` values in version `"1.0"`. |
| `resolvedAddress` | `string` | **REQUIRED** on write; optional on read | Checksummed `0x`-prefixed Ethereum address for `ens`, `address`, and `lit-pkp`; user's EVM address or empty string `""` for `zipstamp` when no EVM address is associated. |
| `publicKeyHex` | `string` | **REQUIRED** | Recipient encryption public key in hex (no `0x` prefix): **130 hex chars** (`04…`, 65 bytes uncompressed secp256k1) when `keyAlgorithm` is `"ecies-secp256k1-aes256gcm"`, or **64 hex chars** (32 bytes raw X25519) when `keyAlgorithm` is `"ecies-x25519-aes256gcm"`. |
| `wrappedKey` | `string` | **REQUIRED** | Base64 `IV (12) ‖ authTag (16) ‖ ciphertext` payload (§9.3.3). |
| `ephemeralPublicKey` | `string` | **REQUIRED** | Sender ephemeral public key in hex (no `0x` prefix): **130 hex chars** (uncompressed secp256k1) or **64 hex chars** (raw X25519), matching `keyAlgorithm`. |
| `keyAlgorithm` | `string` | **REQUIRED** | `"ecies-secp256k1-aes256gcm"` \| `"ecies-x25519-aes256gcm"` (§9.3.3). |

**Homogeneity:** In `ACCESS.NZIP` `version: "1.0"`, all entries in `recipients[]` **MUST** share the same `identityType` (mixing, for example, `zipstamp` or `lit-pkp` with `ens` in a single archive is not permitted).

**Multiple recipients:** Every entry in `recipients[]` wraps the **same** inner password string. Any listed recipient whose private key matches their `publicKeyHex` can unwrap the inner password and decrypt all content entries.

#### 9.3.6 Identity resolution (informative)

Identity resolution occurs on the writer side prior to encryption; the on-wire format only requires a verified `(identity, identityType, resolvedAddress, publicKeyHex)` tuple per recipient:

| `identityType` | `scheme` | Identity string | Curve / `keyAlgorithm` | Resolution notes |
| :---- | :---- | :---- | :---- | :---- |
| `zipstamp` | `zipstamp-hybrid` | Lowercase email (`user@domain`) | X25519 / `ecies-x25519-aes256gcm` | Query Token Service `GET /crypto/public?email=<email>`, decode base64 44-byte X25519 SPKI DER (`x25519PublicKey`), extract trailing 32-byte raw key as 64-hex `publicKeyHex`; set `resolvedAddress` to `evmAddress` or `""`. |
| `ens` | `ens-hybrid` | `*.eth` | secp256k1 / `ecies-secp256k1-aes256gcm` | Resolve ENS address and read ENS text record **`io.neozip.pubkey`** containing a 65-byte uncompressed secp256k1 public key (`04…`, 130 hex chars). |
| `address` | `address-hybrid` | `0x` + 40 hex | secp256k1 / `ecies-secp256k1-aes256gcm` | An Ethereum address alone does not reveal its public key on-chain; the caller **MUST** supply the recipient's 65-byte uncompressed secp256k1 `publicKeyHex` out of band. |
| `lit-pkp` | `lit-protocol` | `pkp:0x` + 40 hex | secp256k1 / `ecies-secp256k1-aes256gcm` | Standard local ECIES wrap to the PKP's caller-supplied 65-byte uncompressed secp256k1 `publicKeyHex`. Lit **Access Control Conditions (ACCs)** and distributed threshold decryption without possession of the unwrap private key are **out of scope** for this profile. |
| `did` | `did-hybrid` | DID URI (`did:…`) | *Reserved* | Reserved identifier in `version: "1.0"`; reference libraries do not ship a built-in DID resolver (callers supplying pre-resolved DID keys must specify the matching `keyAlgorithm`). |

#### 9.3.7 Decrypt flow (informative)

1. Locate `META-INF/ACCESS.NZIP` via ASCII case-insensitive reserved-meta lookup (§1.3), read the unencrypted entry bytes, and parse UTF-8 JSON (§9.3.4).
2. Obtain the recipient's 32-byte private key out of band (for example, an X25519 identity private key unwrapped locally using the user's wallet key from the connection store, or a secp256k1 private key). Derive the corresponding candidate public key(s) — 65-byte uncompressed secp256k1 (`130` hex chars) and/or 32-byte raw X25519 (`64` hex chars) — and compare case-insensitively (ignoring any leading `0x`) against `recipients[].publicKeyHex`.
3. If no entry in `recipients[]` matches, fail with an explicit recipient-mismatch error.
4. Unwrap `match.wrappedKey` with `match.ephemeralPublicKey` using the algorithm named in `match.keyAlgorithm` (`ecies-x25519-aes256gcm` or `ecies-secp256k1-aes256gcm`, §9.3.3) to recover the UTF-8 inner password string; fail explicitly if GCM tag verification fails.
5. Supply the recovered inner password string to the NeoZip reader to decrypt content entries per §9.2 (`neo-aes256` or `aes-256-winzip`).

#### 9.3.8 Privacy note

`META-INF/ACCESS.NZIP` is **not** confidential: anyone holding the archive can inspect `scheme`, `created`, `proVersion`, and every recipient's `identity` (including email addresses for `zipstamp`, ENS names, and Ethereum/PKP addresses), `resolvedAddress`, `publicKeyHex`, `ephemeralPublicKey`, `keyAlgorithm`, and `wrappedKey` ciphertext. While `wrappedKey` reveals nothing about the inner symmetric password without a matching recipient private key, the cleartext sidecar intentionally exposes **who** is authorized to decrypt the archive.

### 9.4 Zip64

NeoZip uses PKWARE Zip64 format extensions, version 1 (APPNOTE §4.3.14–§4.3.15,
§4.5.3), with these profile rules.

**When to use Zip64.** A writer **MUST** use Zip64 for every value that does not
fit its classic field:

- an entry's uncompressed size, compressed size, or local-header offset is
  ≥ `0xFFFFFFFF`;
- the number of entries is > `0xFFFF` (65,535);
- the central directory size or offset is ≥ `0xFFFFFFFF`.

A writer **MAY** force Zip64 records for an archive that does not need them.

**Extra Field `0x0001`.**

- *Local header:* when Zip64 is used for an entry's sizes, both 32-bit size
  fields **MUST** be `0xFFFFFFFF` and `0x0001` **MUST** carry both values:
  `uncompressedSize (uint64 LE) ‖ compressedSize (uint64 LE)` (Data Size 16).
- *Central header:* `0x0001` **MUST** contain only the 8-byte values whose
  classic field is set to `0xFFFFFFFF`, in this fixed order:
  `uncompressedSize`, `compressedSize`, `localHeaderOffset` (each uint64 LE),
  then `diskNumberStart` (uint32 LE) if its 16-bit field is `0xFFFF`.
- A streaming writer that cannot know in advance whether an entry will reach
  4 GiB **SHOULD** write the local-header Zip64 form for that entry.

**End records.** When Zip64 is used, the archive **MUST** end with, in order:

1. the Zip64 end of central directory record (signature `0x06064b50`;
   `size of record` = 44 for a record without extensible data;
   `version made by` and `version needed to extract` ≥ 45; disk numbers 0;
   64-bit entry counts, central directory size, and offset);
2. the Zip64 end of central directory locator (signature `0x07064b50`; disk with
   the Zip64 record = 0; uint64 LE offset of the Zip64 record; total disks = 1);
3. the classic end of central directory record, whose fields that do not fit
   **MUST** be `0xFFFF` / `0xFFFFFFFF`; fields that fit **MAY** hold the real
   value.

**Readers** **MUST** look for the Zip64 locator immediately before the classic
end record and, when present, take entry counts and central directory size and
offset from the Zip64 record. They **MUST** replace each saturated
central-header field with the next value from `0x0001` in the order above.
Version-needed values of 45 **MUST** be accepted.

**Not supported:** multi-disk (split / spanned) archives. Readers **MUST**
reject archives whose disk numbers are not 0 (or whose locator's total disks is
not 1) with a clear error.

*Informative:* reference readers hold sizes as IEEE-754 numbers and reject
values above 2^53 − 1; in-memory and browser writers accept more than 65,535
entries but reject archives that reach 4 GiB.

### 9.5 File name and comment encoding

**Entry names.** Writers **MUST** use `/` as the path separator, **MUST NOT**
write absolute paths (leading `/` or a drive letter), and **MUST NOT** write
`..` path segments. Directory entries end in `/` and have zero-length data.

For names containing any non-ASCII character, writers **MUST** use one of:

1. **UTF-8 flag (RECOMMENDED):** set general-purpose bit 11 (`0x0800`) in the
   local and central headers and store the name as UTF-8 bytes. Writers
   **SHOULD NOT** add `0x7075` in this case.
2. **Info-ZIP Unicode Path:** store an ASCII-compatible name in the header (for
   example with `?` substituted for each non-ASCII character), leave bit 11
   clear, and add Extra Field `0x7075` to **both** headers:

```
Header ID   = 0x7075          (uint16 LE)
Data Size   = 5 + n           (uint16 LE)
version     = 0x01            (1 byte)
nameCRC32   = <uint32 LE>     // CRC-32 of the header file-name bytes as stored
unicodeName = <n bytes>       // full name as UTF-8, no terminator
```

Writers **MUST NOT** set bit 11 unless the header name bytes are the UTF-8
encoding of the intended name, and **MUST NOT** silently replace non-ASCII
characters without one of the two mechanisms above. Pure-ASCII names need
neither.

**Readers** resolve the entry name as follows: if a `0x7075` record has
`version` 1 and its `nameCRC32` equals the CRC-32 of the header name bytes, use
`unicodeName`; otherwise, if bit 11 is set, decode the header bytes as UTF-8;
otherwise decode them as IBM code page 437 per PKWARE (readers **MAY** try UTF-8
first when the bytes are well-formed UTF-8, as many tools do). The resolved name
is the name used by §1.3, §7.2–§7.4, and extraction.

**Extraction safety.** Extractors **MUST NOT** create files outside the target
directory: they **MUST** reject or sanitize names that are absolute or contain
`..` segments after converting `\` to `/`.

**Comments.** An entry comment follows the entry's bit 11 setting (UTF-8 when
set). The archive comment has no encoding flag; NeoZip writers **SHOULD** write
it as UTF-8, and readers **SHOULD** decode it as UTF-8, falling back to CP437
when it is not well-formed UTF-8. Comments carry no NeoZip semantics and are
outside every integrity check.

### 9.6 Platform metadata Extra Fields

All fields in this section are optional. Readers that ignore them still extract
correct file contents (except as noted for links). On Unix hosts (`version made
by` high byte 3), the high 16 bits of the external file attributes carry the
`st_mode` bits.

**`0x7875` — Unix UID/GID (Info-ZIP "ux").** Standard Info-ZIP layout:

```
version  = 0x01               (1 byte)
uidSize  = n                  (1 byte)
uid      = <n bytes, LE>
gidSize  = m                  (1 byte)
gid      = <m bytes, LE>
```

NeoZip writers use `n = m = 4` and **MAY** place the field in either header
(reference writers: central only). Readers **MUST** accept sizes of 4 and
**SHOULD** accept 1–8.

**`0x7855` — symbolic-link target (NeoZip layout).** **Warning:** Info-ZIP
registers `0x7855` as "Ux" (Unix extra type 2: 16-bit UID/GID in the local
header, empty in the central header). NeoZip uses the same ID with a different,
**central-directory-only** layout:

```
version      = 0x01           (1 byte)
targetLength = t              (uint16 LE)
target       = <t bytes>      // UTF-8 link target, t ≥ 1
```

- A reader **MUST** interpret central-header `0x7855` as a NeoZip symlink only
  when `Data Size` = `3 + t` exactly, `version` = 1, and `t` ≥ 1. It **MUST**
  treat a local-header `0x7855`, or a central one that does not satisfy these
  checks, as Info-ZIP "Ux" (or ignore it).
- Writers **SHOULD** store a symbolic link in the standard way — `S_IFLNK`
  (`0o120000`) in the external attributes and the link target as the entry's
  data — so other tools restore it, and **MAY** add NeoZip `0x7855` as well.
  Writers **SHOULD NOT** emit `0x7855` with empty entry data, because tools that
  do not know this layout then extract an empty regular file.
- A later revision is expected to move this field to a NeoZip-family ID and keep
  `0x7855` read-only.

**`0x7865` — hard-link reference (NeoZip).** Central directory only:

```
version        = 0x01         (1 byte)
inode          = <uint32 LE>  // source inode, informative
originalLength = o            (uint16 LE)
originalEntry  = <o bytes>    // UTF-8 name of the linked entry in this archive, o ≥ 1
```

The entry's data is empty. A NeoZip-aware extractor **SHOULD** create a hard
link to the already-extracted `originalEntry` (or copy it when links are not
possible). Readers that do not know `0x7865` extract an empty file. Writers
**SHOULD** emit hard links this way only when the caller asks to preserve them;
otherwise they **SHOULD** store each linked file's data normally.
`originalEntry` **MUST** name a content entry of the same archive. Link entries
are content entries for §7.2 (their leaf data is empty).

### 9.7 Timestamps

1. Every entry **MUST** carry the MS-DOS date and time fields (APPNOTE §4.4.6)
   in local and central headers: local time, 2-second resolution. Times before
   1980-01-01 00:00:00 **MUST** be written as that minimum value.
2. **`0x5455` — extended timestamp (Info-ZIP "UT").** Writers **MAY** add it to
   record UTC times:

```
flags   = <1 byte>            // bit 0 mtime, bit 1 atime, bit 2 ctime
mtime   = <int32 LE>          // Unix seconds, present if bit 0
atime   = <int32 LE>          // local header only, if bit 1
ctime   = <int32 LE>          // local header only, if bit 2
```

   In the central header only `mtime` follows the flags byte (the flags still
   describe the local copy). The written value **MUST** be the entry's actual
   modification time, not the time of archiving.
3. Readers **SHOULD** prefer `0x5455` `mtime` over the DOS fields when it is
   present.
4. PKWARE `0x000A` (NTFS) times **MAY** be read; reference implementations
   neither read nor write it.
5. Timestamps are metadata only: they are outside every integrity check
   (§7). Rules for parsed-entry timestamps are in §5.4.

### 9.8 Data descriptors and streaming

1. **Writers** **SHOULD** write the final CRC-32 and sizes into the local header
   (seeking back after streaming the data when necessary) and leave
   general-purpose bit 3 clear. Writers that cannot seek **MAY** set bit 3 and
   follow the data with a data descriptor; when they do, the descriptor
   **SHOULD** start with the signature `0x08074b50`, and its size fields **MUST**
   be 8 bytes each when the local header carries Zip64 `0x0001`.
2. **Readers** **MUST** take CRC-32, compressed size, and uncompressed size from
   the central directory (with §9.4), so archives that use bit 3 are readable
   whether or not their descriptors carry the signature.
3. Tools that copy entries byte-for-byte **MUST** copy a present data
   descriptor with the entry, recognizing descriptors with and without the
   signature.
4. Streaming readers that start from the first local header without the central
   directory **MAY** read NeoZip archives written per item 1 directly; they
   **MUST** still verify against the central directory when it becomes
   available.

### 9.9 Legacy Zstandard frames

Early NeoZip builds (reference kit before 1.0.2) wrote method 93 entries with a
defect: the encoder appended **18 zero bytes** to the input, so each frame
decodes to `uncompressedSize + 18` bytes (and its `Frame_Content_Size`, when
present, says so), while the central-directory size, CRC-32, and `0x014E`
describe the true `uncompressedSize` bytes.

1. Writers **MUST NOT** produce such frames.
2. Readers **MAY** repair them: when a method 93 entry decodes to exactly
   `uncompressedSize + 18` bytes and the last 18 bytes are all `0x00`, the
   reader **MAY** drop those 18 bytes and then **MUST** apply §7.5 to the
   result. A reader that does not repair them reports a size error (§7.5).
3. Merkle leaves (§7.3, §7.4) hash the repaired bytes — the bytes described by
   the central directory.
4. Tools **MAY** offer detection (for example by comparing
   `Frame_Content_Size` with the central-directory size) so legacy archives can
   be rewritten.

---

## 10. First-entry rule and selective read

1. When written at archive creation, `META-INF/manifest.json` **SHOULD** be the
   first local-file entry and first central-directory entry (§2.2). Readers
   **MUST NOT** depend on that position.
2. Readers **MUST** locate entries through the end of central directory record
   (and Zip64 records, §9.4) and the central directory, not by scanning local
   headers. Catalog and verify tools **SHOULD** read only the central directory
   and then the byte ranges of the entries they need (`META-INF/**` sidecars,
   specific content), without reading or inflating the rest of the archive.
3. AI / ZipWiki tools **SHOULD** read the advanced features manifest when
   present, then open AI-root members and primaries as needed.
4. Integrity verification uses central-directory entries, Extra Fields, and
   optional `*.NZIP` sidecars — it **MUST NOT** require `manifest.json`. Per-entry
   checks (§7.5) apply to every entry that is read, including selectively read
   ones.
5. Reserved `META-INF/` lookups during selective read **MUST** apply §1.3,
   including duplicate rejection for the target being looked up.
6. Self-extracting archives (data prepended to the ZIP) follow PKWARE: offsets
   are resolved relative to the actual start of the ZIP data. Split / spanned
   archives are not supported (§9.4).

---

## 11. Conformance levels

**Archive levels:**

| Level | Name | Requirements |
| :---- | :---- | :---- |
| L0 | Plain ZIP | Valid APPNOTE ZIP (§0): CRC-32 and sizes on every entry; Zip64 where required (§9.4); names encoded per §9.5 |
| L1 | NeoZip integrity | L0 + `0x014E` on every content entry (§7.1) + a defined v1 Merkle root (§7.2–§7.4: at least one content entry, no duplicate normalized paths). **No** `manifest.json` required |
| L2 | Timestamped | L1 + valid `META-INF/TIMESTAMP.NZIP` bound to the Merkle root |
| L3 | Tokenized | L1 + valid `META-INF/TOKEN.NZIP` bound to the Merkle root (L2 optional) |
| L4 | ZipWiki AI | L0 + AI materials + `META-INF/manifest.json` with `"zipwiki"` (or equivalent) profile + valid `ai` block with `root`; parsed / OKF as declared. L1 extras (`0x014E` / Merkle) are independent and optional unless `"integrity"` or L2/L3 is claimed |
| **+Access** | Recipient-encrypted | Any L0–L4 level **plus** valid `META-INF/ACCESS.NZIP` and decryptable content for at least one listed recipient (§9.3). Combinable with L4 |
| **+Prune** | Part-pruned | Any unencrypted L0–L4 level (not combinable with entry encryption or **+Access** in this revision) **plus** method 208 / 209 entries per §9.1.2: `META-INF/PRUNE.NZIP` present; `0x034E` on every method 208 / 209 entry; every method 208 entry rebuilds byte-for-byte to its recorded size and CRC-32 (and `0x014E` when present); `FLATE.NZFP` present and Stored when `matchMode` requires it; Merkle roots, when bound, are v1 over rebuilt bytes (§7.4) |

L4, **+Access**, and **+Prune** are additive: they never substitute for L1–L3
cryptographic requirements. Absence of `manifest.json` does not lower L1–L3
validity.

**Implementation levels.** A tool claiming NeoZip support **MUST** meet the
Core Reader and/or Core Writer requirements for what it does.

*Core Reader* **MUST**:

- [ ] Parse the central directory per PKWARE order (§0), including Zip64 (§9.4)
      and name resolution with bit 11 / `0x7075` (§9.5)
- [ ] Inflate methods 0, 8, and 93, and report unsupported methods (including
      208 / 209 when PRUNE is not implemented) without writing partial output
      (§9.1)
- [ ] Verify size on every decompressed entry, and `0x014E` when present or
      CRC-32 otherwise (§7.5)
- [ ] Discover reserved `META-INF/` names case-insensitively and reject
      duplicates of a target it uses (§1.3); prefer `TOKEN.NZIP` over
      `NZIP.TOKEN` (§1.1)
- [ ] Exclude `META-INF/**` and directory entries from Merkle leaves and from
      content extraction by default (§1.1, §7.2)
- [ ] When verifying a root: v1 first, then v0 with a legacy warning; report
      failure as failure (§7.5)
- [ ] Ignore unknown Extra Fields and unknown `META-INF/` entries (§0)

*Core Writer* **MUST**:

- [ ] Emit valid PKWARE records: CD field order, correct version needed to
      extract (§0, §9.1), Zip64 when required (§9.4)
- [ ] Encode non-ASCII names with bit 11 or `0x7075` (§9.5)
- [ ] Emit reserved `META-INF/` names in canonical spelling, never
      `NZIP.TOKEN` or `*.OTS` (§1.1, §1.3)
- [ ] Never encrypt `META-INF/**` entries (§1.1)
- [ ] Write `0x014E` (when written) with Data Size 32 in the central header,
      and in the local header too unless it cannot (§7.1)
- [ ] Compute Merkle roots only with v1 over the §7.2 leaf set; never bind a
      root for an archive with no content entries (§7.2)

**L4 writer checklist (wire level):**

- [ ] Exactly one AI root, declared as `ai.root`
- [ ] `format` = `"neozip"` and `specVersion` ≥ `"0.2.0"`
- [ ] Parse paths `{R}/parsed/{P}.md`; no AI materials under `META-INF/`
- [ ] Orphan parses rejected unless `sourceIncluded: false` for that `P` (§3.2.1)
- [ ] `ai.okf` matches the CD (present iff OKF members exist)
- [ ] ZIP CRC-32 on every member; `0x014E` only when requested (§7.6)
- [ ] `0x014F` on parse members when any original attribute is known; never
      invented values; omit unknown tags; one digest tag only (§7.1.1.2)
- [ ] Merkle root computed / bound only for `TS-SUBMIT.NZIP` /
      `TIMESTAMP.NZIP` / `TOKEN.NZIP`; stale proof sidecars removed on content
      change (§8.6)

---

## 12. Compatibility

| Consumer | Behavior |
| :---- | :---- |
| Info-ZIP / Finder / Explorer | Lists/extracts Store and Deflate entries; shows `META-INF/` (and AI root when present) as folders; ignores Extra Fields `0x014E`, `0x014F`, `0x034E`; cannot inflate Zstd (method 93) without a Zstd-capable build; cannot decrypt NeoEncrypt entries (they look like ZipCrypto + real method and fail the password check); can read plaintext `ACCESS.NZIP` JSON but cannot unwrap it; refuses methods 208 / 209 |
| Info-ZIP and other Unix-aware tools on links | May misread NeoZip `0x7855` as Info-ZIP "Ux"; restore symbolic links only when the writer used the standard `S_IFLNK` + target-as-data form (§9.6); extract `0x7865` hard links as empty files |
| Tools without Zip64 | Cannot open archives with more than 65,535 entries or ≥ 4 GiB values (§9.4); Zip64 itself is PKWARE 4.5 and widely supported |
| Tools that ignore bit 11 and `0x7075` | Show `?` or mojibake for non-ASCII names; content is unaffected (§9.5) |
| Java `jar` tools | Treat the archive as a ZIP; ignore NeoZip Extra Fields and `META-INF/*.NZIP` unless NeoZip-aware. `META-INF/manifest.json` is unrelated to the JAR `META-INF/MANIFEST.MF` |
| WinZip 25+ / other APPNOTE 6.3.8+ Zstd readers | Inflate method 93; decrypt WinZip AES (method 99) entries; treat NeoZip Extra Fields and `META-INF/*.NZIP` as ordinary data |
| Any reader without PRUNE support | Lists entries with correct names, sizes and CRCs; extracts plain (0 / 8 / 93) entries normally; refuses method 208 / 209 |
| NeoZip-aware tools | Full L1–L3 verify from Extra Fields + `*.NZIP` sidecars; Zstd (with optional §9.9 repair); NeoEncrypt / WinZip AES-256 / ZipCrypto; mint/stamp **without** requiring `manifest.json`; apply §7.5; extract after an integrity failure only when explicitly opted out; rebuild method 208 (§9.1.2) |
| NeoZip recipient / Pro tools | Discover `ACCESS.NZIP`, unwrap ECIES for a matching private key, decrypt content (§9.3 / **+Access**); Merkle still excludes `META-INF/**` |
| ZipWiki tools | Prefer `manifest.json` + `ai.root` → `parsed/` and optional `okf/`; honor `sourceIncluded: false` |
| AI agents | Prefer `META-INF/manifest.json` when present (L4), then OKF index / per-primary concepts and/or `parsed/` as declared |

*Informative — reference implementations:* the `neozipkit` Node and browser
builds read and write methods 0, 8, and 93 (browser Zstandard uses the platform
`CompressionStream` / `DecompressionStream` where available, with a JavaScript
decoder fallback), Zip64, NeoEncrypt, WinZip AES-256, and ZipCrypto. Its
lightweight central-directory readers verify CRC-32 and `0x014E` but do not
decrypt and do not apply the §9.9 repair.

---

## 13. Specification versioning and publication

| Change type | Impact | Examples |
| :---- | :---- | :---- |
| Additive | Minor | New optional `ai` fields, new reserved Extra Field IDs |
| Breaking | Major | AI root rename policy change, merkle algorithm change |

When present, archives declare `specVersion` in `META-INF/manifest.json`.
Readers **SHOULD** best-effort older versions rather than refuse. Absence of
`manifest.json` does not affect L1–L3 validity.

**1.0.0.** Revision **1.0.0** is the first open-source Application Note,
published with the first open-source NeoZip release. It freezes the 0.99.0
audit text: it describes the wire format as written by the reference
implementations, corrects earlier text that did not match it, and fills in
layouts that were previously informal (ZipWiki text primaries, the OKF topic
pages, the complete part-pruning `NZP1` / `NZFP` / `PRUNE.NZIP` formats, Token
Service sidecar schemas, and X25519 recipients). Archives written to 0.3.0–0.6.0
remain valid under 1.0.0 except where a section explicitly calls an older
behavior a deviation, and readers **SHOULD** accept those archives as each
section describes. After 1.0.0 the change rules in the table above apply with
semantic versioning.

Core crypto (L1–L3) and recipient access (**+Access**) remain compatible with
NeoZipKit Application Note **0.1.1** for Merkle algorithms, Extra Fields,
sidecars (including `ACCESS.NZIP`), compression method **93**, and NeoEncrypt /
WinZip AES wire forms.

**Publication.** The latest released Application Note is always at
https://neozip.io/spec/appnote. Projects carry a copy of a released revision as
`NEOZIP_APPNOTE.md`; when a copy and the website differ, the website is the
latest revision.

| Resource | URL |
| :---- | :---- |
| Current Application Note (always latest) | [https://neozip.io/spec/appnote](https://neozip.io/spec/appnote) |
| Version history | [https://neozip.io/spec/appnote/history](https://neozip.io/spec/appnote/history) |
| ZipWiki AI extensions | [ZIPWIKI_APPNOTE.md](https://github.com/NeoWareInc/format-specs/blob/main/ZIPWIKI_APPNOTE.md) |
| NeoZipKit core profile (0.1.1) | Historical kit profile superseded by 0.3.0 |

---

## 14. Change log

One row per released revision. The 0.3.0 row summarizes changes since
**0.2.0-draft** (and **0.1.1**).

| Date | Version | Change |
| :---- | :---- | :---- |
| 2026-12-26 | **1.0.0** | **First open-source Application Note.** Freezes the 0.99.0 audit text as the specification published with the first open-source NeoZip release (§13). Clarifies that a tool **MAY** write unverified origin bytes when no checksum or size was recorded (§7.1.1.2), that readers **MUST** reject method 208 or 209 entries without `META-INF/PRUNE.NZIP` (§9.1.2), and that prune-manifest `restoredParts` record `reconBytes` rather than raw `reconBlob` (§9.1.2.9). |
| 2026-12-21 | **0.99.0** (pre-release) | **Open-source pre-release audit.** Every section re-checked against the open-source reference implementations; 1.0.0 will be the first open-source Application Note (§13). **ZipWiki:** restored text and unindexed primaries (§3.2.2) with the exact extension and basename lists and the write-time sniff and read-time scan cap; `0x014F` placed on the primary itself when it has no parse and **MUST** be in the central directory (§7.1.1); `ai.root` / `ai.parsedDir` honored by readers; `wiki/okf/topics/{tag}.md` pages, `ai.originalBytes`, `ai.okf.profiles`, `ai.primaries[].okfProfile` / `.parser`, `documentType` values, parser `tier` / `credential` / `"mixed"`, `.epub` as omittable, the `.zipwiki` extension (§2.3, §3–§6); OKF `sources[].resource` **MUST NOT** contain host filesystem paths (§6.3); parser telemetry (§4.5.1–§4.5.3) marked optional. **Part pruning:** §9.1.2 rewritten as a complete wire spec — corrected `restorationEntry` field order, full v2/v3 kind trailers and piece layout, chunked skeletons, `partType` and zlib-exact preset tables, NZFP v1/v2 layouts, `PRUNE.NZIP` schema, `matchMode` fallback, `reconBlobId` reserved; `FLATE.NZFP` **MUST** be Stored; `+Prune` conformance row (§11). **Core:** directory entries excluded from Merkle leaves; no root for zero content entries; v1-then-v0 verification (§7.2–§7.5); `0x014E` / `0x034E` **MUST** be in the central directory; full Extra Field registry (§7.1); `0x024E` byte layout (§9.2.1); WinZip AES-256 only (§9.2.2); new §9.4 Zip64, §9.5 name encoding (bit 11 / `0x7075`), §9.6 platform extras, §9.7 timestamps, §9.8 data descriptors, §9.9 legacy Zstandard frames; `META-INF/**` **MUST NOT** be encrypted; reserved-name table lists `ACCESS.NZIP`, `PRUNE.NZIP`, legacy `NZIP.TOKEN` and obsolete `*.OTS` (§1.1, §1.3). **Blockchain:** Token Service timestamping (§8.4) remains active and normative; `TS-SUBMIT.NZIP` / `TIMESTAMP.NZIP` carry the archive root in `digest` and `TIMESTAMP.NZIP.merkleRoot` is the batch root, verified by sorted-pair Keccak-256 (§8.3.1, §8.3.2, §8.4.2); full `TOKEN.NZIP` schema including `timestampProof`; five-network table (§8.1). **Recipients:** X25519 and `zipstamp` recipients with exact HKDF parameters for both curves; `ACCESS.NZIP` **MUST** be Stored and unencrypted (§9.3). **Per-entry verification:** a verified `0x014E` SHA-256 takes the place of the CRC-32 check (§7.1, §7.5). |
| 2026-12-13 | **0.6.0** | **UNPACKED_SOLID.** Normative `matchMode` `0x04` / NZP1 version **3** (zlib-exact + preflate solid pack in `META-INF/PRUNE/FLATE.NZFP` NZFP v2); `FLAG_SKELETON_CHUNKED` (flags bit 3); `0x03` `FLATE_PACK` marked legacy read-only; containers include ODF/EPUB/JAR/APK/CRX (§9.1.2). |
| 2026-11-22 | **0.5.0** | **Part pruning.** Methods **208 (`0xD0`) PRUNE** and **209 (`0xD1`) PRUNE-ITEM** (§9.1.2); Extra Field **`0x034E`** required on both (§7.1.2); `META-INF/PRUNE.NZIP` and `META-INF/PRUNE/ITEMS/*.PRN` sidecars (§1.1); method 208 payload is the `NZP1` extract recipe (Restoration Table + skeleton); `0x014E` on method 208 is SHA-256 of the rebuilt file; Merkle v1 rebuilds method 208 before hashing (§7.4); compatibility matrix updated (§12). Normative `matchMode` `0x01` (`PART_CRC32`); `0x03` (`FLATE_PACK`) experimental. |
| 2026-11-08 | **0.3.0** | **Release.** **Metadata compression** — `META-INF/**` metadata entries **MAY** use Store, Deflate, or Zstd and readers **MUST** honor the recorded method (§9.1.1); Store is encouraged only for `META-INF/manifest.json` (§2.2); `ACCESS.NZIP` no longer needs Store (§9.3.1); the latest revision is always published at https://neozip.io/spec/appnote (§13). Changes since 0.2.0-draft: **AppNote consolidation** — ZipWiki wire rules now live in this note (omit-original semantics and omittable families §3.2.1, collision rewrite §3.5, parsed entry timestamps §5.4, `0x014F` parse-member placement profile §7.1.1.2 with `ai.primaries[].origin`, integrity interaction §7.6, L4 wire checklist §11); pack-time URI/sidecar resolution stays ZipWiki-only; **OpenTimestamps / `.OTS` / profile `"ots"` removed**; TS-SUBMIT → TIMESTAMP → TOKEN lifecycle documented (§8.4); **sidecar invalidation** — non-`META-INF/` content changes MUST remove or invalidate `TS-SUBMIT` / `TIMESTAMP` / `TOKEN` (§8.6); `META-INF/manifest.json` remains the advanced-features control surface. |
| 2026-09-02 | 0.2.0-draft (superseded by 0.3.0) | **Working summary of changes since 0.1.1:** ZipWiki packaging on the NeoZip core profile — AI roots `wiki/` (default) / `ai/` / `context/` with optional `parsed/` and optional `okf/`; **per-primary OKF concepts** `{stem}.md` + `index.md` (legacy package-level `document.md` still valid); OKF `sources` are package-relative from `{R}/okf/`; OKF **MAY** cite primaries with no parse; packages **MAY** omit OKF entirely; **`ai.primaries[].sourceIncluded: false`** for extract-only / omit-original document formats; Extra Field **`0x014F` v1 TLV** original attributes (optional URI, CRC-32, uint64 size, int64 Unix mtime, optional SHA-256 of original primary bytes as tag `0x05`; field version stays 1 until first release); ZipWiki default integrity is ZIP CRC-32 (Extra Field `0x014E` and Merkle root values are opt-in / blockchain-only); `META-INF/manifest.json` as an advanced features control surface (not AI-exclusive; global MUST fields `format` / `specVersion` / `createdAt`; recommended minimum `specVersion` `"0.1.1"`, ZipWiki AI-root packages at least `"0.2.0"`; `ai` registry only when AI materials exist); L4 ZipWiki AI conformance; L1–L3 and **+Access** remain independent of the manifest; inherits 0.1.1 crypto/chain (Merkle v1/v0, Extra Fields, `ACCESS.NZIP`, Zstd, NeoEncrypt / WinZip AES). See (historical 0.1.1, not in this repo) for the 0.1.x baseline. |
| 2026-08-14 | 0.1.1 | NeoZipKit core: `ACCESS.NZIP` recipient / hybrid encryption. See (historical 0.1.1, not in this repo) §13. |
| 2026-08-09 | 0.1.0 | NeoZipKit core: initial release / NeoEncrypt default. See (historical 0.1.1, not in this repo) §13. |
