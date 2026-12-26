# neozip-prune Format Specification

**Version:** 1 for `PART_CRC32`, 2 for legacy `FLATE_PACK`, 3 for `UNPACKED_SOLID` · **Status:** neozip-prune 1.0.0. `PART_CRC32` (`0x01`) and `UNPACKED_SOLID` (`0x04`) are normative. Legacy `FLATE_PACK` (`0x03`) remains readable. Method `0xD1` and Extra Field `0x034E` are required as in 0.5.0+.

This document defines how part-pruned files are stored in a NeoZip archive (`.nzip`). It extends the NeoZip Application Note **0.5.0** (the latest revision is always at [neozip.io/spec/appnote](https://neozip.io/spec/appnote)); where the two conflict on ZIP wire layout, PKWARE APPNOTE wins.

The key words **MUST**, **SHOULD** and **MAY** are used as in RFC 2119.

## 1. Overview

A pruned archive is a valid ZIP file:

```
office-docs.nzip
  Report_001.docx                         # NZP1 skeleton + Restoration Table, method 0xD0
  Report_002.docx                         # NZP1 skeleton + Restoration Table, method 0xD0, ...
  Ch_2025-005.pdf                         # NZP1: PDF with shared stream bodies cut out
  Notes.txt                               # not a ZIP or PDF: plain entry, method 93 (zstd) or 8 (deflate)
  META-INF/PRUNE/ITEMS/FONT-8A3F19C2.PRN  # shared part, method 0xD1 (payload = original part bytes)
  META-INF/PRUNE/ITEMS/STYLE-11B04D0E.PRN # shared part, method 0xD1
  META-INF/PRUNE.NZIP                     # JSON manifest with the Pruned Data Table (zstd or deflate)
```

The `matchMode` byte names how parts are matched. This version defines one mode and reserves the rest:

| `matchMode`   | Name             | Status        | Description                                                                                                                    |
| :------------ | :--------------- | :------------ | :----------------------------------------------------------------------------------------------------------------------------- |
| `0x01`        | `PART_CRC32`     | **Normative** | Whole parts matched by `(partType, crc32)`: ZIP container members (`.docx`, `.xlsx`, `.pptx`, ODF, ...) and PDF stream bodies. |
| `0x02`        | `PART_DIGEST`    | Reserved      | Parts keyed by a cryptographic digest.                                                                                         |
| `0x03`        | `FLATE_PACK`     | Legacy        | PDF Flate bodies rebuilt from inflated pieces in `META-INF/PRUNE/FLATE.NZFP` (NZFP v1). Readable; new writers prefer `0x04`. |
| `0x04`        | `UNPACKED_SOLID` | **Normative** | Deflate/Flate members unpacked via zlib-exact or preflate into NZFP v2 solid pack; NZP1 v3 kinds 0/1/2. Manifest version 3. |
| `0x05`–`0xFF` | -                | Reserved      | Future modes.                                                                                                                  |

In `PART_CRC32` a **part** is a contiguous byte range of the input that is matched and restored whole:

- in a ZIP container, a member's stored (compressed) bytes, with the CRC-32 from its Central Directory record;
- in a PDF, the body of a stream object (the bytes between the end-of-line after `stream` and the end-of-line before `endstream`), with the CRC-32 of those bytes.

The phases are:

- **Pass 1 (scan):** for a ZIP container the writer reads only the End of Central Directory and Central Directory, so no member payload is read. A PDF records no checksums, so the writer reads it once, front to back, and computes each stream body's CRC-32. Either way only `(partType, crc32)` counts are kept.
- **Pass 2 (stream and prune):** each input is streamed once. A part whose `(partType, crc32)` occurs more than once across the inputs is stored **once** under `META-INF/PRUNE/ITEMS/` with **no size limit**, cut out of each document, and listed in the archive's **Pruned Data Table** (`META-INF/PRUNE.NZIP`) and the document's **Restoration Table** (`NZP1`).
- **Extract (rebuild):** the reader streams the skeleton and splices each removed part back from `META-INF/PRUNE/ITEMS/`. Rebuilding is the same for ZIP and PDF parts.

All integers in binary structures are unsigned. **varint** means unsigned LEB128 (7 bits per byte, least significant group first, high bit = continuation), limited to 2^53 − 1.

## 2. Content entries

### 2.1 Part-pruned entries (ZIP containers and PDFs)

| Field                | Value                                                                                                                                                  |
| :------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| File name            | Original relative path (UTF-8; general-purpose bit 11 set when non-ASCII). **MUST NOT** be absolute, contain `..` segments, or start with `META-INF/`. |
| Compression method   | **`0xD0` (208), PRUNE** (proposed NeoZip assignment). Shared parts use **`0xD1` (209), PRUNE-ITEM** (§4).                                              |
| Compressed size      | Size of the stored `NZP1` payload.                                                                                                                     |
| Uncompressed size    | Size of the **rebuilt** file.                                                                                                                          |
| CRC-32               | CRC-32 of the **rebuilt** file. This is the integrity check of the restored file.                                                                     |
| Extra Field `0x034E` | **Required.** Real compression method of the stored payload (skeleton codec: 0 / 8 / 93). See §2.3.                                                    |
| Extra Field `0x014E` | 32-byte SHA-256 of the **rebuilt** file. Present only when the writer was asked for SHA-256, or is recording digests for an archive Merkle root.      |
| Last-modified time   | Original file's modification time.                                                                                                                     |

### 2.3 Extra Field `0x034E` (prune real method)

NeoZip “N” family Extra Field. Present on every method `0xD0` and `0xD1` entry so tools can report the payload codec without parsing NZP1, and so future codecs stay discoverable while LO/CEN keep the prune method IDs.

```
Header ID   = 0x034E
Data Size   = 4
version     u8 (= 1)
reserved    u8 (= 0)
realMethod  u16LE   ; ZIP method of the stored payload bytes (0 store, 8 raw deflate, 93 zstd, …)
```

For `0xD0`, `realMethod` is the skeleton codec (same meaning as NZP1 flags bits 0/1, or 0 when the skeleton is raw). For `0xD1`, it is how the shared-part bytes are encoded in the archive (0 today; may be 8/93 if parts are compressed later). Readers that do not understand a `realMethod` value **MUST** fail the entry rather than guessing.

Tools that do not implement PRUNE see an unknown compression method and **MUST** report an unsupported-method error rather than writing the `NZP1` bytes as the file.

CRC-32 and size always describe the rebuilt file. When `0x014E` is present, v0 Merkle leaves and digest stamping can use it directly. A writer that is not calculating a Merkle root omits it.

A v1 Merkle leaf is `SHA-256(0x00 || rebuilt bytes)`, so a v1 root is calculated by rebuilding each entry as a stream and hashing the result, not from `0x014E` or from the stored bytes. The root of a pruned archive therefore equals the root of a standard ZIP that holds the same files under the same names. `neozip-prune/blockchain` provides this (`pruneMerkleRoot`). Proof sidecars under `META-INF/` are appended after the existing entries and are not leaves.

### 2.2 Plain entries (everything else)

An input that is neither a ZIP container nor a PDF, whose ZIP layout cannot be read, or that has no part shared with another input, is stored as an ordinary NeoZip entry with the original file's CRC-32 and size. The reference writer uses compression method 93 (zstd, NeoZip APPNOTE §9.1.1) by default, or method 8 (raw deflate) when deflate is requested. Any ZIP or NeoZip reader extracts it. The manifest records the reason it was not part-pruned, and its SHA-256 when that digest was requested.

## 3. `NZP1` payload and Restoration Table

```
nzp1     = magic "NZP1" (4 bytes)
           version u8 (= 1)
           matchMode u8 (= 0x01 PART_CRC32)
           flags u8 (bit 0: skeleton is zstd-compressed; bit 1: skeleton is deflate-compressed; bit 2: rebuiltSha256 is omitted; other bits MUST be 0; bits 0 and 1 MUST NOT both be set)
           rebuiltSize varint
           rebuiltCrc32 u32LE
           rebuiltSha256 (32 bytes; absent when bit 2 is set)
           restorationCount varint
           restorationEntry*
           skeletonSize varint
           skeletonBytes (skeletonSize bytes; a zstd frame when bit 0 is set, a raw deflate stream when bit 1 is set, else raw)

restorationEntry =
           skeletonOffset varint      ; offset in the uncompressed skeleton where the part is spliced
           partType u8                ; see §3.1
           crc32 u32LE                ; ZIP: the member's CRC-32 from the Central Directory; PDF: CRC-32 of the stream body
           method u16LE               ; ZIP: the member's compression method (0 or 8); PDF: 0
           compressedSize varint      ; length of the part bytes spliced at skeletonOffset
           uncompressedSize varint    ; ZIP: the member's uncompressed size; PDF: equal to compressedSize
           nameLength varint
           name (nameLength UTF-8 bytes) ; ZIP: member name; PDF: "<num> <gen> obj", or "@<offset>"
```

The **skeleton** is the original document with the bytes of every restored part removed. In a ZIP container, local headers, data descriptors, unshared members, the Central Directory and the EOCD remain, in order. In a PDF, object headers, dictionaries, the `stream`/`endstream` keywords, unshared streams, cross-reference data and the trailer remain, so no offset in the rebuilt file changes. The reference writer compresses skeletons up to 4 MiB with the selected algorithm (zstd by default, or raw deflate) when that makes them smaller, and stores larger skeletons raw so they can be streamed. A reader that does not know bit 1 MUST reject the entry.

### 3.1 Part types

| Code | Name        | Matched container members                                                                                    |
| :--- | :---------- | :----------------------------------------------------------------------------------------------------------- |
| `0`  | `font`      | `fonts/`, `.ttf`, `.otf`, `.odttf`, `.woff`, `.woff2`                                                        |
| `1`  | `image`     | `media/`, `Pictures/`, `Thumbnails/`, `thumbnail.*`, `.png`, `.jpg`, `.jpeg`, `.gif`, `.tif`, `.bmp`, `.svg` |
| `2`  | `style`     | `styles.xml`, `numbering.xml`, `fontTable.xml`                                                               |
| `3`  | `theme`     | `theme/*.xml`                                                                                                |
| `4`  | `metadata`  | `docProps/*`, `meta.xml`                                                                                     |
| `5`  | `structure` | `[Content_Types].xml`, `_rels/*`, `settings.xml`, `webSettings.xml`, and other structural parts              |
| `6`  | `content`   | `word/document.xml`, headers/footers/notes, `xl/worksheets/*`, `xl/sharedStrings.xml`, `ppt/slides/*`        |

PDF streams are typed from their dictionary:

| Name        | PDF stream dictionary                                                                      |
| :---------- | :----------------------------------------------------------------------------------------- |
| `font`      | `/Length1`, `/Length2` or `/Length3`, or `/Subtype /Type1C`, `/CIDFontType0C`, `/OpenType` |
| `image`     | `/Subtype /Image`                                                                          |
| `metadata`  | `/Type /Metadata`                                                                          |
| `style`     | ICC profiles: `/N 1`, `3` or `4` with no `/Type` or `/Subtype`                             |
| `structure` | `/Type /XRef`, `/Type /ObjStm`                                                             |
| `content`   | everything else (page contents, form XObjects, ...)                                        |

The part type only separates the key space and labels reports. A ZIP member and a PDF stream with the same type and identical bytes, such as a JPEG stored with method 0 in a `.docx` and embedded with `/DCTDecode` in a PDF, are one shared part.

### 3.2 Streaming rebuild

1. Sort the `restorationEntry` records by `skeletonOffset`.
2. Stream the skeleton from offset 0. Whenever the cursor reaches a `skeletonOffset`, stream the shared part `META-INF/PRUNE/ITEMS/<TYPE>-<CRC32>.PRN` (found through the Pruned Data Table) into place. Its length **MUST** equal `compressedSize`.
3. Keep a running CRC-32 over the output and check it, and the total size, against `rebuiltCrc32`. When `rebuiltSha256` and Extra Field `0x014E` are present, check the SHA-256 too; the two fields MUST agree. A mismatch fails the entry, which **MUST NOT** be written as a valid file.

There is no limit on the size of a shared part or a rebuilt document. A restored `PART_CRC32` part is always the original stored bytes: Office applications accept only Stored (0) and Deflate (8) members, so those parts are never recompressed.

### 3.3 Flate pack entries (`matchMode = 0x03`)

**Experimental. Use this mode for testing only.** It has been checked on a few PDF producers. Do not use it for archives you need to keep.

A PDF entry whose Flate streams are recompressed uses NZP1 version **2** and `matchMode` `0x03`. Version 1 readers MUST reject it. ZIP members in the same archive stay version 1 / `0x01`.

The restoration record gains a leading `kind` byte:

```
restorationEntry =
           skeletonOffset varint
           kind u8                    ; 0 = stored part (§3), 1 = rebuilt Flate body
           partType u8
           crc32 u32LE                ; kind 0: as in §3. kind 1: CRC-32 of the raw deflate body
           method u16LE               ; kind 0: as in §3. kind 1: 8
           compressedSize varint      ; kind 1: length of the raw deflate body spliced at skeletonOffset
           uncompressedSize varint    ; kind 1: length of the inflated bytes
           nameLength varint
           name (nameLength UTF-8 bytes)
           ; kind 1 only:
           pieceCount varint
           piece*

piece =    flags u8                   ; 0 = pack chunk, 1 = inline bytes. Other bits MUST be 0
           ; flags 0: sha256 (32 bytes) of the inflated piece in META-INF/PRUNE/FLATE.NZFP
           ; flags 1: length varint, then that many inflated bytes
```

The skeleton keeps the two-byte zlib header and the Adler trailer. Kind 1 splices only the raw deflate between them. The reference writer accepts a Flate body only when deflating its inflated bytes with pako 2.2.0 at level 1, window bits 15, memory level 8 and strategy 0 reproduces that raw deflate. Font programs are split with FastCDC (minimum 256, average 1024, maximum 8192) before hashing; every other stream is one piece. Pieces shorter than 256 bytes are inline. A stream the preset does not reproduce stays in the skeleton, and a non-Flate stream shared with another document is still a kind 0 record.

On extract the reader concatenates the pieces, deflates them with that same preset, and checks the length and CRC-32 of the raw deflate, then the rebuilt file's size and CRC-32. A mismatch MUST fail the entry.

## 4. Shared parts (`META-INF/PRUNE/ITEMS/`)

Each shared part is one ZIP entry named `META-INF/PRUNE/ITEMS/<TYPE>-<CRC32>.PRN`, where `<TYPE>` is the uppercase part type name and `<CRC32>` the part's `crc32` as 8 uppercase hex digits. Compression method is **`0xD1` (209), PRUNE-ITEM** (proposed NeoZip assignment). The payload is still the part's bytes exactly as they appeared in the first document that contained it (a member's stored bytes, or a PDF stream body); compressed size equals uncompressed size when `realMethod` is 0. Method `0xD1` marks the entry as a prune sidecar so stock tools and naive extractors refuse it instead of treating it as a regular stored file. Extra Field **`0x034E`** **MUST** be present with `realMethod` describing the payload encoding (0 today).

### 4.1 Flate pack (`META-INF/PRUNE/FLATE.NZFP`)

Written, with ZIP method 0, when at least one PDF Flate body was accepted under §3.3. The ZIP payload is:

```
nzfp = magic "NZFP" (4 bytes)
       version u8 (= 1)
       flags u8 (bit 0: payload is a zstd frame; other bits MUST be 0)
       count varint
       index: count * (sha256 (32 bytes) | length varint)
       payloadSize varint
       payload (payloadSize bytes; zstd of the concatenated chunk bytes when bit 0 is set)
```

Chunks are in first-seen order. `length` is the inflated piece size. The reference writer uses zstd level 10. A reader finds a piece by the SHA-256 in the restoration record and MUST reject a pack whose payload length does not match the index.

## 5. Manifest (`META-INF/PRUNE.NZIP`)

UTF-8 JSON, compression method 0, 8, or 93 (NeoZip APPNOTE §9.1.1). The reference writer uses the same algorithm as its plain entries: zstd (93) by default, or raw deflate (8) when deflate is requested. Readers **MUST** decompress it with the method in its central-directory header, and **MUST** discover it with ASCII case-insensitive matching (APPNOTE §2.4).

| Field         | Type   | Description                                                                                                                  |
| :------------ | :----- | :--------------------------------------------------------------------------------------------------------------------------- |
| `format`      | string | `"neozip-prune"`                                                                                                             |
| `version`     | number | `1` for `PART_CRC32` archives. `2` when a Flate pack is present; readers that only know version 1 MUST reject it.            |
| `tool`        | string | Writer name and version                                                                                                      |
| `createdAt`   | string | ISO-8601 time                                                                                                                |
| `method`      | number | `208`                                                                                                                        |
| `matchMode`   | number | `1` (`PART_CRC32`) on version 1. `3` (`FLATE_PACK`) on version 2.                                                            |
| `flatePack`   | object | Version 2 only: `{ storeName, method, compressedSize, uncompressedSize, chunks }` for `META-INF/PRUNE/FLATE.NZFP`.           |
| `hash`        | string | `"sha256"` when entry digests are stored. Absent otherwise.                                                                  |
| `prunedItems` | array  | The **Pruned Data Table**: `{ type, crc32, storeName, method, compressedSize, uncompressedSize, refCount }` per shared part. |
| `entries`     | array  | Per content entry: `{ name, size, sha256?, mode, storedSize, stats?, restoredParts?, reason? }` (informative).               |

`entries[].mode` is `"parts"` for `NZP1` entries and `"plain"` for plain entries; `restoredParts` repeats the entry's Restoration Table, and `reason` says why a plain entry was not part-pruned. `entries[].stats` is present for `parts` entries:

| Field            | Type   | Description                                                                                                 |
| :--------------- | :----- | :---------------------------------------------------------------------------------------------------------- |
| `container`      | string | `"zip"` or `"pdf"`.                                                                                         |
| `parts`          | number | ZIP members with stored bytes, or PDF stream bodies of at least the writer's minimum part size.             |
| `duplicateParts` | number | Parts removed because an earlier document stored the same part.                                             |
| `duplicateBytes` | number | Bytes of those parts.                                                                                       |
| `keptDuplicates` | number | Parts with a known `(partType, crc32)` kept in the skeleton because their bytes differ from the saved part. |

Unknown fields **MUST** be ignored.

## 6. Writing (informative)

Office Open XML (`.docx`, `.xlsx`, `.pptx`), OpenDocument (`.odt`, `.ods`, `.odp`, `.odg`), EPUB, JAR and plain `.zip` files are ZIP containers. Documents made by the same tool share many internal files (`word/fonts/*`, `word/styles.xml`, `word/theme/theme1.xml`, `word/media/*`, relationships, thumbnails).

PDFs from one producer can repeat whole font programs, images, ICC profiles and form XObjects. Each object's number and dictionary differ between files, so only the stream body is the part.

1. **Pass 1, scan.**
   - ZIP: read the EOCD, the optional Zip64 EOCD and the Central Directory; classify each member by name into a part type.
   - PDF: read the file once in fixed-size buffers. For each `stream` keyword that follows a dictionary, take the body length from a direct `/Length` when `endstream` follows it, otherwise search for `endstream`; classify the stream from its dictionary and compute the body's CRC-32. The reference writer skips bodies under 256 bytes, which cost more as shared items than they save.
   - Count occurrences of each `(partType, crc32)`. Memory grows only with the number of distinct pairs.
2. **Pass 2, streaming prune.** Stream each input in fixed-size buffers. For a part whose `(partType, crc32)` occurred more than once:
   - on its first occurrence, stream its bytes to `META-INF/PRUNE/ITEMS/<TYPE>-<CRC32>.PRN` and add a row to the Pruned Data Table;
   - on later occurrences, confirm that the method, sizes and bytes equal the saved part (the reference writer compares SHA-256). If they do not, keep the part in the skeleton; a CRC-32 collision is never merged;
   - otherwise cut the part's bytes out of the skeleton and add a `restorationEntry`.
3. Write the `NZP1` entry, then the manifest last.

A writer's PDF scan does not have to be exact. A misread stream boundary can only reduce sharing: the rebuilt file is the skeleton with the exact cut bytes spliced back, and it is checked against its CRC-32.

## 7. Security considerations

- Rebuilt files are checked against their recorded size and CRC-32, and against SHA-256 (`0x014E`) when it was stored, so a corrupt or malicious shared part cannot make a reader accept wrong data; it can only make entries fail.
- Readers **MUST** apply the entry-name rules of §2.1 when extracting (no absolute paths, no `..`).
- Extraction streams to disk in fixed-size buffers, so a hostile archive cannot force a large allocation through a large part or skeleton (a compressed skeleton is limited by the writer to 4 MiB).
