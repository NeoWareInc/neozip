# MCP host test commands (neozip-cli parity)

Copy any block below into the MCP host chat (Cursor, Claude, etc.) after **neozip-mcp** is connected and green. Paths are relative to `packages/neozip-mcp`; shared fixtures live in the monorepo's `test-corpus/` (see [docs/TESTING.md](../../../docs/TESTING.md)), so the sandbox must include the monorepo root (`NEOZIP_MCP_SANDBOX_PATHS`). Generated archives go to the git-ignored `test/output/`.

Each section shows the matching **neozip-cli** command for reference. Prefer these prompts over inventing tool args — the host should call the named MCP tools.

**Fixtures**

| Path | Use |
|------|-----|
| `../../test-corpus/sample/` | Plain create / search / grep / read |
| `../../test-corpus/small/project/docs/`, `../../test-corpus/small/project/data/`, `../../test-corpus/small/project/src/` | Small mixed compress |
| `../../test-corpus/zipwiki/earnings-2025.zipwiki` | Wiki query samples |
| `../../test-corpus/zipwiki/with-origin.zipwiki` | Wiki origin |
| `test/output/*.nzip` | Generated archives (run the compress prompt first if missing) |

Optional headless check of the same tool path (terminal, not chat; builds in a temp dir):

```bash
pnpm test:e2e
```

For longer expect/result notes see [cursor-scenarios.md](./cursor-scenarios.md).

---

## Map: CLI → MCP

| neozip-cli | MCP tools |
|------------|-----------|
| `neozip <archive> <files…>` (create) | `compress` |
| `neozip extract` / `neozip extract -t` | `extract` / `test` |
| `neozip list` | `list` |
| `neozip` info-style / `-v` listing | `info` |
| password create / open (`-e` / `-P`) | `compress` / readers with `options.password` |
| `-ts` timestamp / `-b` tokenize | `compress` with `timestamp` / `tokenize` |
| `neozip upgrade` | `upgrade_timestamped` |
| `neozip extract --pre-verify` / token check | `verify`, `test` |
| `neozip connect status` | `connect_status`, `wallet_config_status` |
| recipient / public key | `lookup_recipient`, `compress` + `recipientEmails` |
| `neozip wiki open\|search\|query\|read\|extract\|origin` | `wiki_*` (+ `wiki_verify`) |
| `neozip prune analyze\|create\|info` | `prune_analyze`, `prune_create`, `prune_info` |
| `neozip prune extract\|verify` | `extract`, `test`, `verify` on a pruned `.nzip` |
| `neozip prune create -ts` / `-b [-bd\|-bm]` | `prune_create` with `options.timestamp` / `options.tokenize` (+ `tokenMode`) |
| `neozip upgrade` / `neozip mint` on a pruned `.nzip` | `upgrade_timestamped` / `mint` with `input` |
| `pnpm prune:florida` / `scripts/prune-florida-laws.mjs` | section 10 Florida Laws prompts (`compress` + `prune_*`) |
| `pnpm test:corpus` | section 10 NeoZipCorpus prompts (`prune_create` + `test`) |

CLI-only (no MCP equivalent): `neozip benchmark`, update/freshen/delete-in-archive, interactive `neozip connect` wizard (use `neozip-connect` in a terminal).

---

## 0 — Readiness (before blockchain / recipients)

**CLI:** `neozip connect status`

```
Call connect_status, then wallet_config_status with options.format "json", then wallet_info. Summarize phase, timestampReady, and whether a wallet is configured. Do not print secrets.
```

```
Call identity_status and token_service_status. Say whether Token Service email/identity is ready for timestamp or recipient work.
```

---

## 1 — Create archive (`neozip`)

**CLI:** `neozip test/output/sample.nzip ../../test-corpus/sample/`

```
Use compress to create test/output/sample.nzip from ../../test-corpus/sample with overwrite true. Report file count and compression method.
```

**CLI:** `neozip --compression deflate -9 …`

```
Use compress to create test/output/sample-deflate.nzip from ../../test-corpus/sample with method deflate, level 9, and overwrite true.
```

**CLI:** `neozip` with SHA-256 / merkle-style create

```
Use compress to rebuild test/output/sample.nzip from ../../test-corpus/sample with useSHA256 true and overwrite true. Then call info with options.format "json" and summarize entry count, merkleRoot, and how many entries are isTextSafe.
```

**CLI:** mixed small tree

```
Use compress to create test/output/mixed.nzip from ../../test-corpus/small/project/docs, ../../test-corpus/small/project/data, and ../../test-corpus/small/project/src with overwrite true. Then list it with options.format "json".
```

