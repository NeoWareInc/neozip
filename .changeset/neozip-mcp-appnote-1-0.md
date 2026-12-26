---
"neozip-mcp": minor
---

Match NeoZip Application Note 1.0.

- Upgrading a timestamp removes the pending `TS-SUBMIT.NZIP`. Adding a timestamp or token removes the sidecars it replaces and updates the manifest profiles.
- Timestamping an archive that already has a confirmed timestamp or token for the same content is refused, because it would remove that proof.
- Timestamp metadata records the timestamp registry address, never the NFT contract address.
- `META-INF/ACCESS.NZIP` is found whatever its letter case. Two entries that match are an error.
- An archive with method 208 or 209 entries but no valid `META-INF/PRUNE.NZIP` gives a clear error.
- The `wiki_*` tools say when a package has two manifests, instead of calling it "not a ZipWiki package".
