# NeoZip Application Note 1.0.0 readiness

Application Note **0.99.0** (root `NEOZIP_APPNOTE.md`) is the pre-release of
the first open-source Application Note. This file lists every place where code in
this monorepo currently contradicts 0.99.0. Each item must be fixed (or the spec
text deliberately changed) before the spec is published as **1.0.0**. Paths are
relative to `packages/<package>/` unless stated otherwise.

Delete this file when 1.0.0 is released.

## Core container, manifest and integrity

Code in this repo that contradicts the normative text of `NEOZIP_APPNOTE.md` 0.99.0.
Each item names the package, what is wrong, where it is (file:line, paths relative
to `packages/<package>/`), and the section it breaks. Fix before 1.0.0.
Severity: **H** = wire/interop or integrity result differs; **M** = conformance
rule broken but limited reach; **L** = cosmetic, docs, or hygiene.

### Wire format (PKWARE records)

- **M — neozip-prune — version needed 2.0 for Zstandard entries.**
  `StreamingZipWriter` writes 20 (45 with Zip64) in local and central headers
  for every entry, including plain method 93 entries (0.99.0: 63).
  `src/archive/zip-writer.ts:129`, `src/archive/zip-writer.ts:213-214`. §9.1.
  (Values for methods 208/209 are set in §9.1.2.)

### Archive updates

- **H — neozip-cli — `neozip -d` writes an unreadable archive.**
  `deleteFromArchive` writes the remaining payloads without local headers, so
  every remaining entry fails to extract. `src/neozip/file-operations.ts:516-539`. §0.
- **H — neozip-cli — `neozip -u` drops the entries it does not update.**
  Updating one file of an archive leaves only that file in it.
  `src/neozip/createZip.ts:497-560`.

### Reserved `META-INF/` names

- **H — neozip-cli — `neozip -b` writes legacy `META-INF/NZIP.TOKEN`.**
  `addTokenMetadataDirectly` hardcodes `const tokenPath = 'META-INF/NZIP.TOKEN'`
  (mint, `--upgrade`, and neozip-blockchain already write `TOKEN.NZIP`).
  `src/neozip/createZip.ts:968`. §1.1, §1.3, §11 Core Writer.
- **M — neozip-wiki — case-sensitive manifest lookup.**
  `e.name === "META-INF/manifest.json"`; a `META-INF/MANIFEST.JSON` spelling is
  missed and duplicates are not detected. `src/archive/inventory.ts:44`,
  `src/archive/integrity.ts:168`, `src/archive/integrity.ts:190`,
  `src/archive/integrity.ts:235`. §1.3.
- **L — neozip-cli — obsolete `.OTS` names kept in the reserved list.**
  Fine for read/strip (0.99.0 allows a migration notice), but make sure nothing
  writes them. `src/archive/meta-paths.ts:32-33`, `src/archive/meta-paths.ts:63-71`. §1.1.

### Names, timestamps, platform extras

- **L — neozip-cli — dead extended-time properties.** `ntfsTime` and
  `extendedTime` are set in memory but never written to the archive, so the
  update check that reads them always falls back. neozipkit writes and reads
  `0x5455` through `universalTime`. `src/neozip/createZip.ts:589-605`,
  `src/neozip/file-operations.ts:36-39`. §9.7.

### Encryption

- **L — neozip-cli — NeoEncrypt entries labelled `PKZIP`.** Text output checks
  `aesVersion > 0` only. `src/neounzip.ts:752`, `src/neounzip.ts:1205`,
  `src/neounzip.ts:2589`, `src/neolist.ts:733` (JSON output at
  `src/neolist.ts:1001-1008` is correct).

### Other core-adjacent items

- **neozip-wiki — writes `META-INF/codex/llms.txt` / `structured.pack`**, which
  conflicts with the L4 checklist item "no AI materials under `META-INF/`".
  `src/archive/llms-txt.ts:2`, `src/archive/llms-txt.ts:28`. §1.2 / §11 L4.
