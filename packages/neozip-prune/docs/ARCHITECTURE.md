# neozip-prune Architecture

## Problem

Collections of Office documents from one producer repeat whole internal files **between** documents: each `.docx`, `.xlsx`, `.pptx` or ODF file embeds the same fonts, styles, themes, media and structural XML parts. PDFs from one producer repeat embedded font programs and images the same way. Per-file compression cannot see across files, and the parts are already compressed, so ordinary compression gains almost nothing.

neozip-prune stores each shared part once and rebuilds every original document byte-for-byte.

## Two-pass streaming part pruning (`matchMode = 0x01 PART_CRC32`)

```mermaid
flowchart LR
  subgraph pass1 [Pass 1: list parts]
    docZip[Input DOCX / XLSX / PPTX] -->|"read EOCD + Central Directory only"| cdParse[Classify member type + read CRC-32]
    docPdf[Input PDF] -->|"read once"| pdfParse[Find stream bodies, classify dictionary, compute CRC-32]
    cdParse -->|"store (partType, crc32)"| catalog["PartCatalog: (type, crc32) -> count"]
    pdfParse -->|"store (partType, crc32)"| catalog
  end
  subgraph pass2 [Pass 2: streaming prune]
    catalog --> streamRead[Stream each document in 64 KiB pieces]
    streamRead -->|"first copy of a shared part"| sharedItems["META-INF/PRUNE/ITEMS/TYPE-CRC32.PRN"]
    streamRead -->|"cut shared parts out"| nzp1["NZP1 Restoration Table + skeleton, method 0xD0"]
    streamRead -->|"other files, or nothing shared"| plain["plain entry, zstd or deflate"]
    sharedItems --> pruneManifest["Pruned Data Table in META-INF/PRUNE.NZIP"]
  end
```

1. **Pass 1, list parts (`src/archive/layout.ts`).** Produces each input's part layout: byte ranges with a part type and CRC-32. Only `(partType, crc32)` counts go into the `PartCatalog`.
   - **ZIP (`src/zip/scan-cd.ts`).** Reads only the End of Central Directory and Central Directory at the tail of the file and each 30-byte local header. Each member is classified by name (`src/zip/classify.ts`) and keeps the CRC-32 from its Central Directory record. No member payload is read.
   - **PDF (`src/pdf/scan.ts`).** A PDF records no checksums, so the file is read once through a 1 MiB window. Each `stream` keyword that follows a dictionary starts a part; its length comes from a direct `/Length` when `endstream` follows it, otherwise from a search for `endstream`. The dictionary gives the type (font file, image, metadata, ICC profile, cross-reference or object stream, or content), and the body's CRC-32 is computed as it is read. Bodies under 256 bytes are skipped. Scanning all 253 Florida Laws PDFs takes about 40 ms.
2. **Pass 2, streaming prune (`src/archive/create.ts`).** Streams each document once in 64 KiB pieces. ZIP members and PDF stream bodies take the same path.
   - A part whose `(partType, crc32)` occurs more than once is saved **once** under `META-INF/PRUNE/ITEMS/` with no size limit, listed in the archive's **Pruned Data Table** (`manifest.prunedItems`), cut out of the document and recorded in the document's **`NZP1` Restoration Table** (`src/archive/nzp1.ts`).
   - Before a later copy is cut out, its bytes are hashed and compared with the saved part's SHA-256. A CRC-32 collision therefore keeps the part in the skeleton instead of merging different data. This needs 32 bytes per saved part, not per scanned part.
   - Files that are neither ZIP containers nor PDFs, and inputs with no shared part, are compressed into plain entries that any NeoZip reader extracts. The writer uses streaming zstd by default, or raw deflate when asked. The same choice compresses small skeletons and the manifest. Shared parts are never recompressed.
   - The archive is written by `StreamingZipWriter` (`src/archive/zip-writer.ts`), which streams entry bodies from file descriptors and writes Zip64 records when needed.