---

## 2 — Password encryption (`neozip -e -P`)

**CLI:** `neozip -e -P 'test-password' test/output/sample-encrypted.nzip ../../test-corpus/sample/references.txt`

```
Use compress to create test/output/sample-encrypted.nzip from ../../test-corpus/sample/references.txt with password "test-password", encryptionMethod "neo-aes256", and overwrite true.
```

```
Call info on test/output/sample-encrypted.nzip with options.password "test-password". Then test it with password "test-password" and verifyPassword true. Then read_entry entryPath "references.txt" with the same password and maxChars 400.
```

---

## 3 — List / info / test (`neozip list`, extract `-t`)

**CLI:** `neozip list test/output/sample.nzip`

```
Call list on test/output/sample.nzip with options.format "json". Summarize entry count and compression methods.
```

```
Call info on test/output/sample.nzip (text). Then run test on the same archive and report whether integrity passed.
```

---

## 4 — Extract (`neozip extract`)

**CLI:** `neozip extract -d test/output/restored test/output/sample.nzip`

```
Use extract to unpack test/output/sample.nzip into test/output/restored with overwrite true. Confirm how many files were written.
```

---

## 5 — In-archive search / read (CLI has list/extract; MCP adds these)

**CLI analogue:** inspect after `neozip list` / extract; MCP keeps data inside the archive.

```
Use search_entries on test/output/sample.nzip with query "report". List the matching names.
```

```
Use grep_entries on test/output/sample.nzip with pattern "%A" and pathFilter "references.txt". Show matches.
```

```
Use grep_entries on test/output/sample.nzip with pattern "Compress" and pathFilter "compress.c".
```

```
Use read_entry on test/output/sample.nzip for entryPath "references.txt" with maxChars 500. Say whether has_more is true.
```

---

## 6 — Timestamp (`neozip -ts`)

**Requires:** `neozip-connect` ready (verified email). Call `connect_status` first if unsure.

**CLI:** `neozip -ts test/output/sample-timestamped.nzip ../../test-corpus/sample/`

```
Call connect_status. If ready, use compress to create test/output/sample-timestamped.nzip from ../../test-corpus/sample with timestamp true and overwrite true. Report merkle root and whether TS-SUBMIT metadata was embedded.
```

```
Run test on test/output/sample-timestamped.nzip. Note any Token Service / pending-batch warnings.
```

**CLI:** `neozip upgrade test/output/sample-timestamped.nzip`

```
Call upgrade_timestamped on test/output/sample-timestamped.nzip with output test/output/sample-timestamped.nzip and overwrite true. Then run test again and say whether blockchain verification is independent of the Token Service.
```

---

## 7 — Tokenize / verify (`neozip -b`)

**Requires:** wallet from `neozip-connect finish` (e.g. base-sepolia).

**CLI:** `neozip -b test/output/sample-tokenized.nzip ../../test-corpus/sample/`

```
Call connect_status and wallet_info. If the wallet is ready, use compress to create test/output/sample-tokenized.nzip from ../../test-corpus/sample with tokenize true and overwrite true.
```

```
Call verify on test/output/sample-tokenized.nzip. Then run test and info with options.format "json". Summarize token / blockchain status.
```

---

## 8 — Recipient encryption (CLI create with recipient / ACCESS.NZIP)

**Requires:** verified Token Service email with X25519 provisioned. Replace `you@example.com`.

```
Call lookup_recipient with email "you@example.com".
```

```
After lookup_recipient succeeds, use compress to create test/output/sample-recipient.nzip from ../../test-corpus/sample/references.txt with recipientEmails ["you@example.com"], includeSenderAsRecipient true, and overwrite true. Do not set password, timestamp, or tokenize.
```

```
Call info on test/output/sample-recipient.nzip. Then list with options.format "json". If identity is configured, read_entry entryPath "references.txt" with maxChars 400 and grep_entries pattern "%A" pathFilter "references.txt".
```

---

## 9 — ZipWiki (`neozip wiki …`)

**CLI:** `neozip wiki open|search|query|read|extract|origin`

Package: `../../test-corpus/zipwiki/earnings-2025.zipwiki`

```
Call wiki_open on ../../test-corpus/zipwiki/earnings-2025.zipwiki. Summarize the catalog and recommended read sequence.
```

```
Call wiki_search on ../../test-corpus/zipwiki/earnings-2025.zipwiki with query "Microsoft revenue" and a small limit. Show top hits and readHints.
```

```
Call wiki_query on ../../test-corpus/zipwiki/earnings-2025.zipwiki with query "What was Microsoft's total revenue?" Limit to a few hits and show cited passages.
```

