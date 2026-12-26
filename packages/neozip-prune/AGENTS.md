# neozip-prune - Agent Documentation

> This file provides context for AI coding agents working on this codebase.

## Project Overview

**neozip-prune** is a TypeScript library and CLI that stores parts shared **between** Office documents and PDFs once when they are added to a NeoZip (`.nzip`) archive. A ZIP-based document (`.docx`, `.xlsx`, `.pptx`, ODF, epub, plain zip) is a set of members; members such as fonts, styles, themes and images repeat across documents from one producer. A PDF's parts are its stream bodies (font programs, images, ICC profiles, content). neozip-prune matches parts by `(partType, crc32)`, taken from each ZIP's Central Directory or computed while reading each PDF once, saves each shared part once, cuts it out of every document, and records it in the document's Restoration Table. On extraction each document is rebuilt **byte-for-byte** from the `NZP1` Restoration Table in that method `0xD0` entry and checked against its size and CRC-32. SHA-256 is checked only when the archive stored it.

Everything streams: inputs, shared parts and rebuilt files are never held in memory whole, and there is no size limit. Other files, and files with no shared part, are stored as plain entries (zstd by default, or deflate).

The package lives in the NeoZip monorepo at `packages/neozip-prune`, beside `neozipkit`, `neozip-blockchain` and `neozip-wiki`. It is MIT-licensed and versioned on its own. It is published to npm with `pnpm build:publish` (no comments or source maps in `.js`). In the workspace, `neozipkit` and `neozip-blockchain` resolve to the local packages (`workspace:*` dev dependencies); the published peer range stays `^1.6.3`.

## Directory Structure

```
neozip-prune/
├── src/
│ ├── index.ts # Public API (createPrunedArchive, extractPrunedArchive, verifyPrunedArchive, analyzeFiles, ...)
│ ├── version.ts
│ ├── core/
│ │ ├── hash.ts # SHA-256 length
│ │ └── varint.ts # LEB128 varints, ByteWriter/ByteReader
│ ├── zip/
│ │ ├── scan-cd.ts # EOCD, Zip64, Central Directory and local-header scan through a file descriptor; PartCatalog
│ │ ├── classify.ts # Member name -> part type (font, image, style, theme, metadata, structure, content)
│ │ └── index.ts
│ ├── blockchain/ # neozip-prune/blockchain subpath (loads neozip-blockchain lazily)
│ │ ├── merkle.ts # pruneMerkleLeaves/pruneMerkleRoot (v1 root over rebuilt bytes), isPrunedArchive
│ │ ├── append.ts # appendStoredEntry/removeTrailingEntries: in-place tail rewrite, ZIP64, rollback
│ │ ├── sidecars.ts # writeProofSidecars with neozip-blockchain's stale-sidecar rules
│ │ ├── proofs.ts # stamp/mint/mintTimestampProof/upgrade/verify wrappers
│ │ └── index.ts
│ ├── pdf/
│ │ ├── scan.ts # Stream-body scanner (one read through a 1 MiB window), dictionary -> part type
│ │ ├── flate.ts # Pinned pako preset that reproduces PDFlib raw deflate
│ │ ├── chunk.ts # FastCDC for inflated font programs
│ │ ├── plan.ts # Which Flate bodies become pack pieces
│ │ └── index.ts
│ ├── archive/
│ │ ├── layout.ts # Pass 1 part layouts for ZIP and PDF inputs
│ │ ├── manifest.ts # META-INF/PRUNE.NZIP JSON manifest (Pruned Data Table), 0x014E helpers
│ │ ├── nzp1.ts # NZP1 header + Restoration Table encode/decode
│ │ ├── flate-pack.ts # NZFP solid pack of inflated PDF pieces
│ │ ├── zip-writer.ts # StreamingZipWriter (Zip64-capable), fd slice copy
│ │ ├── create.ts # Two-pass createPrunedArchive; plain zstd entries for other inputs
│ │ ├── restore.ts # Streaming NZP1 and plain-entry restore with CRC-32/SHA-256 checks
│ │ ├── extract.ts # extractPrunedArchive (streams to disk)
│ │ ├── verify.ts # verifyPrunedArchive (streams, writes nothing)
│ │ ├── info.ts # archiveInfo
│ │ ├── analyze.ts # analyzeFiles (Pass 1 dry run)
│ │ ├── open.ts # Open an archive and its manifest
│ │ ├── inputs.ts # FileInput resolution and name checks
│ │ ├── paths.ts # Entry-name normalisation, safe output paths
│ │ └── errors.ts # IntegrityError
│ └── cli/ # commander CLI (bin: neozip-prune)
├── tests/
│ ├── unit/ # ZIP and PDF scanners, varints, neozipkit capability spike
│ ├── roundtrip/ # Byte-exact round trips (fixtures, large parts, CRC collisions, PDFs, CLI)
│ └── corpus/ # External corpus: per-type samples and the scripts/corpus.mjs size gates
├── bench/run.mjs # Size/time benchmark against plain NeoZip
└── docs/
  ├── NEOZIP_PRUNE_FORMAT.md # On-disk format specification
  └── ARCHITECTURE.md # Design, data flow and benchmark
```