3. **Streaming extract and verify (`src/archive/restore.ts`, `src/archive/extract.ts`).** Reads each `NZP1` Restoration Table and streams the skeleton, splicing every shared part from `META-INF/PRUNE/ITEMS/` straight to the output file, while checking size and CRC-32 on the fly. SHA-256 (`0x014E`) is checked when the writer stored it. Plain entries are decompressed as streams and checked the same way.

**Why member compression is preserved.** Word and the other Office applications accept only Deflate (8) and Stored (0) members inside `.docx`, `.xlsx` and `.pptx`. Restoring each part's original compressed bytes reproduces the document byte-for-byte with no Deflate work at all.

**Why only PDF stream bodies are parts.** The same font program sits in `12 0 obj` in one PDF and `57 0 obj` in another, with a different dictionary. The object header and dictionary stay in the skeleton, and because every other byte stays in place, the cross-reference offsets in the rebuilt file are unchanged and need no rewriting. A wrong guess at a stream boundary only loses sharing: restore splices the exact cut bytes back and checks the CRC-32.

## Layers

| Layer   | Path           | Responsibility                                                                                                        |
| :------ | :------------- | :-------------------------------------------------------------------------------------------------------------------- |
| Core    | `src/core/`    | Varints and the SHA-256 length constant.                                                                              |
| ZIP     | `src/zip/`     | Central Directory and local-header scanner, `PartCatalog`, part classification.                                       |
| PDF     | `src/pdf/`     | Stream-body scanner and dictionary classification.                                                                    |
| Archive | `src/archive/` | Part layouts, two-pass create, `NZP1` encoding, streaming ZIP writer, streaming restore, extract/verify/info/analyze. |
| CLI     | `src/cli/`     | commander commands over the archive API.                                                                              |

## Safety net

- Every restored file is verified against its original size and CRC-32, and against its SHA-256 when that digest was stored.
- `createPrunedArchive` verifies the finished archive before renaming it into place (unless `verify: false`).
- Standard unzip tools see compression method `0xD0` (208) and refuse to extract the skeleton bytes instead of producing corrupt files.

## Benchmark

`pnpm run bench:florida-laws` compares standard ZIP (Deflate 6), NeoZip (zstd 7) and neozip-prune. Results on an Apple Silicon Mac, Node 24:

| Set                   |   Input | ZIP (Deflate 6) | neozip-prune | Saving | Create |
| :-------------------- | ------: | --------------: | -----------: | -----: | -----: |
| 253 Florida Laws DOCX | 17.3 MB |        16.47 MB |      8.65 MB |  47.4% |  1.11 s |
| 253 Florida Laws PDFs | 17.1 MB |        16.26 MB |      7.50 MB |  53.9% |  4.06 s |

The PDF archive is a 6.35 MB Flate pack plus 1.04 MB of skeletons. Create includes the preset check and a full rebuild; the rebuild alone is about 1 second. Whole-stream matching on this set finds only 1.77 MB of identical bodies, 1.73 MB of them fonts, which is why the pack stores inflated bytes instead.

## PDF Flate pack (`matchMode = 0x03`)

**Experimental. Use it for testing only.** The measurements below are from the Florida Laws test set, one PDF producer. Do not treat this path as ready for archives you need to keep.

Whole-stream matching leaves subsetted font programs untouched, because a few different glyphs change the stream's CRC-32. With `unpack` (default), Deflate/Flate bodies that zlib-exact (18 pako presets) or bundled preflate WASM can rebuild are stored inflated in `META-INF/PRUNE/FLATE.NZFP` as NZFP v2 (class-grouped, block-indexed). PDF font programs stay FastCDC-split; other streams and ZIP members stay whole pieces. Extract rebuilds the original raw deflate. Encrypted PDFs and members that fail round-trip or size caps stay stored. Skeletons of any size use chunked zstd/deflate frames (`FLAG_SKELETON_CHUNKED`).

zstd level 19 on that pack is about 0.5 MB smaller and costs about 14 seconds, so the writer stays at level 10.

## Integration

neozip-cli can call `extractPrunedArchive` or `verifyPrunedArchive` when it meets method `0xD0` (see [NEOZIP_APPNOTE.md](../../../NEOZIP_APPNOTE.md) §9.1.2).
