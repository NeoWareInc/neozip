# NeoZip Application Note 1.0.0 readiness

Application Note **0.99.0** (root `NEOZIP_APPNOTE.md`) is the pre-release of
the first open-source Application Note. This file lists every place where code in
this monorepo currently contradicts 0.99.0. Each item must be fixed (or the spec
text deliberately changed) before the spec is published as **1.0.0**. Paths are
relative to `packages/<package>/` unless stated otherwise.

Delete this file when 1.0.0 is released.

## Core container, manifest and integrity

No open items here or in the other areas (ZipWiki, part pruning, blockchain and
encryption). Every item found in the review was fixed in code, or settled by a
change to the Application Note. The changesets in `.changeset/` describe the fixes.

## Settled without a code fix

### neozipkit

- **`specVersion` stays `"0.3.0"`** in new manifests. It names the minimum
  revision a reader needs, and nothing in the manifest needs a later one (§4.1).
- **Readers accept any parseable `createdAt`.** Writers now emit RFC 3339 UTC.
- **The default method differs by API** (streaming writers Deflate,
  `buildZipBuffer` Zstandard). Changing it would change existing callers' output.
- **WinZip AES-128 and AES-192 are not implemented.** Readers report
  "Unsupported AES strength", as §9.2.2 requires.

### neozip-wiki

- **Fetching an origin that has no recorded checksum or size** still writes the
  file and reports it as not verified. §7.1.1.2 rule 5 now says so.
- **Existing packages are not rewritten.** A package that already has build-host
  paths in its cards keeps them until it is built again.
- **Packages with the pre-0.2 `codex` root** can be read but not updated.

### neozip-cli

- **`neozip` and `neounzip` do not create or open recipient-encrypted archives**
  (`META-INF/ACCESS.NZIP`). §9.3 makes this optional. `neozip-mcp` and the
  `neozip-blockchain` library support it.
- **The `.OTS` names stay in the reserved list.** They are recognized and removed
  on read. Nothing writes them.
- **The default extension is already `.nzip`.** The earlier finding was out of date.

### neozip-blockchain

- **The Base Sepolia timestamp registry is `0x3CFc…41b4`**, the one the deployed
  NFT contract was built with. `NZIP-TimestampReg-v0.90.json` records a later
  deployment that the packages do not use. `contracts/DEPLOY-V2.51.md` says so.
  Confirm which registry the Token Service submits to before 1.0.0.