## Data Flow

**Create** (`src/archive/create.ts`):

1. **Pass 1** (`src/archive/layout.ts`): list each input's parts and count `(partType, crc32)` in a `PartCatalog`. ZIP: read only the EOCD and Central Directory and classify each member by name. PDF: read the file once, find each stream body (256 bytes or more), classify it from its dictionary and compute its CRC-32. Other inputs, or ZIPs whose layout cannot be read, are marked plain.
2. **Pass 2**: stream each input that has a shared part once (the rest are stored plain). A part whose key occurred more than once is saved on first sight to `META-INF/PRUNE/ITEMS/<TYPE>-<CRC32>.PRN`; later copies whose bytes have the same SHA-256 are cut out and recorded in the Restoration Table. Everything else goes to the skeleton.
3. Write the `NZP1` entry (method `0xD0`, required Extra Field `0x034E` for the skeleton codec; Extra Field `0x014E` only when SHA-256 or a Merkle root was requested), shared parts as method `0xD1` with `0x034E`, plain inputs as zstd (method 93) or deflate (method 8) entries, then `META-INF/PRUNE.NZIP` with the same algorithm as the plain entries.
4. Verify the finished archive, then rename it into place.

**Extract**: follow the `NZP1` Restoration Table in the method `0xD0` entry. Stream the skeleton, splice each method `0xD1` part, check size and CRC-32 (and SHA-256 when stored), write. Extra Field `0x034E` names the skeleton codec.

## Key Design Decisions

### 1. Byte-exact or nothing

Every restored file must match the size and CRC-32 recorded at create time, and the SHA-256 when one was stored. The archive is verified before it replaces the output path.

### 2. Whole parts, original bytes

ZIP members are matched and restored as their original stored bytes. Office applications accept only Deflate and Stored members, so those parts are never recompressed, and restoring them needs no Deflate work. In a PDF only the stream body is cut; object headers and dictionaries stay in the skeleton, so cross-reference offsets never change. A misread PDF stream boundary can only lose sharing, never corrupt a file.

A PDF Flate stream is the experimental exception, for testing only, when pako 2.2.0 at level 1, window bits 15, memory level 8 and strategy 0 reproduces its raw deflate (`matchMode` `0x03`, `META-INF/PRUNE/FLATE.NZFP`). Do not treat that path as ready for archives you need to keep. The inflated bytes are packed with zstd level 10. Font programs are FastCDC-split first; other streams are one piece. Extract deflates them back and the file is still checked against its SHA-256. Node's zlib MUST NOT be used for that deflate: it does not reproduce these bytes. Streams that miss the preset stay stored, and a shared non-Flate stream (a JPEG in a `.docx` and a PDF) stays `PART_CRC32`. Office-only archives stay manifest version 1.

### 3. CRC-32 finds candidates, SHA-256 confirms

The catalog keeps only `(partType, crc32)` per distinct part. Before a repeated part is cut out, its bytes are compared with the saved part by SHA-256, so a CRC-32 collision keeps the part in the skeleton instead of corrupting a document.

### 4. Streaming everywhere

Inputs are read through file descriptors in 64 KiB pieces, shared parts and large skeletons are copied fd to fd, and extraction writes as it reads. Skeletons are compressed in independent 1 MiB frames (`src/archive/skeleton.ts`), so there is no size limit and only one frame is held at a time.