```
Using a readHint from the previous search/query, call wiki_read on ../../test-corpus/zipwiki/earnings-2025.zipwiki for that OKF card (okf). If needed, follow with wiki_read for the related parsed document.
```

```
Call wiki_verify on ../../test-corpus/zipwiki/earnings-2025.zipwiki and report whether every entry passed.
```

```
Call wiki_extract on ../../test-corpus/zipwiki/earnings-2025.zipwiki into test/output/wiki-extracted (overwrite if needed). Prefer wiki_read unless a filesystem path is required — this checks extract only.
```

Origin fixture:

```
Call wiki_open on ../../test-corpus/zipwiki/with-origin.zipwiki. Then wiki_origin for a parsed entry that has an origin (fetch false). Report the origin URI only; do not fetch unless NEOZIP_MCP_WIKI_ALLOW_ORIGIN_FETCH is enabled.
```

More sample questions (reuse `wiki_query` on `earnings-2025.zipwiki`):

```
Ask wiki_query: "Apple iPhone net sales"
```

```
Ask wiki_query: "How much bitcoin does Coinbase hold?"
```

```
Ask wiki_query: "Palantir government revenue growth"
```

```
Ask wiki_query: "Alphabet Google Cloud operating income"
```

---

## 10 — Pruned archives (`neozip prune …`)

**CLI:** `neozip prune analyze|create|info` · extract/verify via `neozip prune extract|verify`  
**MCP:** `prune_*` plus normal `extract` / `test` (PDF stream pruning and solid unpack are on by default; `options.pdf: false` stores PDFs whole).

Office samples are created under `test/output/prune-sample/` by the terminal sample, or use your own `.docx` / `.xlsx` / `.pptx` paths.

**Terminal prep (optional):**

```bash
pnpm test:prune:sample
```

Then in chat:

```
Call prune_info on test/output/prune-sample/sample.nzip. Summarize shared parts and per-entry modes.
```

```
Run test on test/output/prune-sample/sample.nzip. Then extract it into test/output/prune-sample/restored-mcp with overwrite true.
```

From scratch in chat (MCP builds its own docs only if you point at existing Office files):

```
Call prune_analyze on these Office files: <path/a.docx> <path/b.docx> <path/c.docx>. Report prunableBytes and top shared parts. PDFs, if included, should report shared streams unless options.pdf is false.
```

```
Call prune_create with those same inputs and output test/output/pruned-docs.nzip (overwrite true). Then prune_info and test on the result.
```

```
Call prune_create with dryRun true on the same inputs (no write) and compare the report to prune_analyze.
```

### NeoZipCorpus (`pnpm test:corpus`)

**CLI:** `pnpm test:corpus` (in neozip-cli)  
**MCP / terminal:** `pnpm test:corpus` runs `tests/corpus/prune-corpus.test.ts` through the MCP tool handlers (external corpus: `NEOZIP_CORPUS_DIR` or `~/NeoZipCorpus`; missing sets are skipped with a message). Sets: `small-business-templates` (min 60% saving), Binary Eye APKs from `mobile-apps`, and `dickens-epub`.

```
If ~/NeoZipCorpus exists, call prune_create on the small-business-template-corpus files (docx, xlsx, pptx, pdf, templates) with output test/output/prune-corpus/small-business-template-corpus.nzip (overwrite true). Then prune_info and test. Report archive size, savedPercent, formatVersion, matchMode, and whether integrity passed.
```

### Blockchain on pruned archives (`neozip prune create -ts|-b`)

**CLI:** `neozip prune create docs/ reports.nzip -ts` → `neozip upgrade` → `neozip mint` · `neozip prune verify [--online]`  
**MCP:** needs `neozip-connect` (run section 0 first). The free Base Sepolia testnet works. The Merkle root equals the root of a regular ZIP of the same files; proofs are appended in place.

Terminal prep (optional, live): `pnpm test:prune:sample:timestamp` or `pnpm test:prune:sample:token`.

Timestamp a new pruned archive, then check it:

```
Call connect_status; if not ready, stop. Otherwise call prune_create with input test/output/prune-sample/docs and output test/output/prune-sample/stamped.nzip, options { "timestamp": true, "overwrite": true }. Report proof.merkleRoot, proof.status and proof.batchId. Then call prune_info on it and verify on it, and summarize the proof status.
```

Upgrade once the Token Service batch is on-chain, then mint an NFT from the confirmed timestamp:

```
Call upgrade_timestamped on test/output/prune-sample/stamped.nzip with output test/output/prune-sample/confirmed.nzip (overwrite true, wait false). If it says not yet confirmed, report that and stop.
```

