# neozip-prune format guide

This guide explains how neozip-prune stores files in a NeoZip archive (`.nzip`) and why. The normative definition of every byte is the NeoZip Application Note, section 9.1.2: [NEOZIP_APPNOTE.md](../../../NEOZIP_APPNOTE.md) in this repository, or the latest revision at [neozip.io/spec/appnote](https://neozip.io/spec/appnote). Where this guide and the Application Note differ, the Application Note wins.

## 1. Overview

A pruned archive is a valid ZIP file:

```
office-docs.nzip
  Report_001.docx                         # NZP1 entry, method 0xD0 (208, PRUNE)
  Report_002.docx                         # NZP1 entry, method 0xD0
  Ch_2025-005.pdf                         # NZP1 entry for a PDF
  Notes.txt                               # not a ZIP or PDF: plain entry, method 93 (zstd) or 8 (deflate)
  META-INF/PRUNE/ITEMS/FONT-8A3F19C2.PRN  # part shared by several files, method 0xD1 (209, PRUNE-ITEM)
  META-INF/PRUNE/FLATE.NZFP               # solid pack of unpacked Deflate data, method 0 (Store)
  META-INF/PRUNE.NZIP                     # JSON manifest with the Pruned Data Table
```

A document is cut into a **skeleton** and removed parts. Extraction streams the skeleton, puts each part back at its recorded offset, and checks the size, CRC-32 and (when recorded) SHA-256 of the result. The rebuilt file is byte-for-byte the original.

There are two ways to remove a part:

- **Shared stored part.** A ZIP member's stored bytes, or a PDF stream body, that occurs more than once across the inputs is saved once under `META-INF/PRUNE/ITEMS/`.
- **Unpacked Deflate data.** A Deflate member of a ZIP container, or a Flate stream of a PDF, is inflated and packed with similar data in `META-INF/PRUNE/FLATE.NZFP`, which compresses better. Extraction deflates it again to the exact original bytes.

## 2. Modes and versions

| `matchMode` | Name | `NZP1` / manifest version | Pack | Status |
| :---------- | :--- | :------------------------ | :--- | :----- |
| `0x01` | `PART_CRC32` | 1 | none | Written when nothing was unpacked, or with unpacking turned off. |
| `0x03` | `FLATE_PACK` | 2 | `NZFP` version 1 | Read only. Earlier experimental format for PDF Flate streams. |
| `0x04` | `UNPACKED_SOLID` | 3 | `NZFP` version 2 | Written by default when at least one Deflate or Flate body was unpacked. |

The other values are reserved. In a version 3 archive, a document from which only shared stored parts were cut may still use an `NZP1` version 1 header.

A reader rejects a version, mode, flag or kind that it does not know.

## 3. Where each layout is defined

| Structure | Application Note |
| :-------- | :--------------- |
| ZIP headers of each kind of entry, "version needed to extract", Extra Fields `0x034E` and `0x014E` | 9.1.2.2 and 7.1.2 |
| Matching modes and the fallback to version 1 | 9.1.2.3 |
| Part type codes | 9.1.2.4 |
| `NZP1` header and restoration entries (kinds 0, 1 and 2) | 9.1.2.5 |
| Skeleton encoding, including chunked frames | 9.1.2.6 |
| The 18 zlib-exact presets and preflate | 9.1.2.7 |
| `NZFP` pack, versions 1 and 2 | 9.1.2.8 |
| `PRUNE.NZIP` manifest fields | 9.1.2.9 |
| Extraction and verification steps | 9.1.2.10 |

In the source, see `src/archive/nzp1.ts`, `skeleton.ts`, `flate-pack.ts`, `manifest.ts` and `restore.ts`, and `src/flate/zlib-exact.ts` for the presets.

## 4. Extra Field `0x034E`

Every method `0xD0` and `0xD1` entry carries Extra Field `0x034E`, which names the ZIP method of the stored payload: the skeleton codec (0, 8 or 93) for `0xD0`, and 0 for `0xD1`. Tools can report the payload codec from it without parsing `NZP1`. A field whose version byte is not 1 is treated as absent, so the entry then fails.

Tools that do not implement PRUNE see an unknown compression method and report it as unsupported instead of writing the `NZP1` bytes as the file.

## 5. Part types

ZIP members are typed from their name. PDF streams are typed from their dictionary:

| Name        | PDF stream dictionary                                                                      |
| :---------- | :----------------------------------------------------------------------------------------- |
| `font`      | `/Length1`, `/Length2` or `/Length3`, or `/Subtype /Type1C`, `/CIDFontType0C`, `/OpenType` |
| `image`     | `/Subtype /Image`                                                                          |
| `metadata`  | `/Type /Metadata`                                                                          |
| `style`     | ICC profiles: `/N 1`, `3` or `4` with no `/Type` or `/Subtype`                             |
| `structure` | `/Type /XRef`, `/Type /ObjStm`                                                             |
| `content`   | everything else (page contents, form XObjects, ...)                                        |

The part type only separates the key space and labels reports. A ZIP member and a PDF stream with the same type and identical bytes, such as a JPEG stored with method 0 in a `.docx` and embedded with `/DCTDecode` in a PDF, are one shared part.

## 6. Skeletons

The skeleton keeps everything that was not cut. In a ZIP container that is the local headers, data descriptors, remaining members, Central Directory and EOCD. In a PDF it is the object headers, dictionaries, remaining streams, cross-reference data and trailer. No offset in the rebuilt file changes.

The writer compresses the skeleton in independent frames of up to 1 MiB of input (`NZP1` flags bit 3), with zstd by default or raw deflate, when that makes it smaller. There is no size limit.

## 7. Rebuilding Deflate data

Deflate output depends on the program that wrote it. For each body the writer finds a recipe that gives back the exact bytes, and checks it before it uses it:

1. **zlib-exact (kind 1).** One of 18 zlib settings reproduces the body. Only the preset number is stored.
2. **preflate (kind 2).** A reconstruction blob is stored in the `NZP1` entry and describes how the body differs from what zlib would write. The manifest records only the blob's length (`reconBytes`).
3. If neither works, or they do not save space, the body stays in the skeleton.

The inflated bytes are split into pieces. Pieces under 256 bytes are stored in the `NZP1` entry. Other pieces go into the pack once, under their SHA-256. The pack groups pieces by class (XML and text, fonts, media, other) and compresses them in blocks of up to 8 MiB. A block that zstd does not make shorter is stored raw.

## 8. Merkle roots and proofs

A v1 Merkle leaf is `SHA-256(0x00 || rebuilt bytes)`, so the root is calculated by rebuilding each entry as a stream, not from `0x014E` or the stored bytes. The root of a pruned archive equals the root of a standard ZIP that holds the same files under the same names. `neozip-prune/blockchain` provides this (`pruneMerkleRoot`). Proof sidecars under `META-INF/` are appended after the existing entries and are not leaves.

## 9. Writing (informative)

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

## 10. Security considerations

- Rebuilt files are checked against their recorded size and CRC-32, and against SHA-256 (`0x014E`) when it was stored. A corrupt or malicious part can only make an entry fail.
- Extraction rejects entry names that are absolute or contain `..`.
- An archive with two entries of the same name, or `META-INF/` names that differ only in letter case, is rejected, so a second copy of a shared part cannot replace the first.
- An archive with method `0xD0` or `0xD1` entries but no `META-INF/PRUNE.NZIP` is rejected.
- Shared parts and raw skeletons are copied in fixed-size buffers. The pack and a compressed skeleton are read into memory, so memory use grows with their stored size.
