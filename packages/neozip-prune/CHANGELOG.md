# neozip-prune

## 2.0.0

### Minor Changes

- 433e709: Match NeoZip Application Note 1.0.

  - Archives with Zstandard entries declare "version needed to extract" 6.3 instead of 2.0, and stored entries 1.0.
  - An archive that has two entries with the same name, or two `META-INF/` names that differ only in letter case, is rejected as malformed. Content files whose names differ only in letter case no longer get mixed up.
  - An archive with method 208 or 209 entries but no `META-INF/PRUNE.NZIP` is rejected as malformed.
  - A pruned entry fails when its ZIP CRC-32 differs from the CRC-32 in its `NZP1` header.
  - A plain entry is checked against the SHA-256 in its ZIP header when the manifest has none.
  - The solid pack stores a block raw when Zstandard does not make it shorter. A block whose compressed length happened to equal its raw length could not be read back. Archives that have such a block can now be read.
  - `PRUNE.NZIP` records the length of each preflate blob (`reconBytes`) instead of a copy of its bytes, which makes the manifest smaller.
  - The reserved recon blob form (`reconFlags` 0) is rejected with a clear error, and `RestorationTableEntry.reconBlobId` is gone.
  - New exports `MemberIndex` and `loadMemberIndex`. Breaking for direct callers of `restoreNzp1Entry`: `MemberLocation` has a required `crc32`, and `members` is a `MemberIndex`.

### Patch Changes

- Updated dependencies [4587ea8]
- Updated dependencies [6bc4921]
  - neozip-blockchain@2.0.0
  - neozipkit@1.7.0

## 1.0.1

### Patch Changes

- 2a40529: Ship the full Apache License 2.0 text and upstream notice for the bundled preflate WebAssembly build.
- 2a40529: Republish from the NeoZip monorepo under the MIT license, with a LICENSE file in the tarball. npm cannot replace the earlier UNLICENSED 1.0.0 and 0.1.0 releases.
- Updated dependencies [2a40529]
- Updated dependencies [2a40529]
  - neozipkit@1.6.4
  - neozip-blockchain@1.6.4

## Unreleased

## 1.0.0 - 2026-12-13

- **Format v3 (`matchMode` `0x04` `UNPACKED_SOLID`).** Deflate/Flate members that zlib-exact (18 presets) or bundled preflate WASM can rebuild are stored inflated in `META-INF/PRUNE/FLATE.NZFP` as NZFP v2 (class-grouped, block-indexed solid pack). NZP1 v3 restoration kinds: 0 stored part, 1 zlib-exact (`presetId`), 2 preflate (`reconBlob`). Readers still accept v1 (`0x01`) and v2 (`0x03`) archives.
- Uncapped chunked skeleton compression (`FLAG_SKELETON_CHUNKED`): large skeletons use independent zstd/deflate frames so restore stays streaming.
- Create options: `unpack` (default true), `pdf` (default true), `threads`, `maxMemberBytes`, `maxInflatedBytes`, `onProgress`. CLI: `--pdf`/`--no-pdf`, `--unpack`/`--no-unpack`, `--threads`, `--max-member-mb`.
- Expanded ZIP classifiers (ODF, EPUB, JAR/APK/XPI/CRX, Android) and CRX3 `Cr24` prefix handling. Encrypted PDFs stay whole.
- Bundled `preflate.wasm` (Apache-2.0 via zthaw-preflate / preflate-rs) with optional `worker_threads` pool; ASAR-safe via compiled `WebAssembly.Module` + eval bootstrap.
- `build:publish` requires `dist/flate/preflate.wasm`. Rebuild with `pnpm run build:preflate`.

## 0.6.0 - 2026-11-29

- New subpath `neozip-prune/blockchain`: Merkle roots, in-place proof sidecars and Token Service proofs for pruned archives. No wire-format change. Importing `neozip-prune` itself does not load the blockchain code.
- `pruneMerkleRoot` and `pruneMerkleLeaves` calculate the APPNOTE section 7.4 v1 root by rebuilding each entry as a stream and hashing the rebuilt bytes. Nothing is written to disk. The root equals the root of a standard ZIP that holds the same files under the same names. `isPrunedArchive` detects a prune layout from the Central Directory.
- `appendStoredEntry`, `removeTrailingEntries` and `writeProofSidecars` change only the tail of an archive: the new entry, the old Central Directory records (copied byte-for-byte, so Extra Fields `0x034E` and `0x014E` and the archive comment survive) and a new end record. ZIP64 is supported, a failed write rolls the tail back, and there is no size limit.
- `stampPrunedArchive`, `mintPrunedArchive`, `mintPrunedTimestampProof`, `upgradePrunedTimestamp` and `verifyPrunedProofs` wrap neozip-blockchain's `stampArchive`, `mintDirect`, `mintTimestampProof`, `upgradeTimestamp` and `verifyArchive` with the pruned-aware root. They work on any ZIP.
- `neozip-blockchain` `^1.6.3` is an optional peer dependency, needed only for `neozip-prune/blockchain`.