```
Call mint with input test/output/prune-sample/confirmed.nzip and output test/output/prune-sample/confirmed-nft.nzip (options.overwrite true). Report the token id and then verify on the output.
```

Tokenize straight from the wallet (reuses a token you already own for the same root unless `tokenMode` is `mint`):

```
Call prune_create with input test/output/prune-sample/docs and output test/output/prune-sample/tokenized.nzip, options { "tokenize": true, "tokenMode": "default", "overwrite": true }. Report proof.tokenId and proof.reusedToken, then run verify and test on it.
```

Stamp an archive that already exists (the pruned archive is changed in place):

```
Call stamp on test/output/prune-sample/sample.nzip, then info (json) and report merkleRoot, archiveKind and blockchain.status.
```

Negative checks (each should return an `Error:` and write nothing): `prune_create` with `options` `{ "timestamp": true, "tokenize": true }`; `prune_create` with `options` `{ "tokenize": true, "network": "nope" }`; `mint` with `input` pointing at a pruned archive that has no timestamp.

### Florida Laws prune bench (`pnpm prune:florida`)

Mirrors [../neozip-cli/scripts/prune-florida-laws.mjs](../../neozip-cli/scripts/prune-florida-laws.mjs): compare Deflate ZIP, zstd NeoZip, and pruned NeoZip on the Florida Laws 2025 DOCX set. CLI default input is `~/Documents/Florida-Laws/2025-docx/`; CLI writes under `neozip-cli/tests/output/florida-laws/`. Here, write under this repo’s `test/output/florida-laws/` so paths stay in the MCP sandbox.

**Sandbox:** add the Florida-Laws folder to `NEOZIP_MCP_SANDBOX_PATHS` (e.g. `${userHome}/Documents/Florida-Laws` or the absolute path) and reload MCP if tools report path-outside-sandbox.

**Terminal (CLI script, optional):**

```bash
cd ../neozip-cli && pnpm prune:florida
# or: pnpm prune:florida -- --extract
# or: pnpm bench:compression:quick   # size/speed table including prune
```

**MCP host (one paste):**

```
Using neozip-mcp tools only, run the Florida Laws prune bench against ~/Documents/Florida-Laws/2025-docx (all .docx files; skip PDFs):
1) prune_analyze on that directory — report file count, inputBytes, prunableBytes, and top shared parts
2) compress → test/output/florida-laws/docx-legacy.zip with method deflate, level 9, overwrite true (stock-ZIP style)
3) compress → test/output/florida-laws/docx-zstd.nzip with overwrite true (default zstd)
4) prune_create → test/output/florida-laws/docx-prune.nzip from the same .docx inputs (overwrite true)
5) test each of the three archives
6) prune_info on docx-prune.nzip — summarize prunedItems and per-entry modes
7) extract docx-prune.nzip into test/output/florida-laws/restored with overwrite true
Summarize sizes (and file counts) for the three archives in a short table; one line per step otherwise.
```

Shorter variants:

```
Call prune_analyze on ~/Documents/Florida-Laws/2025-docx. Report prunableBytes and the top shared parts.
```

```
Call prune_create with input ~/Documents/Florida-Laws/2025-docx and output test/output/florida-laws/docx-prune.nzip (overwrite true). Then prune_info and test on that archive.
```

```
If neozip-cli already ran pnpm prune:florida, call prune_info and test on ../neozip-cli/tests/output/florida-laws/docx-prune.nzip (sandbox must include that path). Summarize shared parts and whether integrity passed.
```

---

## 11 — Quick smoke sequence (one paste)

Runs the common ZIP path end-to-end against sample fixtures.

```
Using neozip-mcp tools only:
1) compress ../../test-corpus/sample → test/output/sample.nzip (overwrite true)
2) list and info (json) on that archive
3) search_entries query "report"
4) grep_entries pattern "%A" pathFilter "references.txt"
5) read_entry entryPath "references.txt" maxChars 300
6) test the archive
7) extract into test/output/restored (overwrite true)
Summarize each step in one line.
```

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| Path outside sandbox | Put the repo (or path) in `NEOZIP_MCP_SANDBOX_PATHS` and reload MCP |
| Tool missing | Add `zip`, `readonly`, and/or `blockchain` to `NEOZIP_MCP_CAPABILITIES` |
| Timestamp / tokenize / recipient fails | Run `neozip-connect` in a terminal; paste section 0 prompts |
| Wiki / prune tools missing | Rebuild/reload MCP; confirm package includes wiki + prune |
| Archive missing | Run the compress prompt for that archive first |