- **neozip-cli — archives without an extension get `.zip`, not `.nzip`.**
  `src/neozip.ts:110`. §2.3 (SHOULD `.nzip`).

### Decided for neozipkit: no change needed

- **`specVersion` stays `"0.3.0"`** in new manifests. It names the minimum
  revision a reader needs, and nothing in the manifest needs a later one (§4.1).
- **Readers accept any parseable `createdAt`.** Writers now emit RFC 3339 UTC.
- **The default method differs by API** (streaming writers Deflate,
  `buildZipBuffer` Zstandard). Changing it would change existing callers' output.
- **WinZip AES-128 and AES-192 are not implemented.** Readers report
  "Unsupported AES strength", as §9.2.2 requires.

## ZipWiki

- **`neozip-wiki`** — When omitting an original (`primaryInPackage === false`, the default for parsed PDFs/Office/EPUB/images), `buildZipWikiOkfSources` writes the build host's local absolute filesystem path (`resolve(input.absolutePath)`) into `wiki/okf/{stem}.md` `sources[0].resource` (and copies it into `wiki/okf/topics/*.md`), violating §6.3 ("MUST NOT record raw build-host filesystem paths"); `syncOkfArchive` already accepts `allowedMissing` for omitted primaries so `relativeFromOkfRoot(zipPrimary)` or resolved `originUri` can be used instead (`packages/neozip-wiki/src/okf/yaml.ts:87-92`).
- **`neozip-wiki`** — `resolveOkfResource` only skips leading-`/` paths and `://` URIs, so a Windows absolute host path (`C:/...`) leaked into `sources[].resource` is treated as a relative archive path and fails `danglingSourcePaths` validation on pack (`packages/neozip-wiki/src/core/frontmatter.ts:314`).
- **`neozip-wiki`** — Query, search, open, and browser readers hardcode `"wiki/"`, `"wiki/okf/"`, `"wiki/okf/index.md"`, and `"wiki/parsed/"` via `BUNDLE_PATHS` instead of resolving `ai.root`, `ai.parsedDir`, `ai.okf.root`, and `ai.okf.index` from `META-INF/manifest.json` (§1.2, §3.1, §4.3, §4.4, §5.3, §6.4) (`packages/neozip-wiki/src/query/read-kind.ts:16,37-39`, `packages/neozip-wiki/src/query/search.ts:93-96,111,178,242`, `packages/neozip-wiki/src/query/evidence.ts:61-67`, `packages/neozip-wiki/src/access/open.ts:46,184-185,316,368-369,410-427`, `packages/neozip-wiki/src/browser/open.ts:147-158`).
- **`neozip-wiki`** — `lookupOrigin` / `originFromEntries` honors `ai.root` but hardcodes `${aiRoot}/parsed/` instead of using `ai.parsedDir` (`packages/neozip-wiki/src/query/origin.ts:31,51,74`).
- **`neozip-wiki`** — `AiRootName` still permits retired pre-0.2 `"codex"` on write, and manifest validation only checks `typeof ai.root === "string"` rather than enforcing `["wiki", "ai", "context"]` or rejecting mixed AI roots (§1.2, §4.3) (`packages/neozip-wiki/src/archive/nzip.ts:53,1014-1023`).
- **`neozip-wiki`** — Every manifest lookup uses exact case-sensitive `"META-INF/manifest.json"` and never rejects archives with case-colliding duplicate `META-INF/manifest.json` entries (§1.3, §4.3.1 read step 1), which also makes `neozip-mcp`'s `assertZipWikiPackage` case-sensitive (`packages/neozip-wiki/src/archive/inventory.ts:44`, `packages/neozip-wiki/src/access/open.ts:107,527`, `packages/neozip-wiki/src/browser/open.ts:127`, `packages/neozip-wiki/src/archive/integrity.ts:168`, `packages/neozip-wiki/src/browser/integrity.ts:31`, `packages/neozip-wiki/src/archive/rewrite.ts:161`).
- **`neozip-wiki`** — `findOrphanParses` explicitly skips `.assets/` entries (`if (name.includes(".assets/")) continue;`), allowing orphan `{R}/{parsedDir}/{P}.assets/**` entries to be written without a matching stored or `sourceIncluded: false` primary (§3.2, §5.2) (`packages/neozip-wiki/src/archive/nzip.ts:508`).
- **`neozip-wiki`** — `verifyPackage` checks decompression, size, CRC-32, SHA-256, and `FORBIDDEN_PACKAGE_PATHS`, but never invokes `findOrphanParses` or `neozipkit`'s `checkPairing` to report orphan parse/asset entries (§3.2) (`packages/neozip-wiki/src/access/verify.ts:25-60`).
- **`neozip-wiki`** — `normalizeParserRecords` checks `if (uses.length < primaries.length) return undefined;` against *all* primaries rather than *parsed* primaries, so any package mixing parsed documents with text or unindexed primaries fails to lift a uniform parser and leaves redundant `parser` objects on each parsed entry in `ai.primaries[]` while also writing `ai.parser` (§4.3.1, §4.5) (`packages/neozip-wiki/src/archive/nzip.ts:693`).
- **`neozip-wiki`** — `buildCatalog` checks `originUriByParsed.get(slot.parsedPath)` when `slot.manifest?.origin?.uri` is absent, missing `0x014F` origin URIs placed directly on unparsed/text primary entries `P` (`slot.parsedPath === null`) in CD-only origin mode (§7.1.1.2) (`packages/neozip-wiki/src/access/catalog.ts:148-151`).
- **`neozip-wiki`** — When reading Extra Field `0x014F` from an unparsed primary `P`, both `originFromEntries` and `openPackage` synthesize `parsedPath: "${aiRoot}/parsed/${P}.md"` even though no parse member exists in the archive (`packages/neozip-wiki/src/query/origin.ts:46`, `packages/neozip-wiki/src/access/open.ts:133`).
- **`neozip-wiki`** — In `fetchOrigin`, when an origin has `uri` only and zero recorded `crc32`, `sha256`, or `size` values (`checks.length === 0`), the function sets `verified = false` yet still writes the unverified bytes to `dest` before returning, contradicting §7.1.1.2 rule 5 (`packages/neozip-wiki/src/access/origin.ts:370-417`).
- **`neozip-wiki`** — When `updatePackage` modifies an archive and strips proof sidecars (`TOKEN.NZIP`, `TIMESTAMP.NZIP`, `TS-SUBMIT.NZIP`, `NZIP.TOKEN`), `patchManifest` removes `"tokenized"` from `manifest.profiles` but leaves stale `"timestamped"` behind (§8.6) (`packages/neozip-wiki/src/access/update.ts:595-599`).
- **`neozip-wiki`** — On `updatePackage`, `syncOkfArchive` re-renders `wiki/okf/index.md` via `renderBundleIndex` without passing `man.ai.notice` through `indexWithNotice`, dropping the leading notice paragraph that `createPackage` wrote into `wiki/okf/index.md` (§6.1) (`packages/neozip-wiki/src/access/update.ts:855-862`).
- **`neozip-wiki`** — `queryReadKind` / `isTextPrimaryEntry` and `documentTextEntries` classify text primaries by filename alone without checking `ai.primaries[].mimeType`, so a binary file with a text extension (e.g. an MPEG stream `clip.ts` recorded at pack time with `mimeType: "application/octet-stream"`) is still scanned as UTF-8 text on read (§3.2.2) (`packages/neozip-wiki/src/query/read-kind.ts:40-49`, `packages/neozip-wiki/src/query/search.ts:116-119`).
- **`neozip-wiki`** — `guessMime` maps only 17 extensions, causing common binary primaries such as `.xlsx`, `.pptx`, `.epub`, `.gif`, and `.webp` to be recorded in `ai.primaries[].mimeType` as `"application/octet-stream"` (`packages/neozip-wiki/src/access/update.ts:236-264`).
- **`neozip-wiki`** — Built-in OKF profile `"earnings"` is implemented and accepted by `parseOkfProfileFlag`, but omitted from `OKF_PROFILES`, `--okf-profile` CLI help text, and `CreateOptions` JSDoc; additionally `update.ts` has a stale header comment claiming text inputs of "any extension" are stored as text primaries (`packages/neozip-wiki/src/okf/profiles.ts:10-12`, `packages/neozip-wiki/src/cli/program.ts:69`, `packages/neozip-wiki/src/access/create.ts:62`, `packages/neozip-wiki/src/access/update.ts:5`).

