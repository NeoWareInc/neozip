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

- **H — neozipkit — `version needed to extract` set to `version made by`.**
  `centralDirEntry()` writes `this.isUpdated ? centralVerExtract : this.verMadeBy`
  into the VER_EXT field. `src/core/ZipEntry.ts:683`. §0, §9.1.
- **M — neozipkit — version needed 1.0 for Deflate and ZipCrypto.**
  `VER_EXTRACT = 10` is used for every method except 93/99, so Deflate entries
  and traditionally encrypted entries say 1.0 (PKWARE: 2.0).
  `src/core/ZipEntry.ts:40`, `src/core/ZipEntry.ts:409-425`. §9.1 table,
  §9.2.3 item 4. (`src/node/buildZipBuffer.ts` already writes 20 for Deflate.)
- **M — neozip-prune — version needed 2.0 for Zstandard entries.**
  `StreamingZipWriter` writes 20 (45 with Zip64) in local and central headers
  for every entry, including plain method 93 entries (0.99.0: 63).
  `src/archive/zip-writer.ts:129`, `src/archive/zip-writer.ts:213-214`. §9.1.
  (Values for methods 208/209 are set in §9.1.2.)
- **L — neozipkit — `ZipCopy` rejects data descriptors without a signature.**
  Byte-for-byte copy throws on signature-less descriptors; 0.99.0 requires
  copiers to handle both forms (the central-directory compressed size gives the
  data end). `src/core/ZipCopy.ts:207-220`, `src/node/ZipCopyNode.ts:182-195`. §9.8 item 3.

### Reserved `META-INF/` names

- **H — neozip-cli — `neozip -b` writes legacy `META-INF/NZIP.TOKEN`.**
  `addTokenMetadataDirectly` hardcodes `const tokenPath = 'META-INF/NZIP.TOKEN'`
  (mint, `--upgrade`, and neozip-blockchain already write `TOKEN.NZIP`).
  `src/neozip/createZip.ts:968`. §1.1, §1.3, §11 Core Writer.
- **H — neozipkit — reserved list lacks `ACCESS.NZIP`, `PRUNE.NZIP`, `PRUNE/FLATE.NZFP`.**
  `RESERVED_CANONICAL` has only manifest.json, TOKEN.NZIP, NZIP.TOKEN,
  TS-SUBMIT.NZIP, TIMESTAMP.NZIP, so `isReservedMetaPath`, `validateReservedMeta`,
  and `getEntry(..., { caseInsensitiveMeta: true })` do not cover the others.
  `src/core/constants/MetaPaths.ts:7-22`. §1.3.
- **M — neozipkit — `findReservedMetaEntry` returns the first match on duplicates.**
  It never throws, and neozip-cli uses it for token/timestamp lookup
  (`neounzip.ts`). `src/core/constants/MetaPaths.ts:94-103`. §1.3 (duplicate
  rejection), §10 item 5. (`Zipkit.getZipEntry` and `ZipReaderNode/Browser.getEntry`
  with `caseInsensitiveMeta` already throw.)
- **M — neozip-wiki — case-sensitive manifest lookup.**
  `e.name === "META-INF/manifest.json"`; a `META-INF/MANIFEST.JSON` spelling is
  missed and duplicates are not detected. `src/archive/inventory.ts:44`,
  `src/archive/integrity.ts:168`, `src/archive/integrity.ts:190`,
  `src/archive/integrity.ts:235`. §1.3.
- **L — neozip-cli — obsolete `.OTS` names kept in the reserved list.**
  Fine for read/strip (0.99.0 allows a migration notice), but make sure nothing
  writes them. `src/archive/meta-paths.ts:32-33`, `src/archive/meta-paths.ts:63-71`. §1.1.
- **M — neozipkit — `ZipkitNode.extractToDirectory` extracts `META-INF/**`.**
  No `isMetaInfPath` filter, so the high-level extract writes sidecars into the
  output tree. `src/node/ZipkitNode.ts:1633-1677`. §1.1 rule 1.
- **To verify — neozipkit — no guard against encrypting `META-INF/**`.**
  `ZipkitBrowser` stores META-INF unencrypted, but the Node/core compressors were
  not confirmed to refuse a password for META-INF entries. §1.1 rule 2, §9.2 rule 3.

