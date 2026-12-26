# neozipkit

## 1.7.0

### Minor Changes

- 6bc4921: Bring NeoZipKit in line with the NeoZip Application Note 1.0.

  **Data loss fix:** `createZipFromFiles` and `writeZipEntry` with `level: 0` wrote an empty payload for any file larger than the buffer (512 KB by default). Stored files are now streamed. Archives written that way by earlier versions do not contain the data and cannot be repaired.

  `loadZipFile` opens archives whose central directory is larger than the buffer; they failed before with "Zip entry data is too small or corrupt". The new `copyEntryChunks()` copies an entry of any size without holding it in memory.

  Behaviour changes to check when upgrading:

  - Non-ASCII names are written as UTF-8 with bit 11. The Unicode Path extra (`0x7075`) is written only with `emitUnicodePath: true` (or `utf8Flag: false` in `buildZipBuffer`).
  - `META-INF/**` is never encrypted, and empty files are encrypted like any other content.
  - v0 Merkle roots cover every content entry. `declaredDigestsOnly: true` gives the old subset; verification still accepts it.
  - A reserved `META-INF` name that appears twice is an error, also from `findReservedMetaEntry`.
  - Extraction refuses absolute names and names with `..`, and encrypted entries fail with a clear error when there is no password.
  - Symbolic links are stored with the target as data, so other tools restore them.
  - `makeOriginExtra` accepts only absolute `http:`, `https:` and `file:` URIs, and omits the CRC-32 when a SHA-256 is given.

  Also fixed: version needed to extract, header and payload method mismatch, `0x5455` times, data descriptors in copied entries, malformed `0x014E` fields, CP437 names, uid and gid 0, manifest position, legacy Zstandard padding in the lightweight readers, and the exported version constants.

## 1.6.4

### Patch Changes

- 2a40529: Integrity checks are now enforced. `ZipReaderNode`, `ZipReaderBrowser` and neozip-wiki check an entry's SHA-256 when it has one, and its CRC-32 only when it does not, matching extraction. In neozip-wiki, `VerifyPayloadResult.crcOk` is absent when CRC-32 was not checked. `neozip extract` and `neozip test` exit with status 87 when an archive no longer matches its timestamp or token, and extract refuses before writing (`--skip-blockchain` overrides). Extract exits with status 1 when any entry fails, instead of 0. Directory entries are no longer Merkle leaves; proofs that included them still verify. Creating, stamping and overwriting files now works when the temp directory is on another disk.
- 2a40529: neozipkit 1.6.4 makes browser SHA-256 synchronous, reads and writes central-directory comments in PKWARE order, and reserves META-INF/ACCESS.NZIP and META-INF/PRUNE.NZIP. neozip-blockchain 1.6.4 adds browser recipient encryption and an in-memory sidecar writer. Repository links now point at NeoWareInc/neozip.
