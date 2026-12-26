---
"neozip-blockchain": minor
---

Match NeoZip Application Note 1.0.

- New timestamp submissions record the timestamp registry address in `contractAddress`, not the NFT contract address.
- Tokens on the earlier Base Mainnet contract (v2.10) can be verified again.
- New token metadata has an ISO 8601 `mintedAt` and the `owner`. `mintDate` is still written.
- `creationTimestamp` is no longer replaced by the block number when token metadata is read, and the old string `timestamp` is accepted as `mintedAt`.
- `parseAccessMetadata` and its browser version apply the same checks. They reject an unknown `scheme`, an empty recipient list, and mixed identity types in version 1.0 metadata. `EncryptionScheme` includes `zipstamp-hybrid`.
- `VERSION`, `NEOZIP_BLOCKCHAIN_INFO.version` and the `proVersion` in `ACCESS.NZIP` match the package version. `NEOZIP_BLOCKCHAIN_INFO.releaseDate` is removed.
- Wallet setup accepts every supported network name and fails on an unknown one. Before, names such as `base-mainnet` silently connected to Base Sepolia. The retired `base-goerli` entry is removed from `NETWORKS`.
- A recipient whose public key was recorded with a `0x` prefix can decrypt the archive.