### Manifest

- **M — neozipkit — `updateManifest` appends a new manifest last.**
  `rewriteZip(path, path, { add: [member] })` with no `order`, so a newly created
  `META-INF/manifest.json` becomes the last entry. §2.2 says SHOULD move it
  first when rewriting anyway. `src/node/manifest.ts:88`, `src/node/rewriteZip.ts:181-190`.
- **L — neozipkit — loose `createdAt` validation.** `Date.parse` accepts
  non-RFC 3339 strings. Allowed for readers by 0.99.0; consider a strict mode
  for writers/validators. `src/core/manifest/validate.ts:23-25`. §4.1.
- **L — neozipkit / neozip-wiki — `specVersion` values.** `"0.3.0"`
  (`src/node/manifest.ts:21`) and `"0.2.0"` (`neozip-wiki src/archive/nzip.ts:45`)
  are allowed by 0.99.0; decide whether 1.0.0 writers emit `"1.0.0"`.

### Merkle and integrity

- **H — neozipkit — v0 skips entries without `0x014E`.** `getMerkleRoot({algorithm:'v0'})`,
  `getMerkleRootAsync`, and `computeMerkleRoot(reader, 'v0')` drop entries that
  have no SHA-256 instead of hashing their data. `src/core/Zipkit.ts:756`,
  `src/node/ZipkitNode.ts:157`, `src/node/merkleFromReader.ts:43`. §7.3
  step 2 (the subset is only an optional retry).
- **M — neozipkit — `0x014E` of any length accepted.** `ZipEntry` hex-encodes a
  `0x014E` payload of any size (only 64 is special-cased), so a malformed field
  becomes a bogus digest. `src/core/ZipEntry.ts:267-272`. §7.1 (ignore
  unless 32, or 64-byte legacy hex).

### Names, timestamps, platform extras

- **H — neozipkit — `new ZipEntry()` sets bit 11 while writing `?`-substituted names.**
  The constructor sets `GP_FLAG.EFS`, but `utf8Filename` defaults to false, so
  callers that construct `ZipEntry` directly emit ASCII names with `?` under the
  UTF-8 flag (`Zipkit.createZipEntry` clears the flag). `src/core/ZipEntry.ts:134`,
  `src/core/ZipEntry.ts:150`, `src/core/ZipEntry.ts:391-394`, `src/core/Zipkit.ts:531`.
  §9.5 ("MUST NOT set bit 11 unless the header bytes are UTF-8").
- **H — neozipkit — `buildZipBuffer` loses non-ASCII names by default.**
  `utf8Flag` and `emitUnicodePath` both default to false, so non-ASCII names are
  written as `?` with neither bit 11 nor `0x7075`. `src/node/buildZipBuffer.ts:67-77`,
  `src/node/buildZipBuffer.ts:206-208`. §9.5. (`rewriteZip` passes
  `utf8Flag: !isAscii(name)` and is fine.)
- **L — neozipkit — `ZipEntry` defaults to `0x7075` instead of bit 11.** Allowed
  by 0.99.0, but bit 11 is RECOMMENDED; `0x7075` is also triggered by `'` and
  `"` in ASCII names. `src/core/ZipEntry.ts:400-406`. §9.5.
- **M — neozipkit — `0x5455` writes the current time.** `centralDirEntry()` writes
  `Math.floor(Date.now() / 1000)` instead of `this.universalTime`.
  `src/core/ZipEntry.ts:748`. §9.7 item 2. Related: `parseDateTime` ignores
  `universalTime` (0.99.0 SHOULD prefer it).
- **L — neozip-cli / neozipkit — dead extended-time properties.** `ntfsTime` and
  `extendedTime` are set and read but never serialized (no `0x000A`/`0x5455`
  from them). `neozip-cli src/neozip/createZip.ts:589-605`,
  `neozip-cli src/neozip/file-operations.ts:36-39`, `neozipkit src/node/ZipkitNode.ts:1536-1546`.
  §9.7.