## Part pruning

Items in this monorepo that contradict the
normative rules in `NEOZIP_APPNOTE.md` **0.99.0** and should be
resolved before `1.0.0`.

- **`neozip-cli` — `matchDeclaredMerkleRoot` omits `isPrunedArchive` check,
  breaking `TOKEN.NZIP` verification on `neozip extract` / `neounzip`:**
  `computeContentMerkleRootV1` delegates to `pruneMerkleRoot(archivePath)` when
  `isPrunedArchive(archivePath)` is true
  (`packages/neozip-cli/src/archive/merkle.ts:62-68`), **but**
  `matchDeclaredMerkleRoot` (`packages/neozip-cli/src/archive/merkle.ts:175-239`)
  does not check `isPrunedArchive(archivePath)`. When `neounzip` verifies a
  tokenized pruned archive (`packages/neozip-cli/src/neounzip.ts:961, 1363`),
  `extractionResult.merkleRoot` is `null` (`neounzip.ts:706, 2781`), so
  `matchDeclaredMerkleRoot` calls `zip.getMerkleRootAsync({ algorithm: 'v1' })`,
  which fails on compression method `208` (and if `0x014E` is present, falls
  through to v0 without rebuilding method `208` entries). Meanwhile
  `neozip prune verify` works because it calls `verifyPrunedProofs` directly.

