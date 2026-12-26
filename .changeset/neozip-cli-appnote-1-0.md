---
"neozip-cli": patch
---

Match NeoZip Application Note 1.0.

- `neozip -b` writes `META-INF/TOKEN.NZIP` instead of the old name `NZIP.TOKEN`, with an ISO 8601 `mintedAt`, the owner, the block number and the creation time.
- `neounzip` can verify the token or timestamp of a pruned archive.
- Upgraded timestamps record `confirmedAt`.
- `neounzip` and `neolist` name the encryption of an entry: `NeoEncrypt AES-256`, `WinZip AES-256` or `PKZIP`. NeoEncrypt entries were shown as `PKZIP`.