- **M — neozip-cli / neozipkit — symlinks stored only in `0x7855` with empty data.**
  Stock tools extract an empty regular file; `0x7855` also collides with
  Info-ZIP "Ux". Store the target as data with `S_IFLNK` and keep `0x7855` as an
  extra. `neozip-cli src/neozip/createZip.ts:520-535`,
  `neozipkit src/core/ZipEntry.ts:773-783`. §9.6. Readers should also apply
  0.99.0's size/version check before treating `0x7855` as a symlink
  (`src/core/ZipEntry.ts:300-310`).

### Encryption

- **M — neozipkit — empty files are not encrypted in Node file compression.**
  `if (options?.password && buffer.length > 0)` skips encryption for 0-byte
  entries (the core compressor does not). `src/node/ZipCompressNode.ts:145`.
  §9.2 rule 4.
- **M — neozipkit — WinZip AES-128/192 not supported and not reported as such.**
  Salt and key sizes are fixed for AES-256, so strength 1/2 entries fail like a
  wrong password. Report "unsupported AES strength" (or implement them).
  `src/core/encryption/AesCrypto.ts:22-33`, `src/core/encryption/AesCrypto.ts:256-275`.
  §9.2.2.
- **L — neozip-cli — NeoEncrypt entries labelled `PKZIP`.** Text output checks
  `aesVersion > 0` only. `src/neounzip.ts:752`, `src/neounzip.ts:1205`,
  `src/neounzip.ts:2589`, `src/neolist.ts:733` (JSON output at
  `src/neolist.ts:1001-1008` is correct).

### Compression

- **M — neozipkit — header method can disagree with the payload when `useZstd` is omitted.**
  `ZipkitNode.writeZipEntry` assumes method 93 when `useZstd !== false`, while
  `ZipCompressNode.compressFile` uses Zstandard only when `useZstd` is truthy.
  Verify the header is patched to the real method; otherwise an entry can claim
  93 and carry Deflate. `src/node/ZipkitNode.ts:743`, `src/node/ZipCompressNode.ts:100-109`.
  §9.1.
- **L — neozipkit — default method differs by API** (streaming compressor:
  Deflate; buffer/file writers and CLI: Zstandard). Allowed by 0.99.0
  (libraries MAY default to Deflate); worth unifying. `src/core/ZipCompress.ts:36`,
  `src/core/ZipCompress.ts:118-130`, `src/node/ZipCompressNode.ts:100-109`.
- **L — neozipkit — lightweight readers do not repair legacy +18 Zstandard frames.**
  Allowed (MAY), but neozip-blockchain computes roots through `ZipReaderNode`, so
  legacy archives cannot be stamped. `src/node/inflateZipPayload.ts:14-27`,
  `src/browser/ZipReaderBrowser.ts:213-225`. §9.9.

### Versions and docs

- **L — neozipkit — stale runtime version constants.** `VERSION.number = '1.6.0'`
  and `NEOZIPKIT_INFO.version = '1.6.0'` while `package.json` is 1.6.3.
  `src/core/version.ts:31`, `src/types/index.ts:11`.
- **L — neozipkit — docs say browser Zstandard is unsupported.** The browser
  build now decodes (and encodes where the platform allows) method 93.
  `docs/ZSTD_USAGE.md:10`, `docs/ZSTD_USAGE.md:94`, `WHATS_NEW.md:270`.
- **L — neozipkit — constant naming vs spec.** The spec previously named
  `HDR_ID.NEO_ORIGIN` and `HDR_ID.NEO_PRUNE_METHOD`; the kit exports
  `HDR_ID.ORIGIN` (`src/core/constants/Headers.ts:186`) and has no `0x034E`
  constant (neozip-prune defines `PRUNE_METHOD_EXTRA_ID`,
  `neozip-prune src/archive/manifest.ts:26`). 0.99.0 avoids constant names;
  optionally add `HDR_ID.PRUNE_METHOD = 0x034e` to the kit.

### Other core-adjacent items

- **neozipkit — `0x014F` writer emits both tag `0x02` and `0x05`** when both are
  given, and does not validate URI syntax; hard limit 2048 bytes (spec says
  SHOULD). `src/core/origin/OriginExtra.ts:97-137`. §7.1.1.1.
- **neozip-wiki — writes `META-INF/codex/llms.txt` / `structured.pack`**, which
  conflicts with the L4 checklist item "no AI materials under `META-INF/`".
  `src/archive/llms-txt.ts:2`, `src/archive/llms-txt.ts:28`. §1.2 / §11 L4.