- **`neozip-prune` — Duplicate case-folded `META-INF/PRUNE/**` entries silently
  overwrite one another instead of rejecting the archive (§1.1, §1.3,
  §9.1.2.2):**
  Both `extractPrunedArchive` (`packages/neozip-prune/src/archive/extract.ts:92-99`)
  and `pruneMerkleLeaves` (`packages/neozip-prune/src/blockchain/merkle.ts:87-94`)
  index `META-INF/PRUNE/**` (`ITEMS/*.PRN` and `FLATE.NZFP`) via
  `members.set(m.name.toUpperCase(), ...)`, silently letting a later entry
  overwrite an earlier case-folded collision rather than throwing `FormatError`.
  (Same issue in `packages/neozip-mcp/src/prune/read-entry.ts:35-40`.)

- **`neozip-prune` + `neozip-mcp` — `restoreNzp1Entry` never checks that outer
  ZIP Central Directory `crc32` equals `NZP1` `header.rebuiltCrc32` (§9.1.2.5,
  §9.1.2.10):**
  `restoreNzp1Entry` (`packages/neozip-prune/src/archive/restore.ts:111-150`)
  checks `header.rebuiltSize !== entry.uncompressedSize` (`:137`),
  `skeletonDataOffset + header.skeletonSize !== entry.compressedSize` (`:147`),
  and `0x014E` vs `header.rebuiltSha256` (`:138-145`), and verifies the rebuilt
  stream against `header.rebuiltCrc32` (`:83`), **but** `RestoreMember`
  (`restore.ts:18-26`) does not include the outer ZIP `crc32`, so neither
  `extract.ts:125-137`, `merkle.ts:120-131`, nor
  `packages/neozip-mcp/src/prune/read-entry.ts:51-62` verifies
  `header.rebuiltCrc32 === e.crc32`.

