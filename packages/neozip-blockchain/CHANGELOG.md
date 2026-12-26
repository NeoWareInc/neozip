# neozip-blockchain

## 2.0.0

### Minor Changes

- 4587ea8: Match NeoZip Application Note 1.0.

  - New timestamp submissions record the timestamp registry address in `contractAddress`, not the NFT contract address.
  - Tokens on the earlier Base Mainnet contract (v2.10) can be verified again.
  - New token metadata has an ISO 8601 `mintedAt` and the `owner`. `mintDate` is still written.
  - `creationTimestamp` is no longer replaced by the block number when token metadata is read, and the old string `timestamp` is accepted as `mintedAt`.
  - `parseAccessMetadata` and its browser version apply the same checks. They reject an unknown `scheme`, an empty recipient list, and mixed identity types in version 1.0 metadata. `EncryptionScheme` includes `zipstamp-hybrid`.
  - `VERSION`, `NEOZIP_BLOCKCHAIN_INFO.version` and the `proVersion` in `ACCESS.NZIP` match the package version. `NEOZIP_BLOCKCHAIN_INFO.releaseDate` is removed.
  - Wallet setup accepts every supported network name and fails on an unknown one. Before, names such as `base-mainnet` silently connected to Base Sepolia. The retired `base-goerli` entry is removed from `NETWORKS`.
  - A recipient whose public key was recorded with a `0x` prefix can decrypt the archive.

### Patch Changes

- Updated dependencies [6bc4921]
  - neozipkit@1.7.0

## 1.6.4

### Patch Changes

- 2a40529: Integrity checks are now enforced. `ZipReaderNode`, `ZipReaderBrowser` and neozip-wiki check an entry's SHA-256 when it has one, and its CRC-32 only when it does not, matching extraction. In neozip-wiki, `VerifyPayloadResult.crcOk` is absent when CRC-32 was not checked. `neozip extract` and `neozip test` exit with status 87 when an archive no longer matches its timestamp or token, and extract refuses before writing (`--skip-blockchain` overrides). Extract exits with status 1 when any entry fails, instead of 0. Directory entries are no longer Merkle leaves; proofs that included them still verify. Creating, stamping and overwriting files now works when the temp directory is on another disk.
- 2a40529: neozipkit 1.6.4 makes browser SHA-256 synchronous, reads and writes central-directory comments in PKWARE order, and reserves META-INF/ACCESS.NZIP and META-INF/PRUNE.NZIP. neozip-blockchain 1.6.4 adds browser recipient encryption and an in-memory sidecar writer. Repository links now point at NeoWareInc/neozip.
- Updated dependencies [2a40529]
- Updated dependencies [2a40529]
  - neozipkit@1.6.4