- **neozip-cli — archives without an extension get `.zip`, not `.nzip`.**
  `src/neozip.ts:110`. §2.3 (SHOULD `.nzip`).

## ZipWiki

- **`neozip-wiki`** — When omitting an original (`primaryInPackage === false`, the default for parsed PDFs/Office/EPUB/images), `buildZipWikiOkfSources` writes the build host's local absolute filesystem path (`resolve(input.absolutePath)`) into `wiki/okf/{stem}.md` `sources[0].resource` (and copies it into `wiki/okf/topics/*.md`), violating §6.3 ("MUST NOT record raw build-host filesystem paths"); `syncOkfArchive` already accepts `allowedMissing` for omitted primaries so `relativeFromOkfRoot(zipPrimary)` or resolved `originUri` can be used instead (`packages/neozip-wiki/src/okf/yaml.ts:87-92`).
- **`neozip-wiki`** — `resolveOkfResource` only skips leading-`/` paths and `://` URIs, so a Windows absolute host path (`C:/...`) leaked into `sources[].resource` is treated as a relative archive path and fails `danglingSourcePaths` validation on pack (`packages/neozip-wiki/src/core/frontmatter.ts:314`).
- **`neozip-wiki`** — Query, search, open, and browser readers hardcode `"wiki/"`, `"wiki/okf/"`, `"wiki/okf/index.md"`, and `"wiki/parsed/"` via `BUNDLE_PATHS` instead of resolving `ai.root`, `ai.parsedDir`, `ai.okf.root`, and `ai.okf.index` from `META-INF/manifest.json` (§1.2, §3.1, §4.3, §4.4, §5.3, §6.4) (`packages/neozip-wiki/src/query/read-kind.ts:16,37-39`, `packages/neozip-wiki/src/query/search.ts:93-96,111,178,242`, `packages/neozip-wiki/src/query/evidence.ts:61-67`, `packages/neozip-wiki/src/access/open.ts:46,184-185,316,368-369,410-427`, `packages/neozip-wiki/src/browser/open.ts:147-158`).
- **`neozip-wiki`** — `lookupOrigin` / `originFromEntries` honors `ai.root` but hardcodes `${aiRoot}/parsed/` instead of using `ai.parsedDir` (`packages/neozip-wiki/src/query/origin.ts:31,51,74`).
- **`neozip-wiki`** — `AiRootName` still permits retired pre-0.2 `"codex"` on write, and manifest validation only checks `typeof ai.root === "string"` rather than enforcing `["wiki", "ai", "context"]` or rejecting mixed AI roots (§1.2, §4.3) (`packages/neozip-wiki/src/archive/nzip.ts:53,1014-1023`).
- **`neozip-wiki`** — Every manifest lookup uses exact case-sensitive `"META-INF/manifest.json"` and never rejects archives with case-colliding duplicate `META-INF/manifest.json` entries (§1.3, §4.3.1 read step 1), which also makes `neozip-mcp`'s `assertZipWikiPackage` case-sensitive (`packages/neozip-wiki/src/archive/inventory.ts:44`, `packages/neozip-wiki/src/access/open.ts:107,527`, `packages/neozip-wiki/src/browser/open.ts:127`, `packages/neozip-wiki/src/archive/integrity.ts:168`, `packages/neozip-wiki/src/browser/integrity.ts:31`, `packages/neozip-wiki/src/archive/rewrite.ts:161`).
- **`neozipkit`** — `RESERVED_CANONICAL` omits `META-INF/ACCESS.NZIP` and `META-INF/PRUNE.NZIP`, and both `ZipReaderNode.getEntry(..., { caseInsensitiveMeta: true })` and `ZipReaderBrowser.getEntry(..., { caseInsensitiveMeta: true })` return an exact-case hit immediately before checking for case-colliding `META-INF/**` duplicates (leaving `ZipReaderBrowser.readManifest()` vulnerable to accepting malformed duplicate manifests) (`packages/neozipkit/src/core/constants/MetaPaths.ts:16-22`, `packages/neozipkit/src/node/ZipReaderNode.ts:173-189`, `packages/neozipkit/src/browser/ZipReaderBrowser.ts:178-193,266-272`).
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