- **`neozip-prune` — `NZFP` v2 writer/reader mismatch when Zstd output happens
  to equal uncompressed block size (`compressedLen == uncompressedLen`) or when
  `FLAG_ZSTD` (`0x01`) is `0` (§9.1.2.8):**
  In `writeFlatePackV2` (`packages/neozip-prune/src/archive/flate-pack.ts:144-150`),
  every non-empty block is compressed unconditionally with `zstdCompressSync`
  even when `compressed.length >= raw.length` (it does not fall back to `raw`).
  However, `DecodedFlatePack.blockRaw`
  (`packages/neozip-prune/src/archive/flate-pack.ts:256-261`) treats
  `meta.uncompressed === compressed.length` as raw uncompressed bytes (skipping
  `zstdDecompressSync`) and also ignores `(flags & FLAG_ZSTD) === 0` whenever
  `compressed.length !== meta.uncompressed`. Fix `flush()` at `:144-150` to keep
  `raw` whenever `zstd.length >= raw.length` (setting `FLAG_ZSTD` iff at least
  one block has `compressed.length < raw.length`), and gate decompression in
  `blockRaw` on `(this.flags & FLAG_ZSTD) !== 0 && compressed.length < meta.uncompressed`.

- **`neozip-prune` — `NZP1` v3 `kind = 2` `reconFlags == 0` (`reconBlobId`) is
  accepted by the parser but crashes late in restore (§9.1.2.5):**
  `readNzp1Header` (`packages/neozip-prune/src/archive/nzp1.ts:254-257`) parses
  `reconFlags === 0` into `reconBlobId` (and `writeNzp1` at `:158-160` can write
  it), whereas `restoreNzp1Entry`
  (`packages/neozip-prune/src/archive/restore.ts:188-190`) throws
  `FormatError("... lacks recon blob")` without looking up `reconBlobId`. Since
  `reconFlags = 0` is reserved in 0.99.0, `writeNzp1` should refuse to emit it
  and `readNzp1Header` / `restoreNzp1Entry` should fail with an explicit
  `"reserved reconFlags 0 (reconBlobId) is not supported"` `FormatError`.

- **`neozip-prune` — `META-INF/PRUNE.NZIP` serializes `reconBlob` (`Buffer`) on
  v3 `kind = 2` `restoredParts` entries via `Buffer.toJSON()` (§9.1.2.9):**
  `manifestRestoration` (`packages/neozip-prune/src/archive/create.ts:575-580, 775`)
  strips `pieces` (replacing it with `flatePieces: pieces.length`) but leaves
  `reconBlob: Buffer` attached to each `restoredParts` item, causing
  `JSON.stringify` (`manifest.ts:181`) to emit verbose
  `{"type":"Buffer","data":[...]}` byte arrays inside `META-INF/PRUNE.NZIP`
  (whereas CLI `slimManifest` at `packages/neozip-cli/src/prune/command.ts:619-640`
  strips `reconBlob` for terminal output). Replace `reconBlob` in
  `manifestRestoration` with `reconBytes: r.reconBlob.length` (or omit it, as
  `NZP1` already carries the authoritative `reconBlob`).

- **`neozip-prune` — Plain entries inside a pruned archive only verify SHA-256
  from `manifest.entries[].sha256`, ignoring Central Directory `0x014E` when
  `PRUNE.NZIP` is absent (§7.1, §9.1.2.2):**
  `createPrunedArchive` (`packages/neozip-prune/src/archive/create.ts:840, 847`)
  writes both `0x014E` and `manifest.entries[].sha256` on plain entries when
  `sha256` / `merkle` is enabled, but `extractPrunedArchive`
  (`packages/neozip-prune/src/archive/extract.ts:101-105, 140`) and
  `pruneMerkleLeaves` (`packages/neozip-prune/src/blockchain/merkle.ts:97-100, 134`)
  read plain-entry SHA-256 solely from `manifest.entries` and do not fall back
  to `readSha256Extra(e.centralExtra)`.

