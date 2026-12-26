# neozip-blockchain

## 1.6.4

### Patch Changes

- 2a40529: Integrity checks are now enforced. `ZipReaderNode`, `ZipReaderBrowser` and neozip-wiki check an entry's SHA-256 when it has one, and its CRC-32 only when it does not, matching extraction. In neozip-wiki, `VerifyPayloadResult.crcOk` is absent when CRC-32 was not checked. `neozip extract` and `neozip test` exit with status 87 when an archive no longer matches its timestamp or token, and extract refuses before writing (`--skip-blockchain` overrides). Extract exits with status 1 when any entry fails, instead of 0. Directory entries are no longer Merkle leaves; proofs that included them still verify. Creating, stamping and overwriting files now works when the temp directory is on another disk.
- 2a40529: neozipkit 1.6.4 makes browser SHA-256 synchronous, reads and writes central-directory comments in PKWARE order, and reserves META-INF/ACCESS.NZIP and META-INF/PRUNE.NZIP. neozip-blockchain 1.6.4 adds browser recipient encryption and an in-memory sidecar writer. Repository links now point at NeoWareInc/neozip.
- Updated dependencies [2a40529]
- Updated dependencies [2a40529]
  - neozipkit@1.6.4
