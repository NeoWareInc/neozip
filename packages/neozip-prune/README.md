# neozip-prune

NeoZip archives that store parts shared across Office documents and PDFs once.

Office documents (`.docx`, `.xlsx`, `.pptx`, `.odt`, `.epub`, `.jar`, `.apk`, …) are ZIP containers. neozip-prune finds repeated parts by `(partType, crc32)`, stores each once, and optionally **unpacks** Deflate members through a multi-preset zlib-exact matcher and bundled preflate WASM into a class-grouped NZFP v2 solid pack (`matchMode` `0x04`). Every original file rebuilds **byte-for-byte**, checked against size and CRC-32 (and SHA-256 when stored).

PDFs use the same path for stream bodies. Encrypted PDFs stay whole. Skeletons of any size compress with chunked zstd/deflate frames so restore stays streaming.

Other files, and files that share nothing with the rest, are stored as plain entries (zstd by default, or deflate). Each pruned document is method `0xD0` (PRUNE) with an `NZP1` payload; shared parts are method `0xD1` (PRUNE-ITEM). Extra Field `0x034E` names the real codec of stored bytes.

neozip-prune 1.0.0 reads v1/v2/v3 archives. 0.5.0+ does not read 0.1.0/0.2.0 archives.

## Requirements

- Node.js 22.15 or later (for built-in zstd)
- [`neozipkit`](https://www.npmjs.com/package/neozipkit) 1.6.3 or later (peer dependency)
- [`neozip-blockchain`](https://www.npmjs.com/package/neozip-blockchain) 1.6.3 or later (optional peer dependency, only for `neozip-prune/blockchain`)

## Install

```bash
npm install neozip-prune neozipkit
```

neozip-prune is open source under the MIT license. Its source lives in the [NeoZip monorepo](https://github.com/NeoWareInc/neozip) at `packages/neozip-prune`. To work on it, from the monorepo root:

```bash
pnpm install
pnpm --filter neozip-prune run build
pnpm --filter neozip-prune test
pnpm --filter neozip-prune bench:sample
```

Or run the same scripts (`pnpm run build`, `pnpm test`, `pnpm run bench:sample`) from `packages/neozip-prune`.

Tests run on Vitest: `pnpm test` (unit and round-trip tiers, offline), `pnpm test:unit`, `pnpm test:integration`, `pnpm test:watch` and `pnpm test:coverage`. `pnpm test:corpus` builds, then runs the per-type samples and the size-gated regression (`scripts/corpus.mjs`, also `pnpm bench:corpus`) over the external corpus (`NEOZIP_CORPUS_DIR`, default `~/NeoZipCorpus`; sets listed in `test-corpus/external/MANIFEST.json`). Missing sets are skipped with a message.

`pnpm bench:sample` benchmarks the small shared corpus twice, the five `.docx` ZIP containers and the five matching PDFs (`test-corpus/office` and `test-corpus/pdf` at the monorepo root), against plain NeoZip. It writes `sample/zip.nzip` and `sample/pdf.nzip`, and prints each archive's Pruned Data Table and every document's Restoration Table. `pnpm bench:sample:verbose` adds the part-type trace. `pnpm sample:extract` extracts both and compares them with the originals.

`pnpm bench` times those same two sets separately. `pnpm bench:verbose` adds the part-type trace. Pass a directory to either command to time that path alone.

`pnpm bench:florida-laws [-v] [-- <dir>]` compresses every file in the external corpus sets `florida-laws-2025-pdf` and `florida-laws-2025-docx` (`Florida-Laws/2025-pdf` and `2025-docx`, or `<dir>`; the downloaded `Laws-of-Florida-2025*.zip` files are extracted when a folder is missing) three ways: standard ZIP (Deflate 6), NeoZip (zstd 7) and NeoZip with neozip-prune. It tests each archive and reports sizes and create and test times. `-v` adds the same part-type trace on the pruned archive. Archives and `results.json` go to `sample/florida-laws/`. `pnpm bench:florida-laws:extract` extracts them and compares them with the originals.

`pnpm bench:patents [-v] [-- <dir>]` does the same for every PDF and Office file under `<dir>`, defaulting to the external corpus set `patents` (`AshkayPatents`), and lists each rebuilt file. `-v` adds the part-type trace. A file whose SHA-256 does not match fails the run. Archives and `results.json` go to `sample/patents/`.

## CLI

```bash
# Dry run: shared parts by type (ZIP Central Directories and PDF streams)
neozip-prune analyze reports/

neozip-prune create reports.nzip reports/

# Restore and verify; exits non-zero on any mismatch
neozip-prune extract reports.nzip -d out
neozip-prune verify reports.nzip

neozip-prune info reports.nzip
```

| Command                        | Purpose                                                                                                                                              |
| :----------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| `analyze <files...> [--json]`  | Dry run: parts, duplicates and removable bytes per part type, and the most duplicated parts by name.                                                 |
| `create <out.nzip> <files...>` | Create an archive. Directories are added recursively. Options: `--compression zstd\|deflate` (default zstd, used for every compressed entry), `--level <n>` (plain-file level; zstd default 7, deflate default 6), `--sha256`, `--merkle`, `--no-verify`, `--json`, `-q`. |
| `extract <in.nzip> [-d dir]`   | Restore and verify every file.                                                                                                                       |
| `verify <in.nzip>`             | Restore every file as a stream and check it without writing.                                                                                         |
| `info <in.nzip> [--json]`      | Pruned Data Table summary and per-entry statistics.                                                                                                  |

## Library

```ts
import {
  analyzeFiles,
  createPrunedArchive,
  extractPrunedArchive,
  verifyPrunedArchive,
} from 'neozip-prune';

const res = await createPrunedArchive('reports.nzip', ['a.docx', 'b.docx']);
// or { compression: 'deflate' } for raw deflate instead of zstd
// or { pdf: false } to store each PDF whole
console.log(res.manifest.prunedItems); // the Pruned Data Table
await extractPrunedArchive('reports.nzip', './out');

const report = analyzeFiles(['a.docx', 'b.docx']); // dry run
```

Inputs can be paths (stored under their base name) or `{ name, data | path, mtime? }` objects. Subpath exports: `neozip-prune/blockchain` (below), `neozip-prune/archive`, `/zip` (Central Directory scanner and part classification), `/pdf` (stream scanner), `/node`.

### Timestamps and tokens: `neozip-prune/blockchain`

A pruned archive can be timestamped or tokenized like any NeoZip archive. The Merkle root is the standard v1 root over the rebuilt bytes of every entry, so it equals the root of a standard ZIP of the same files and names. It is calculated by streaming the archive, and nothing is extracted. Proof sidecars (`META-INF/TS-SUBMIT.NZIP`, `TIMESTAMP.NZIP`, `TOKEN.NZIP`) are appended in place, so no entry is rewritten and there is no archive size limit.

```ts
import { createPrunedArchive } from 'neozip-prune';
import {
  isPrunedArchive,
  pruneMerkleRoot,
  stampPrunedArchive,
  upgradePrunedTimestamp,
  mintPrunedTimestampProof,
  mintPrunedArchive,
  verifyPrunedProofs,
  writeProofSidecars,
} from 'neozip-prune/blockchain';

await createPrunedArchive('reports.nzip', ['a.docx', 'b.docx'], { sha256: true });
const { root } = await pruneMerkleRoot('reports.nzip');

await stampPrunedArchive('reports.nzip', { email: 'me@example.com', merkleRoot: root! });
// later, once the Token Service batch is on-chain:
await upgradePrunedTimestamp('reports.nzip');
await mintPrunedTimestampProof('reports.nzip', { walletPrivateKey });
// or mint straight from a wallet: await mintPrunedArchive('reports.nzip', { walletPrivateKey, network });

console.log((await verifyPrunedProofs('reports.nzip')).status);
```

The wrappers take the options of the matching neozip-blockchain functions (`stampArchive`, `mintTimestampProof`, `mintDirect`, `upgradeTimestamp`, `verifyArchive`) and pass them the computed root, so pass `merkleRoot` when you already hold it to avoid rebuilding the archive again. `writeProofSidecars` writes sidecars you built yourself, with the same stale-sidecar rules as neozip-blockchain. Replaced sidecars must be the last entries in the archive, which is where they are always written. `verifyPrunedProofs` reports `integrity-error` for damaged content instead of throwing.

## How it works

1. **Pass 1** lists each document's parts and counts every `(partType, crc32)`. For a ZIP container it reads only the Central Directory, so no member data is read. For a PDF it reads the file once, finds each stream body, types it from its dictionary and computes its CRC-32.
2. **Pass 2** streams each document once. A part whose `(partType, crc32)` occurs more than once is saved on first sight to `META-INF/PRUNE/ITEMS/<TYPE>-<CRC32>.PRN`. Later copies whose bytes match it (confirmed by SHA-256, so a CRC-32 collision is never merged) are cut out of the document and listed in its **Restoration Table**.
3. **Experimental, for testing only.** For a PDF, each Flate stream that the pinned preset reproduces is cut out too. Its inflated bytes go into `META-INF/PRUNE/FLATE.NZFP`, font programs as pieces and other streams whole. The zlib header and checksum stay in the skeleton. Do not rely on this path for archives you need to keep.
4. Each document is stored under its own name as a method `0xD0` entry. The payload is `NZP1`: the Restoration Table, then the **skeleton** (the document minus the removed bytes). Extra Field `0x034E` records whether that skeleton is raw, deflate, or zstd, and it must agree with the `NZP1` flags. The ZIP CRC-32 and uncompressed size are those of the original document. Extra Field `0x014E` holds its SHA-256 only when `--sha256` or `--merkle` is set.
5. `META-INF/PRUNE.NZIP` holds the **Pruned Data Table**: every shared part with its type, CRC-32, sizes and how many documents use it, plus the Flate pack when there is one.

Extraction follows the `NZP1` table in that entry. It streams the skeleton, and at each recorded offset splices the matching method `0xD1` part (or, on the experimental Flate path, the rebuilt raw deflate). Office parts keep their original Deflate or Stored bytes. The rebuilt file is checked against its size and CRC-32, and against its SHA-256 when that digest was stored.

Standard unzip tools list these archives correctly but refuse to extract method `0xD0` and `0xD1` entries rather than writing wrong data.

## Documentation

- [What's new in 0.6.0](WHATSNEW.md)
- [Format specification](docs/NEOZIP_PRUNE_FORMAT.md)
- [Architecture and benchmark](docs/ARCHITECTURE.md)
- [NeoZip Application Note](https://neozip.io/spec/appnote) §9.1.2 (normative text for part pruning, methods 208 and 209)

## License

MIT. Copyright (c) 2026 NeoWare, Inc. See [LICENSE](LICENSE).

The bundled preflate WebAssembly build is Apache-2.0; see [assets/PREFLATE_WASM_LICENSE.txt](assets/PREFLATE_WASM_LICENSE.txt), the [license text](assets/PREFLATE_LICENSE-APACHE-2.0.txt) and the [upstream notice](assets/PREFLATE_NOTICE.md).