- **`neozip-prune` vs `neozip-mcp` — Inconsistent pruned-archive detection when
  `META-INF/PRUNE.NZIP` is missing (§1.1, §9.1.2.2):**
  `packages/neozip-mcp/src/prune/detect.ts:52-63` treats an archive as pruned
  only if `META-INF/PRUNE.NZIP` exists and parses cleanly, whereas
  `packages/neozip-prune/src/blockchain/merkle.ts:43-61` (`isPrunedArchive`) and
  `packages/neozip-prune/src/archive/extract.ts:68-90` also treat archives with
  method `0xD0` / `0xD1` and no `META-INF/PRUNE.NZIP` as pruned. Since 0.99.0
  makes `META-INF/PRUNE.NZIP` REQUIRED when part pruning is used, `detect.ts`
  should surface a clear `FormatError` (rather than returning `false` and
  falling through to `neozipkit` unsupported-method `208`) when method `0xD0` /
  `0xD1` entries exist without `META-INF/PRUNE.NZIP`.

- **`neozip-prune` package docs — Stale format documentation vs 1.0.0 code:**
  - `packages/neozip-prune/docs/NEOZIP_PRUNE_FORMAT.md`: cites APPNOTE `0.5.0`
    (`:5`), says "defines one mode" (`:25`), omits `NZP1` version 3 (`0x04`),
    `ZLIB_EXACT_PRESETS`, preflate, and `NZFP` v2 (`:89-228`), forbids `NZP1`
    `flags` bit 3 (`:92`), claims skeletons `> 4 MiB` are stored raw
    (`:112, 250`), and omits the `0x034E` unknown-version skip rule (`:66-73`).
  - `packages/neozip-prune/AGENTS.md:96`: still states skeleton compression is
    capped at 4 MiB (`MAX_COMPRESSED_SKELETON`), whereas 1.0.0 uses uncapped
    1 MiB chunked frames (`FLAG_SKELETON_CHUNKED`, `skeleton.ts:20`).

## Blockchain, timestamps and recipient encryption

Each item below identifies behavior in this monorepo that contradicts the **0.99.0** normative text in `NEOZIP_APPNOTE.md` (or §1.3) and should be fixed in code before the **1.0.0** open-source release.

- **`neozip-cli` — Direct tokenization (`neozip -b`) writes legacy `META-INF/NZIP.TOKEN` instead of `META-INF/TOKEN.NZIP` (violates §1.3 & §8)**
  - `packages/neozip-cli/src/neozip/createZip.ts:965` (`addTokenMetadataDirectly`, called at `packages/neozip-cli/src/neozip/createZip.ts:1332`, `1345`, `1378`): hardcodes `const tokenPath = 'META-INF/NZIP.TOKEN'`. (`upgradeZipForTokenization` at `createZip.ts:2174`, `mintTimestampProof.ts:320`, `neozip-blockchain`, `neozip-mcp`, and `neozip-prune` already emit `META-INF/TOKEN.NZIP`.)

- **`neozip-mcp` — `META-INF/ACCESS.NZIP` lookup is case-sensitive (violates §1.3, §9.3.7)**
  - `packages/neozip-mcp/src/archive/recipient-access.ts:15,22`: `hasRecipientAccessMetadata` and `findAccessMetadataEntry` use strict `name.replace(/\\/g, "/") === ACCESS_NZIP_PATH`. Use `findReservedMetaEntry` from neozipkit, which folds case and rejects duplicates.

- **`neozip-mcp` — `upgradeTimestampArchive` Leaves Superseded `META-INF/TS-SUBMIT.NZIP` in the Archive, and `embedTimestampMetadata` / `embedTokenMetadata` Do Not Remove Conflicting Sidecars (violates §8.4)**
  - `packages/neozip-mcp/src/archive/embed-metadata.ts:456`: `upgradeTimestampArchive` calls `appendStoredEntries(inputPath, outputPath, [metadataEntry])`, appending `META-INF/TIMESTAMP.NZIP` while leaving `META-INF/TS-SUBMIT.NZIP` intact instead of removing it.
  - `packages/neozip-mcp/src/archive/embed-metadata.ts:244,289`: `embedTimestampMetadata` and `embedTokenMetadata` likewise append sidecars without applying `conflictingSidecars` removal rules (`packages/neozip-blockchain/src/sidecars/write.ts:63-78`).