### 5. Standard ZIP container

Archives remain valid ZIP files. Part-pruned documents use method `0xD0` and shared parts use `0xD1`, both with required Extra Field `0x034E` (real payload method). Stock unzip refuses those methods instead of writing corrupt data; plain entries extract anywhere. Pre-production: no read support for earlier prune layouts.

### 6. Blockchain proofs over rebuilt bytes

The archive Merkle root (APPNOTE section 7.4, v1) hashes the original bytes of every content entry, so a pruned archive's root is calculated by rebuilding each entry as a stream (`src/blockchain/merkle.ts`). The root equals the root of a standard ZIP of the same files and names. The `0x014E` digest is a bare SHA-256 and cannot be reused as a v1 leaf. Proof sidecars are appended to the tail of the archive in place (`append.ts`); nothing else is rewritten, so there is no size limit. `neozip-blockchain` is an optional peer dependency that only `src/blockchain/proofs.ts` and `sidecars.ts` load, and `proofs.ts` loads it with `require` at call time. Never import `src/blockchain` from `src/index.ts`. The wrappers pass the computed root and `write: false` to neozip-blockchain, then write the returned sidecar themselves, so open-source neozip-blockchain and neozipkit need no pruned-archive code.

## Common Tasks

### Changing an On-Disk Format

`NZP1` payloads and manifests are persistent. Bump the version field, keep the old reader, and update `docs/NEOZIP_PRUNE_FORMAT.md` and `NEOZIP_APPNOTE.md` §9.1.2 at the monorepo root. New matching modes take a new `matchMode` value.

### Adding a Part Type

Append to `PRUNE_PART_TYPES` in `src/zip/classify.ts` (never reorder: the index is stored in Restoration Tables) and document the code in the format spec.

### Adding CLI Options

1. Add the option in `src/cli/<command>.ts`.
2. Wire it through to the library function in `src/archive/`.
3. Document it in `README.md`.

## Commands

- `pnpm install` at the monorepo root, then in `packages/neozip-prune`: `pnpm run build`, `pnpm test`, `pnpm run lint`, `pnpm run typecheck`, `pnpm run bench`
- `pnpm run build:publish`: release build with no comments or source maps in `.js` (`.d.ts` keep their docs), checked by `scripts/check-publish.mjs`; `prepublishOnly` runs it.
- Tests use Vitest with the `neozip-test-kit` preset: `pnpm test` (unit + roundtrip, offline), `test:unit`, `test:integration`, `test:corpus` (external corpus, `NEOZIP_CORPUS_DIR` or `~/NeoZipCorpus`), `test:watch`, `test:coverage`. Fixtures come from the shared `test-corpus/` (`fixture('office/Ch_2025-001.docx')`, `fixture('pdf/...')`); synthetic ZIP/PDF builders (`buildZip`, `xmlPart`, `buildPdf`, `fontProgram`) come from `neozip-test-kit`.
- From the monorepo root: `pnpm --filter neozip-prune run <script>`, for example `bench:sample`, `bench:florida-laws`, `bench:patents`, `bench`, `bench:corpus`. `bench:sample` and `bench` each run the small corpus (`test-corpus/office` and `test-corpus/pdf`) twice, ZIP containers (`.docx`) then PDFs. `bench:sample:verbose` and `bench:verbose` add the part-type trace. `bench:florida-laws` and `bench:patents` take `-v`.
- Or the `Makefile` targets: `make build test lint format bench`.

## Key Dependencies

| Dependency         | Purpose                                             |
| ------------------ | --------------------------------------------------- |
| `neozipkit` (peer) | Reading archives (`ZipReaderNode`)                  |
| `neozip-blockchain` (optional peer) | Token Service and mint flows for `neozip-prune/blockchain` |
| `commander`        | CLI framework                                       |
| `node:zlib`        | zstd and inflate (plain entries, skeletons), CRC-32 |
| `node:crypto`      | SHA-256                                             |

## Related Documentation

- [User-facing documentation](README.md)
- [Format specification](docs/NEOZIP_PRUNE_FORMAT.md)
- [Architecture](docs/ARCHITECTURE.md)
