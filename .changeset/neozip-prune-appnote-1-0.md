---
"neozip-prune": minor
---

Match NeoZip Application Note 1.0.

- Archives with Zstandard entries declare "version needed to extract" 6.3 instead of 2.0, and stored entries 1.0.
- An archive that has two entries with the same name, or two `META-INF/` names that differ only in letter case, is rejected as malformed. Content files whose names differ only in letter case no longer get mixed up.
- An archive with method 208 or 209 entries but no `META-INF/PRUNE.NZIP` is rejected as malformed.
- A pruned entry fails when its ZIP CRC-32 differs from the CRC-32 in its `NZP1` header.
- A plain entry is checked against the SHA-256 in its ZIP header when the manifest has none.
- The solid pack stores a block raw when Zstandard does not make it shorter. A block whose compressed length happened to equal its raw length could not be read back. Archives that have such a block can now be read.
- `PRUNE.NZIP` records the length of each preflate blob (`reconBytes`) instead of a copy of its bytes, which makes the manifest smaller.
- The reserved recon blob form (`reconFlags` 0) is rejected with a clear error, and `RestorationTableEntry.reconBlobId` is gone.
- New exports `MemberIndex` and `loadMemberIndex`. Breaking for direct callers of `restoreNzp1Entry`: `MemberLocation` has a required `crc32`, and `members` is a `MemberIndex`.