- **`neozip-blockchain`, `neozip-mcp` — `TS-SUBMIT.NZIP` Sets `contractAddress` to the `NZIP-NFT` Address Instead of `NZIPTimestampReg` (violates §8.3.1)**
  - `packages/neozip-blockchain/src/archive/stampArchive.ts:94`: sets `contractAddress: networkChainId ? getContractConfig(networkChainId)?.address : undefined` (the ERC-721 `NZIP-NFT` contract) rather than `registryAddress` (`NZIPTimestampReg`).
  - `packages/neozip-mcp/src/archive/embed-metadata.ts:195` and `packages/neozip-mcp/src/archive/timestamp-network.ts:71-79`: `enrichTimestampMetadata` checks `contractConfig?.address` (`NZIP-NFT`) before `networkConfig?.registryAddress` (`NZIPTimestampReg`), so if a verify response ever omits `contractAddress`, `TIMESTAMP.NZIP.contractAddress` inherits the `NZIP-NFT` address instead of the timestamp registry address.
  - `packages/neozip-blockchain/src/token-service/TokenServiceHelpers.ts:77`: stale comment on `TimestampMetadata.status` states `// Optional: only present in TIMESTAMP.NZIP (confirmed), not in TS-SUBMIT.NZIP`, contradicting all writers (`stampArchive.ts:93`, `TokenServiceAPI.ts:260`, `embed-metadata.ts:191`), which emit `status: 'pending'`.

- **`neozip-cli` — `upgradeZipForTimestamp` Omits `confirmedAt` When Writing `META-INF/TIMESTAMP.NZIP` (violates §8.3.2 SHOULD)**
  - `packages/neozip-cli/src/neozip/upgradeZip.ts:137-145`: builds `confirmedMetadata` without `confirmedAt: new Date().toISOString()` (unlike `packages/neozip-blockchain/src/archive/upgradeTimestamp.ts:116`, `packages/neozip-mcp/src/archive/embed-metadata.ts:441`, and `packages/neozip-prune/src/blockchain/proofs.ts:196`).

- **`neozip-wiki` — `updatePackage` Removes `"tokenized"` Profile on Content Rewrite but Leaves `"timestamped"` (violates §8.6 item 2)**
  - `packages/neozip-wiki/src/access/update.ts:595-599`: when `loaded.droppedSidecars.length > 0` (after `loadCopyableArchive` drops `TOKEN.NZIP`, `TIMESTAMP.NZIP`, `TS-SUBMIT.NZIP`, and `NZIP.TOKEN` at `packages/neozip-wiki/src/archive/rewrite.ts:39-44,127-133`), `patchManifest` filters `man.profiles.filter((p) => p !== "tokenized")` and fails to strip `"timestamped"`.

- **`neozip-blockchain` — Legacy Base Mainnet v2.10 `NZIP-NFT` Address Rejected by `validateContractAddress` (violates §8.1 item 3)**
  - `packages/neozip-blockchain/src/core/contracts.ts:45,780-842`: `contracts.ts:45` and `packages/neozip-blockchain/contracts/deployments/README.md` document legacy Base Mainnet `2.10` tokens at `0xd871Fba59F85108aF29299786DD8243B38dD9686`, but `validateContractAddress()` compares strictly against `CONTRACT_CONFIGS[8453].address` (`0x13C7c45FA99856153AeD9e97d6Db8bDEc5320E42`), causing `ZipkitVerifier` to reject legacy v2.10 Base Mainnet archives.

- **`neozip-blockchain` — Base Sepolia `NZIPTimestampReg` v0.90 Deployment JSON vs `CONTRACT_CONFIGS` Mismatch**
  - `packages/neozip-blockchain/contracts/deployments/base-sepolia/NZIP-TimestampReg-v0.90.json:4` records address `0xA137B66ccbC025B6FE1E31Ff4f4b3Eb445348260` (deployed `2026-08-04`), whereas `packages/neozip-blockchain/src/core/contracts.ts:39` and `packages/neozip-blockchain/contracts/deployments/base-sepolia/NZIP-NFT-v2.51.json` (`2026-03-01` constructor arg) use `0x3CFc4E3886839dC859f611887660783a3EE241b4`. Reconcile or document the superseded deployment artifact before 1.0.