## 0.5.0 — 2026-11-21

- **Breaking wire format.** Each part-pruned file is a method `0xD0` entry whose payload is an `NZP1` record: the Restoration Table is the extract recipe for that file, followed by the skeleton. Shared parts are method `0xD1` (PRUNE-ITEM), not method 0. Extra Field `0x034E` is required on every `0xD0` and `0xD1` entry and names the real payload method (`realMethod` 0, 8, or 93). A reader needs no extra options: the local header, `0x034E`, and `NZP1` define the rebuild.
- 0.5.0 does not read archives written by 0.1.0 or 0.2.0. Those readers cannot read a 0.5.0 archive.
- Library option `pdf: false` stores each PDF as a plain file. The default still part-prunes PDF streams. The experimental Flate pack is unchanged.

## 0.2.0 — 2026-11-20

- File SHA-256 is stored only when `create` is asked for it (`--sha256` or `sha256: true`) or a Merkle root is being recorded (`--merkle` or `merkle: true`). Otherwise Extra Field `0x014E`, the NZP1 `rebuiltSha256`, and the manifest digest are omitted (NZP1 flags bit 2). Restore checks CRC-32 and size, and checks SHA-256 when those fields are present.
- **Experimental, for testing only.** PDF Flate streams that one pinned zlib preset reproduces are stored inflated in `META-INF/PRUNE/FLATE.NZFP` (`matchMode` `0x03`, manifest version 2, NZP1 version 2). Font programs are cut into pieces so subsetted fonts share what they have in common; other streams are one piece each. Extract deflates them back to the original bytes. This path has been checked on a few producers and is not for archives you need to keep. Office documents stay on `PART_CRC32` (manifest version 1), including when they share a stored image with a PDF. Streams the preset does not reproduce stay stored.
- `create` accepts `--compression deflate` (library option `compression: 'deflate'`). Plain entries, small skeletons and the manifest then use raw deflate (method 8) instead of zstd. The default remains zstd. Shared parts stay stored. An NZP1 skeleton compressed with deflate sets flags bit 1; readers that only know bit 0 reject that entry.

## 0.1.0

### Initial release

- Moved into the neozipkit monorepo as `packages/neozip-prune`. It was developed as the unreleased `neozip-dedupe`; every name stored inside archives uses PRUNE (`META-INF/PRUNE.NZIP`, `META-INF/PRUNE/`, format `neozip-prune`, method `0xD0` PRUNE). No archive was ever written with the old names.
- Two-pass streaming part pruning for ZIP-based documents (`matchMode = 0x01 PART_CRC32`): Pass 1 reads only Central Directories and records `(partType, crc32)`; Pass 2 stores each shared part once under `META-INF/PRUNE/ITEMS/` and writes each document as an `NZP1` skeleton plus Restoration Table. No size limit; repeated parts are confirmed by SHA-256 so a CRC-32 collision is never merged.
- PDFs are part-pruned under the same `PART_CRC32` mode: Pass 1 reads each PDF once and lists its stream bodies with a part type from the dictionary and a computed CRC-32; shared bodies are cut out and restored like ZIP members, so the cross-reference offsets never change. A part can be shared between a `.docx` and a PDF when the bytes are identical.
- Files that are neither ZIP containers nor PDFs, and files with no part shared with another input, are stored as plain zstd entries.
- Manifest entries report `stats` (`container`, `parts`, `duplicateParts`, `duplicateBytes`, `keptDuplicates`) for both containers.
- Streaming extract and verify: every restored file is checked against its size, CRC-32 and SHA-256.
- CLI: `analyze`, `create`, `extract`, `verify`, `info`.
- The earlier sub-file chunking design (FastCDC chunks, `NZR1` recipes, `NZPK1` packs, `.nzpool` shared pools and the PDF/generic codecs) was removed before release.