- **`neozipkit` + `neozip-prune` — `META-INF/PRUNE.NZIP` (and `ACCESS.NZIP`) is
  missing from `RESERVED_CANONICAL`, and `ZipReaderNode.getEntry` short-circuits
  on exact case before checking for duplicate case variants (§1.1, §1.3,
  §9.1.2.2):**
  1. `openPrunedArchive` (`packages/neozip-prune/src/archive/open.ts:19`) calls
     `reader.getEntry('META-INF/PRUNE.NZIP', { caseInsensitiveMeta: true })`,
     which gates case-insensitive matching on `isReservedMetaPath(name)` in
     `packages/neozipkit/src/core/constants/MetaPaths.ts:16-22, 40-43`.
     `RESERVED_CANONICAL` omits `'META-INF/PRUNE.NZIP'` (and
     `'META-INF/ACCESS.NZIP'`), so `isReservedMetaPath('META-INF/PRUNE.NZIP')`
     returns `false` and lowercase `meta-inf/prune.nzip` is never discovered.
  2. In `packages/neozipkit/src/node/ZipReaderNode.ts:193-206` (and
     `packages/neozipkit/src/browser/ZipReaderBrowser.ts:89-101`),
     `const exact = this.byName.get(name); if (exact) return exact;` returns an
     exact-case hit immediately, failing to reject a malformed archive that
     contains both `META-INF/PRUNE.NZIP` and `meta-inf/prune.nzip` (§1.3).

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

- **`neozipkit` — Missing `HDR_ID.NEO_PRUNE_METHOD = 0x034e` constant (§7.1):**
  `packages/neozipkit/src/core/constants/Headers.ts:165-194` defines `NEO_HASH`
  (`0x014e`), `ORIGIN` (`0x014f`), and `NEO_CRYPTO` (`0x024e`), but omits
  `0x034e` (which `NEOZIP_APPNOTE.md:810` called `HDR_ID.NEO_PRUNE_METHOD`, and
  which `neozip-cli` currently redeclares locally in
  `packages/neozip-cli/src/neolist.ts:39` and
  `packages/neozip-cli/src/neounzip.ts:183`).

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

- **`neozipkit`, `neozip-blockchain`, `neozip-mcp` — `META-INF/ACCESS.NZIP` (and `META-INF/PRUNE.NZIP`) Lookup Is Case-Sensitive and Excluded from Duplicate-Meta Validation (violates §1.3, §9.3.1, §9.3.7)**
  - `packages/neozipkit/src/core/constants/MetaPaths.ts:16-22`: `RESERVED_CANONICAL` includes `TOKEN.NZIP`, `NZIP.TOKEN`, `TS-SUBMIT.NZIP`, `TIMESTAMP.NZIP`, and `manifest.json`, but omits `META-INF/ACCESS.NZIP` and `META-INF/PRUNE.NZIP`.
  - `packages/neozipkit/src/node/ZipReaderNode.ts:195`: `getEntry(name, { caseInsensitiveMeta: true })` gates case-insensitive matching on `isReservedMetaPath(name)`, so `META-INF/ACCESS.NZIP` and `META-INF/PRUNE.NZIP` fail case-folded lookup.
  - `packages/neozip-blockchain/src/encryption/RecipientEncryption.ts:221`: `decryptAsRecipient` calls `zipkit.getZipEntry('META-INF/ACCESS.NZIP')`, which stays case-sensitive because `ACCESS.NZIP` is absent from `RESERVED_CANONICAL`.
  - `packages/neozip-mcp/src/archive/recipient-access.ts:15,22`: `hasRecipientAccessMetadata` and `findAccessMetadataEntry` use strict `name.replace(/\\/g, "/") === ACCESS_NZIP_PATH` instead of ASCII case-insensitive reserved-meta matching.
  - `packages/neozipkit/src/node/manifest.ts:41,69`: `validateReservedMeta()` is only invoked when reading/updating `META-INF/manifest.json`, not when opening archives via `ZipReaderNode.open` (`packages/neozipkit/src/node/ZipReaderNode.ts:149`) or reading proof/access sidecars.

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