- **`neozip-blockchain` — `"zipstamp-hybrid"` Missing from `EncryptionScheme` Type and Incomplete Validation in `parseAccessMetadata` (contradicts §9.3.4 & §9.3.5)**
  - `packages/neozip-blockchain/src/identity/types.ts:14`: `EncryptionScheme` union (`'ens-hybrid' | 'address-hybrid' | 'did-hybrid' | 'lit-protocol'`) omits `'zipstamp-hybrid'`, worked around via an unsafe cast `return `${t}-hybrid` as EncryptionScheme` at `packages/neozip-blockchain/src/encryption/RecipientEncryption.ts:67`.
  - `packages/neozip-blockchain/src/encryption/AccessMetadata.ts:74-89`: `parseAccessMetadata` does not reject an empty `recipients: []` array, mixed `identityType` entries in `version: "1.0"`, or unknown `scheme` values on read.

- **`neozip-blockchain` — Hardcoded `VERSION = '2.0.0'` Written to `ACCESS.NZIP.proVersion`, Stale `NEOZIP_BLOCKCHAIN_INFO`, and Stale `NETWORKS` Map**
  - `packages/neozip-blockchain/src/version.ts:2` & `packages/neozip-blockchain/src/encryption/AccessMetadata.ts:55`: `VERSION` is hardcoded to `'2.0.0'` (written into every `META-INF/ACCESS.NZIP` as `proVersion`), while `packages/neozip-blockchain/package.json:3` is `"1.6.3"` and `packages/neozip-blockchain/src/types/index.ts:125` exports `NEOZIP_BLOCKCHAIN_INFO.version = '0.7.0'`.
  - `packages/neozip-blockchain/src/types/index.ts:88-113`: unused exported `NETWORKS` constant still lists deprecated `base-goerli` (`84531`) and `localhost` (`31337`).

- **`neozip-blockchain`, `neozip-cli` — `TOKEN.NZIP` Field Normalization Bug in `ZipkitVerifier` and Minter Timestamp Formatting Drift (§8.3)**
  - `packages/neozip-blockchain/src/core/ZipkitVerifier.ts:197,450`: `creationTimestamp: rawMetadata.blockNumber || rawMetadata.creationTimestamp` overwrites `creationTimestamp` (Unix seconds) with `blockNumber` whenever `blockNumber` is present.
  - `packages/neozip-blockchain/src/core/ZipkitMinter.ts:309-320` vs `packages/neozip-cli/src/neozip/blockchain.ts:220-235`: Node `ZipkitMinter` writes locale-formatted `mintDate` (`en-US` string) without ISO-8601 `mintedAt` (and omits `owner`), and `neozip-cli` copies that non-ISO `mintDate` string into `mintedAt` while dropping `blockNumber` and `creationTimestamp`.

- **`neozip-blockchain` (docs) & `neozip-cli` — Stale Encryption Documentation and Missing CLI Recipient Decrypt Integration**
  - `packages/neozip-blockchain/docs/ENCRYPTION.md:3,34,68,104,115,205-211`: omits `KeyWrapperX25519.ts`, `ecies-x25519-aes256gcm`, `zipstamp`, and `zipstamp-hybrid`, and cites non-existent `src/extensions/...` paths; `packages/neozip-blockchain/docs/MIGRATION.md:120-132` cites stale `@neozip/neozipkit` and Base Sepolia `2.11`.
  - `packages/neozip-cli/src/neozip.ts` & `packages/neozip-cli/src/neounzip.ts`: unlike `neozip-mcp` (`packages/neozip-mcp/src/archive/recipient-decrypt.ts:11-39`), `neozip-cli` does not yet wire `encryptForRecipients` or `decryptAsRecipient` for `META-INF/ACCESS.NZIP` archives.
