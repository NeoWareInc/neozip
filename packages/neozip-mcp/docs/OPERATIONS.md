# NeoZip MCP Operations Reference

This document describes every MCP tool exposed by **neozip-mcp**, including parameters, options, requirements, and typical output.

Tools are enabled via capability groups (`NEOZIP_MCP_CAPABILITIES`, default **`auto`**):

| Group | Tools |
|-------|-------|
| `zip` | `compress`, `extract`, `list`, `info`, `test`, `read_entry`, `search_entries`, `grep_entries`, `upgrade_timestamped`, `token_service_status`, `lookup_recipient`, `wallet_config_status`, `identity_status`, **`connect_status`**, plus all `wiki_*` and `prune_*` tools |
| `wiki` | `wiki_open`, `wiki_search`, `wiki_query`, `wiki_read`, `wiki_extract`, `wiki_origin`, `wiki_verify` |
| `prune` | `prune_analyze`, `prune_create`, `prune_info` |
| `blockchain` | `mint`, `verify`, `stamp`, `upgrade_timestamped`, `wallet_info`, **`fund_wallet`**, `wallet_config_status`, `identity_status`, `token_service_status`, `token_service_register`, `token_service_verify`, `lookup_recipient`, **`connect_status`** |
| `readonly` | `wiki_open`, `wiki_search`, `wiki_query`, `wiki_read`, `wiki_verify`, `prune_analyze`, `prune_info`, `list`, `info`, `test`, `verify`, `wallet_info`, `wallet_config_status`, `identity_status`, `read_entry`, `search_entries`, `grep_entries`, `upgrade_timestamped`, `token_service_status`, `lookup_recipient`, **`connect_status`** |
| `account` | `account_status`, `account_list`, `account_create`, `account_select`, `account_register_email`, `account_verify_email`, `account_create_wallet`, `account_import_wallet`, `account_link_wallet`, `account_provision_identity`, `account_remove`, `account_logout`, `account_initialize`, **`fund_wallet`**, `wallet_config_status`, `identity_status`, **`connect_status`** |

### `auto` capabilities (default)

When unset or set to `auto`, the server resolves capabilities at startup from the NeoZip connection store:

| Connect state | Resolved groups |
|---------------|-----------------|
| `phase: ready` and access token valid | `zip`, `blockchain`, `readonly` |
| Otherwise (no profile, incomplete setup, expired token) | `zip`, `readonly` |

After `neozip-connect` finishes, reload MCP in your host (Cursor Settings, `claude mcp list`, etc.) so blockchain tools appear. Use an explicit comma list (e.g. `zip,readonly` or `zip`) to pin behavior regardless of connect state.

### Installed stdio: startup vs Token Service tools

The MCP server **starts by default** without requiring Token Service setup. With **`auto`** capabilities (default), blockchain tools are exposed only after `neozip-connect` reaches `phase: ready`. Tools that need the service (`stamp`, `compress` with `timestamp`/`tokenize`/`recipientEmails`, etc.) return a setup message at runtime when connect is incomplete.

Optional **startup gate** (server exits until `phase: ready`):

- Resolved capabilities include `blockchain` or `account` (happens automatically when `auto` and connect is ready)
- `NEOZIP_MCP_REQUIRE_ACCOUNT=true`

For strict stdio installs: run `neozip-connect`, then reload MCP.

**Host setup:** [installation-guides/INSTALL_CLAUDE_CODE.md](./installation-guides/INSTALL_CLAUDE_CODE.md), [installation-guides/INSTALL_CLAUDE_WORKSPACE.md](./installation-guides/INSTALL_CLAUDE_WORKSPACE.md), Cursor — package README and [`.cursor/mcp.json.global.example`](../.cursor/mcp.json.global.example).

**MCP protocol:** The server is dual-era. Hosts that open with `initialize` (Claude Code, Cursor) keep working. Hosts that speak MCP **2026-07-28** (`server/discover`) get the stateless path from the same stdio process.

All file paths must fall within the configured sandbox (`NEOZIP_MCP_SANDBOX_PATHS`, default: current working directory and home directory). Operations that read or write files validate paths before execution.

All tools return MCP text content. Errors are returned as `Error: <message>` rather than thrown.

---

## ZIP Operations

### `compress`

Create a ZIP archive from one or more files or directories.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `input` | `string` or `string[]` | Yes | File or directory path(s) to include in the archive. Directories are expanded recursively. |
| `output` | `string` | Yes | Output archive path (`.zip` or `.nzip`). Parent directories are created if needed. |
| `options` | `object` | No | Compression and metadata options (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `level` | `number` (0–9) | `6` | Compression level. Higher values generally produce smaller files at the cost of speed. |
| `method` | `"deflate"` \| `"zstd"` \| `"store"` | `"zstd"` | Compression method. Default is Zstandard; use `deflate` or `store` to override. |
| `password` | `string` | — | Password for encrypted archives. When set, entries are encrypted (default method: **NeoZip AES-256**). |
| `encryptionMethod` | `"zipcrypto"` \| `"aes256"` \| `"neo-aes256"` | `"neo-aes256"` (when `password` set) | PKZIP ZipCrypto, WinZip AES-256, or NeoZip AES-256. |
| `encryptionStrength` | `1` \| `2` \| `3` | — | **Deprecated.** Maps to `encryptionMethod`: `1` → zipcrypto, `2` → aes256, `3` → neo-aes256. Ignored when `encryptionMethod` is set. |
| `useSHA256` | `boolean` | `false` | Per-entry SHA-256 hashes and merkle root. **Auto-enabled** when `timestamp` or `tokenize` is `true`. Only needed for plain archives when you want merkle metadata without Token Service or on-chain steps. |
| `timestamp` | `boolean` | `false` | After compression, submit the merkle root to the **NeoZip Token Service** and embed `META-INF/TS-SUBMIT.NZIP`. Requires verified email via **neozip-connect** (or `options.recipientEmail`). Implies `useSHA256`. Mutually exclusive with `tokenize`. |
| `tokenize` | `boolean` | `false` | After compression, mint the merkle root on-chain and embed `META-INF/TOKEN.NZIP`. Requires wallet from **neozip-connect** (`finish`). Implies `useSHA256`. Mutually exclusive with `timestamp` — use this when a wallet is available; tokenized archives provide on-chain proof and supersede the timestamp-only path. |
| `recipientEmail` | `string` | connect profile email | Verified email for Token Service timestamp submission (used when `timestamp: true`). Also used as sender when `includeSenderAsRecipient` is true. |
| `recipientEmails` | `string[]` | — | Token Service emails for **recipient encryption** (`META-INF/ACCESS.NZIP`). Mutually exclusive with `password`, `timestamp`, and `tokenize`. |
| `includeSenderAsRecipient` | `boolean` | `true` | When `recipientEmails` is set, also encrypt for the neozip-connect profile email if that account has a provisioned public key. |
| `serverUrl` | `string` | connect profile URL | NeoZip Token Service base URL. |
| `network` | `string` | connection `defaultNetwork` | Blockchain network for `tokenize` (e.g. `base-sepolia`, `base-mainnet`). Must be allowed for the Token Service origin. `NEOZIP_NETWORK` is a session override. |
| `comment` | `string` | — | Archive comment stored in ZIP metadata. |
| `overwrite` | `boolean` | `false` | Overwrite `output` if it already exists. When `false`, the operation fails if the file exists. |

**Archive types**

| Goal | Options |
|------|---------|
| Plain archive (default) | Omit `useSHA256`, `timestamp`, and `tokenize` |
| SHA-256 archive only | `useSHA256: true` |
| Timestamped `.nzip` | `timestamp: true` (+ verified recipient email) |
| Tokenized `.nzip` | `tokenize: true` (+ wallet on supported network) |
| Password-protected | `password` (+ optional `encryptionMethod`) |
| Recipient-encrypted | `recipientEmails` (public keys from Token Service) |

Examples with relative paths run from `packages/neozip-mcp` in the NeoZip monorepo and use its shared sample test corpus (`../../test-corpus/sample`); substitute your own files.

**Recipient encryption (public-key)**

- Uses `neozip-blockchain/encryption`: inner NeoZip AES-256 payload + ECIES-wrapped keys in `META-INF/ACCESS.NZIP`.
- Recipients must have provisioned X25519 keys on the Token Service (`GET /crypto/public?email=`). Use **`lookup_recipient`** before compress to verify an email.
- **Opening** archives: configure identity private key in MCP env only — `NEOZIP_IDENTITY_PRIVATE_KEY_HEX`, or `NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN` + `NEOZIP_WALLET_PASSKEY` (wallet unwrap). Not supported via tool arguments.
- Cannot combine with `password`, `timestamp`, or `tokenize` in one `compress` call.

**Example — recipient-encrypted archive**

```json
{
  "input": ["../../test-corpus/sample/references.txt"],
  "output": "test/output/sample-recipient.nzip",
  "options": {
    "recipientEmails": ["colleague@example.com"],
    "includeSenderAsRecipient": true,
    "overwrite": true
  }
}
```

**Password encryption**

- Supported via neozipkit: legacy **ZipCrypto** (`zipcrypto`), **WinZip AES-256** (`aes256`), and **NeoZip AES-256** (`neo-aes256`, default when only `password` is provided).
- When `password` is set, compression uses **deflate** instead of zstd (neozipkit encrypted path).
- **Security:** passwords appear in MCP tool-call JSON (visible to the model). Prefer scripted automation over chat-inline secrets for production archives.
- **Blockchain:** `useSHA256`, `timestamp`, and `tokenize` operate on encrypted payloads; verification tools still need `options.password` to decrypt entries first.

**Example — encrypted archive**

```json
{
  "input": ["docs/OPERATIONS.md"],
  "output": "test/output/encrypted.nzip",
  "options": {
    "password": "your-secret",
    "encryptionMethod": "neo-aes256",
    "overwrite": true
  }
}
```

**Example — plain archive**

```json
{
  "input": ["../../test-corpus/sample"],
  "output": "test/output/sample.nzip",
  "options": {
    "overwrite": true
  }
}
```

**Example — timestamped archive**

```json
{
  "input": ["../../test-corpus/sample"],
  "output": "test/output/sample-timestamped.nzip",
  "options": {
    "timestamp": true,
    "overwrite": true
  }
}
```

**Example — tokenized archive**

```json
{
  "input": ["../../test-corpus/sample"],
  "output": "test/output/sample-tokenized.nzip",
  "options": {
    "tokenize": true,
    "overwrite": true
  }
}
```

**Legacy example — explicit SHA-256 only**

```json
{
  "input": ["/home/user/documents/report.pdf", "/home/user/documents/data/"],
  "output": "/home/user/archives/report.nzip",
  "options": {
    "method": "zstd",
    "level": 9,
    "useSHA256": true,
    "overwrite": true
  }
}
```

**Output**

Summary including output path, file count, archive size, and when applicable merkle root / Token Service batch ID / on-chain token ID.

---

### `extract`

Extract a ZIP archive to a directory. Pruned archives (`META-INF/PRUNE.NZIP`) are rebuilt and checked automatically; see [Pruned Archives](#pruned-archives).

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `input` | `string` | Yes | Path to the ZIP archive. |
| `output` | `string` | Yes | Destination directory for extracted files. |
| `options` | `object` | No | Extraction behavior (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `password` | `string` | — | Password for encrypted archives. |
| `overwrite` | `boolean` | `false` | Overwrite existing files at the destination. When `false`, existing files are skipped. |
| `createDirectories` | `boolean` | `true` | Create the output directory (and parent paths) if it does not exist. |
| `preserveTimestamps` | `boolean` | `false` | Preserve original file modification times from the archive. |

**Example**

```json
{
  "input": "/home/user/archives/report.nzip",
  "output": "/home/user/extracted/report",
  "options": {
    "overwrite": true,
    "preserveTimestamps": true
  }
}
```

**Output**

Summary with extracted file count, output path, and skipped file count (if any).

---

### `list`

List the contents of a ZIP archive.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `input` | `string` | Yes | Path to the ZIP archive. |
| `options` | `object` | No | Listing format options (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `password` | `string` | — | Password for encrypted archives. |
| `verbose` | `boolean` | `false` | Include compressed size, compression method, and modification date per entry. |
| `format` | `"text"` \| `"json"` | `"text"` | Return terminal-style text or a structured JSON manifest with `isTextSafe` per entry. |

**Example**

```json
{
  "input": "/home/user/archives/report.nzip",
  "options": { "verbose": true }
}
```

**Output**

Formatted listing with entry names, sizes, optional compression details, and archive totals (uncompressed size, compressed size, compression ratio).

---

### `info`

Get detailed metadata about a ZIP archive.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `input` | `string` | Yes | Path to the ZIP archive. |
| `options` | `object` | No | Archive access options (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `password` | `string` | — | Password for encrypted archives. |
| `format` | `"text"` \| `"json"` | `"text"` | Return terminal-style text or a structured JSON manifest with entry summaries and merkle root. |

**Example**

```json
{
  "input": "/home/user/archives/report.nzip"
}
```

**Output**

Archive path, file size on disk, entry count, uncompressed/compressed totals, compression ratio, compression methods used, encrypted entry count and **encryption schemes** (if any), per-entry `encryptionScheme` in JSON manifests, archive comment (if present), **merkle root** (when entries contain SHA-256 hashes; for pruned archives, the root over the rebuilt files), **archiveKind** (`plain`, `timestamped-pending`, `timestamped-confirmed`, `tokenized`), and **blockchain** verification object when timestamp/token metadata is present (JSON format).

---

### `test`

Test the integrity of a ZIP archive by verifying each file entry. In pruned archives, method 208 entries are rebuilt and checked against their recorded size and CRC-32 (and SHA-256 when recorded).

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `input` | `string` | Yes | Path to the ZIP archive. |
| `options` | `object` | No | Verification options (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `password` | `string` | — | Password for encrypted archives. |
| `verifyPassword` | `boolean` | `false` | Decrypt encrypted payload entries with `password` and confirm a wrong password does not yield the same plaintext. Requires `password`. |
| `skipHashCheck` | `boolean` | `false` | Skip SHA-256 / merkle hash verification during entry tests. |
| `skipBlockchainCheck` | `boolean` | `false` | Skip Token Service / on-chain verification for timestamped or tokenized archives. |

For archives with `META-INF/TS-SUBMIT.NZIP`, `META-INF/TIMESTAMP.NZIP`, or `META-INF/TOKEN.NZIP`, **test** also reports blockchain verification status (`VERIFIED`, `PENDING`, or `FAILED`) without failing payload integrity when the timestamp is still pending confirmation. When on-chain status is **PENDING**, output explains that the digest is queued at the Token Service until the batch is submitted to the blockchain. Archives that still contain `META-INF/TS-SUBMIT.NZIP` after the batch is confirmed emit a **WARNING**: on-chain checks go through the Token Service and cannot be verified independently until **upgrade** replaces submission metadata with `META-INF/TIMESTAMP.NZIP`.

**Example**

```json
{
  "input": "/home/user/archives/report.nzip",
  "options": { "skipHashCheck": false }
}
```

**Example — verify password on encrypted archive**

```json
{
  "input": "test/output/sample-encrypted.nzip",
  "options": {
    "password": "test-password",
    "verifyPassword": true
  }
}
```

Fixture and cursor scenarios use the standard test password **`test-password`** (see `FIXTURE_TEST_PASSWORD` in `src/archive/encryption.ts`).

**Output**

Per-entry pass/fail status, overall integrity summary (`PASSED` or `FAILED`), optional **Password decrypt verification** when `verifyPassword` is true, and when metadata is present, blockchain verification status for timestamped or tokenized archives.

---

### `read_entry`

Read the text contents of a specific file inside a ZIP archive **without extracting the entire package**. Supports pagination to protect LLM context limits.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `input` | `string` | Yes | Path to the ZIP archive. |
| `entryPath` | `string` | Yes | Relative path of the file inside the archive. |
| `options` | `object` | No | Archive access options (see below). |
| `offset` | `number` | No | Character offset to start reading from (default `0`). |
| `maxChars` | `number` | No | Maximum characters to return (default from `NEOZIP_MCP_DEFAULT_MAX_CHARS`, capped by `NEOZIP_MCP_MAX_READ_CHARS`). |
| `translate` | `boolean` | No | Apply content translators for JSON/CSV (default `true`). |

**Options (`options`)**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `password` | `string` | — | Password when the target entry (or archive) is encrypted. |

**Example**

```json
{
  "input": "/home/user/archives/project.nzip",
  "entryPath": "src/index.ts",
  "offset": 0,
  "maxChars": 8000
}
```

**Output (JSON)**

```json
{
  "file_path": "src/index.ts",
  "total_characters": 45000,
  "has_more": true,
  "next_offset": 8000,
  "content": "/* file contents... */"
}
```

Content translators (Phase 1): plain text passthrough, JSON pretty-print/summarize, CSV to Markdown table. PDF, DOCX, XLSX, and XML are deferred.

---

### `search_entries`

Search file names inside a ZIP archive by keyword or regex without reading file contents.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `input` | `string` | Yes | Path to the ZIP archive. |
| `query` | `string` | Yes | Keyword, glob pattern (`*`, `?`), or regex pattern. |
| `options` | `object` | No | Search options (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `mode` | `"keyword"` \| `"regex"` | `"keyword"` | Match mode for the query. |
| `caseSensitive` | `boolean` | `false` | Case-sensitive matching. |
| `password` | `string` | — | Password for encrypted archives (required to read encrypted entry metadata). |

**Example**

```json
{
  "input": "/home/user/archives/project.nzip",
  "query": "src/**/*.ts",
  "options": { "mode": "keyword" }
}
```

**Output**

JSON object with `matchCount` and `matches[]` including `path`, `uncompressedSize`, `isTextSafe`, and `contentType`.

---

### `grep_entries`

Search for text strings or regex matches **inside file contents** within a ZIP archive without extracting files to disk. Only scans `isTextSafe` entries.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `input` | `string` | Yes | Path to the ZIP archive. |
| `pattern` | `string` | Yes | Text or regex pattern to search for in file contents. |
| `options` | `object` | No | Grep options (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `mode` | `"keyword"` \| `"regex"` | `"keyword"` | Match mode for the pattern. |
| `caseSensitive` | `boolean` | `false` | Case-sensitive matching. |
| `pathFilter` | `string` | — | Optional glob or path prefix to limit scanned entries (e.g. `src/**/*.ts`). |
| `maxMatches` | `number` | `NEOZIP_MCP_GREP_MAX_MATCHES` | Cap total matches returned. |
| `contextLines` | `number` | `0` | Lines of context before/after each match. |
| `maxSnippetChars` | `number` | `NEOZIP_MCP_GREP_MAX_SNIPPET_CHARS` | Max characters per match snippet. |
| `password` | `string` | — | Password for encrypted archives (required to decrypt and scan entry bodies). |

**Example**

```json
{
  "input": "/home/user/archives/project.nzip",
  "pattern": "function handleError",
  "options": {
    "mode": "keyword",
    "pathFilter": "src/**/*.js",
    "contextLines": 1
  }
}
```

**Output (JSON)**

```json
{
  "archive": "/home/user/archives/project.nzip",
  "pattern": "function handleError",
  "mode": "keyword",
  "filesScanned": 12,
  "filesSkipped": 3,
  "matchCount": 1,
  "truncated": false,
  "matches": [
    {
      "path": "src/utils.js",
      "line": 87,
      "column": 10,
      "snippet": "export function handleError(err) {",
      "contextBefore": ["..."],
      "contextAfter": ["..."]
    }
  ]
}
```

Entries larger than `NEOZIP_MCP_GREP_MAX_FILE_BYTES` (default 1 MB) are skipped. Binary or non-text-safe files are skipped without error.

---

## MCP Resources (`zip://`)

When ZIP read tools are enabled, the server exposes a resource template for direct archive entry access:

| URI pattern | Description |
|-------------|-------------|
| `zip://{archivePath}` | JSON manifest of archive entries |
| `zip://{archivePath}/{entryPath}` | Translated text content of a single entry |

Example: `zip:///home/user/archives/project.nzip/src/index.ts`

Pass optional resource argument **`password`** when reading encrypted entries (same as `read_entry` / `grep_entries`).

Resources reuse the same sandbox validation, in-memory extraction, and translators as `read_entry`.

---

## ZipWiki Packages (`.zipwiki`)

ZipWiki packages are NeoZip archives with a `META-INF/manifest.json`, parsed markdown under `wiki/parsed/`, and optional OKF concept cards under `wiki/okf/`. The `wiki_*` tools query them through **neozip-wiki**, the same library used by `neozip wiki …` in NeoZip CLI and by the ZipWiki MCP, so results match across all three.

These tools only query packages. Create or update packages with ZipWiki (`zipwiki pack` or the ZipWiki MCP `pack` tool).

**Common rules**

- `package` is optional. When omitted, the server uses `wiki.zipwiki` from the first sandbox root that contains one (not the host's working directory).
- ZipWiki handling applies **only** when `META-INF/manifest.json` identifies the file as ZipWiki (`"format": "neozip"` and `"zipwiki"` in `profiles`). Regular `.zip` and `.nzip` archives are not affected and are processed by the ZIP tools above (`list`, `info`, `read_entry`, `grep_entries`, `extract`, …). If a `wiki_*` tool is pointed at a non-ZipWiki archive, it returns an error naming those tools.
- Accepted extensions for `wiki_*`: `.zipwiki`, `.nzip`, `.zip` (the manifest, not the extension, decides).
- Every read is integrity-checked (SHA-256 when present, otherwise CRC-32) and fails closed.
- Errors carry the library code: `Not found [not_found]`, `Invalid arguments [invalid_args]`, or `Integrity check failed [integrity_failed]`.
- `format: "text"` (where supported) returns human-readable output; the default is JSON.

**Recommended agent sequence**

1. **wiki_open** for the catalog and read hints
2. **wiki_search** (ranked hits) or **wiki_query** (hits plus cited passages)
3. **wiki_read** with `okf` first, then `parsed` only if more detail is needed
4. **wiki_origin** for originals omitted from the package
5. **wiki_extract** only when a filesystem path is required

### `wiki_open`

Catalog of a package: manifest summary, OKF concepts, parsed documents, origins, and the recommended read sequence.

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `package` | `string` | No | Package path (default `wiki.zipwiki` in a sandbox root) |
| `format` | `"json"` \| `"text"` | No | Output format (default `json`) |

### `wiki_search`

Ranked search. OKF concept cards rank first; parsed markdown is the evidence fallback. Each hit includes a snippet and `readHints` (for example `okfStem`) for **wiki_read**.

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `package` | `string` | No | Package path |
| `query` | `string` | Yes | Search terms |
| `in` | `"okf"` \| `"parsed"` \| `"okf,parsed"` | No | Search scope (default both) |
| `limit` | `number` | No | Max hits (clamped to 1–50) |
| `format` | `"json"` \| `"text"` | No | Output format |

### `wiki_query`

Search plus evidence: returns hits with cited passages, reads the top hits in full (`topK`), and reports gaps where no text extract was stored.

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `package` | `string` | No | Package path |
| `query` | `string` | Yes | Question or search terms |
| `in` | `"okf"` \| `"parsed"` \| `"okf,parsed"` | No | Search scope |
| `limit` | `number` | No | Max hits (clamped to 1–50) |
| `readTopK` | `number` (0–10) | No | Top hits to read in full (default 3) |
| `maxBytes` | `number` | No | Bytes per read (capped by `NEOZIP_MCP_MAX_READ_CHARS`) |

### `wiki_read`

Stream-read one item without extracting. Pass exactly one of `manifest`, `okf`, `parsed`, or `path`.

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `package` | `string` | No | Package path |
| `manifest` | `boolean` | One of | Read `META-INF/manifest.json` |
| `okf` | `string` | One of | OKF concept stem (e.g. `solar` for `wiki/okf/solar.md`) |
| `parsed` | `string` | One of | Parsed document name (e.g. `report.pdf`) |
| `path` | `string` | One of | Any entry path |
| `offset` | `number` | No | Byte offset for paging |
| `maxBytes` | `number` | No | Bytes to return (capped by `NEOZIP_MCP_MAX_READ_CHARS`); `truncated: true` when more remains |
| `format` | `"json"` \| `"text"` | No | Output format |

### `wiki_extract`

Extract entries to a directory with integrity checks and zip-slip protection.

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `package` | `string` | No | Package path |
| `dest` | `string` | Yes | Destination directory (must be inside the sandbox) |
| `paths` | `string[]` | No | Entries to extract (default all) |
| `overwrite` | `boolean` | No | Replace existing files |

### `wiki_origin`

Resolve the original document recorded for a parsed entry (Extra Field `0x014F`). Without `fetch`, returns the origin URI, size, and checksums only.

With `fetch: true`, downloads the original (HTTP(S) or `file:`) and verifies CRC-32 / SHA-256 before writing. Fetching is **disabled unless `NEOZIP_MCP_WIKI_ALLOW_ORIGIN_FETCH=true`**. `file:` origins must be inside the sandbox.

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `package` | `string` | No | Package path |
| `parsed` | `string` | One of | Parsed document name |
| `path` | `string` | One of | Parsed entry path or primary path |
| `fetch` | `boolean` | No | Download and verify the original |
| `dest` | `string` | No | With `fetch`: file, or directory (trailing `/`), inside the sandbox. Omit to verify without writing |
| `overwrite` | `boolean` | No | Replace an existing file |

### `wiki_verify`

Check every entry (SHA-256 when present, otherwise CRC-32) and flag paths that do not belong in a ZipWiki package. Returns `ok`, `checked`, `failed`, per-entry results, `forbidden` paths, and two structural errors that also make `ok` false: `orphans` (a parse or asset whose document is missing) and `mixedRoots` (a second AI root).

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `package` | `string` | No | Package path |
| `format` | `"json"` \| `"text"` | No | `text` gives `unzip -t` style output |

---

## Pruned Archives

A pruned archive is a `.nzip` built by **neozip-prune** (the same library as `neozip prune` in NeoZip CLI). Parts that repeat across documents, such as fonts, styles, themes and images in Office files (`.docx`, `.xlsx`, `.pptx` and other ZIP containers), are stored once under `META-INF/PRUNE/ITEMS/` (compression method **209**). Each document is stored as a small skeleton entry (compression method **208**) that is rebuilt byte-for-byte on extraction. Files with no shared parts are stored as plain zstd entries.

**PDF stream pruning is on by default** (neozip-prune 1.0). Encrypted PDFs stay whole. Set `options.pdf` to `false` to store every PDF as a plain entry. Default create also unpacks Deflate/Flate members into the solid pack (`matchMode` `0x04`, manifest v3); `options.unpack: false` uses PART_CRC32 sharing only (manifest v1).

Archives written by neozip-mcp 0.9.0-beta (neozip-prune 0.1.0) use an older format that later neozip-prune cannot read; extract them with 0.9.0-beta and run `prune_create` again. Format reference: [NEOZIP_PRUNE_FORMAT.md](https://github.com/NeoWareInc/neozip/blob/main/packages/neozip-prune/docs/NEOZIP_PRUNE_FORMAT.md) in the NeoZip monorepo.

- An archive is treated as pruned **only** when it contains a valid `META-INF/PRUNE.NZIP` manifest. Regular `.zip` / `.nzip` archives (and `.zipwiki` packages) are not affected.
- The existing tools handle pruned archives automatically:
  - **extract** rebuilds method 208 entries (size and CRC-32 checked, plus SHA-256 when recorded) and honors `overwrite`. The prune internals (`META-INF/PRUNE.NZIP`, `META-INF/PRUNE/**`) are not written to the output; blockchain proof sidecars (`META-INF/TS-SUBMIT.NZIP`, `TIMESTAMP.NZIP`, `TOKEN.NZIP`) are, as for regular archives.
  - **test** rebuilds and checks every method 208 entry; a damaged shared part reports `FAIL: integrity_failed`.
  - **read_entry**, **grep_entries** and `zip://` resources rebuild the entry in memory (text entries only, as for regular archives).
  - **list** / **info** show method `Prune` and `archiveKind: "pruned"`; JSON output adds a `prune` block and the **Merkle root** (see [Blockchain proofs on pruned archives](#blockchain-proofs-on-pruned-archives)).
  - **stamp**, **verify**, **mint** (with `input`) and **upgrade_timestamped** accept pruned archives; `test` and `info` also report the proof status.
- `compress` has no prune option; use `prune_create` (it has its own `timestamp` / `tokenize` options).
- Other unzip tools list method 208 entries but cannot extract them. Share pruned archives only with people who use NeoZip tools.
- `prune_create` records each file's SHA-256, so extract and test check size, CRC-32 and SHA-256. Archives from other tools may omit SHA-256; those are checked by size and CRC-32.
- Best fit: collections of Office documents from one source (shared templates, fonts, branding). Run `prune_analyze` (or `prune_create` with `dryRun`) first to see the savings.

### Blockchain proofs on pruned archives

Pruned archives can be timestamped and tokenized like regular archives (`neozip-prune/blockchain`, the same routines as `neozip prune create -ts` / `-b` in NeoZip CLI).

- **Merkle root.** The root is the standard APPNOTE v1 root over the **rebuilt bytes** of every content entry, so it equals the root of a regular ZIP holding the same files under the same names. neozip-prune rebuilds each entry as a stream (nothing is extracted and no file is held whole in memory), so computing it reads the whole archive. Damaged content yields no root.
- **Sidecars are appended in place.** `META-INF/TS-SUBMIT.NZIP` (pending timestamp), `META-INF/TIMESTAMP.NZIP` (confirmed) and `META-INF/TOKEN.NZIP` (token) are added to the end of the archive; no entry is recompressed, so there is no size limit. A new `TS-SUBMIT` removes older `TIMESTAMP` / `TOKEN` proofs, a new `TIMESTAMP` replaces `TS-SUBMIT`, and a `TOKEN` replaces `TS-SUBMIT` and keeps `TIMESTAMP` (APPNOTE sections 8.4 / 8.6). A proof for other content is reported as a mismatch.
- **Timestamp** (`prune_create` with `options.timestamp`, or `stamp` on an existing pruned archive): submit the root to the Token Service, then run `upgrade_timestamped` once the batch is on-chain. It writes a new file with `TIMESTAMP.NZIP`; the input is not modified.
- **Tokenize** (`prune_create` with `options.tokenize`): mint from the connected wallet. `options.tokenMode` chooses what happens when a token already exists for the root: `default` attaches one the wallet owns (else mints a new one), `mint` always mints. Unlike the CLI, the MCP never prompts.
- **Mint a confirmed timestamp** (`mint` with `input`): mints a TimestampProofNFT from `TIMESTAMP.NZIP` and writes a copy with `TOKEN.NZIP`.
- **Verify** (`verify`, `test`, `info`, `prune_info`): the archive is rebuilt to bind the proof to the current files. `verify` accepts timestamp and token proofs on pruned archives; `test` / `info` append the blockchain status; `prune_info` reports an offline check (no Token Service or chain call).
- `neozip-connect` is required for any proof. Network and setup problems fail **before** `prune_create` writes the archive. If the archive was written but the proof then fails, the error says so and the archive is kept.

### `prune_analyze`

Dry run: lists each input's parts and reports the shared ones. Writes nothing. Returns `files` (per-file mode), `inputBytes`, `prunableBytes`, `byType`, and the top `sharedParts`.

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `input` | `string` \| `string[]` | Yes | Files or directories. A file keeps its base name; a directory contributes every file below it, named relative to the directory's parent |

### `prune_create`

Create a pruned `.nzip`. Inputs and output are sandbox-validated; the output is excluded from the inputs and its parent directories are created.

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `input` | `string` \| `string[]` | Yes | Files or directories (same naming as `prune_analyze`) |
| `output` | `string` | Yes | Output path; must end in `.nzip` |
| `options.level` | `number` | No | zstd level 1–22 for plain entries (default 7) |
| `options.verify` | `boolean` | No | Rebuild and check every file after writing (default `true`) |
| `options.overwrite` | `boolean` | No | Replace an existing output (default `false`) |
| `options.dryRun` | `boolean` | No | Analyze only; write nothing (blockchain options are skipped) |
| `options.pdf` | `boolean` | No | Part-prune PDF stream bodies (default `true`). `false` stores each PDF whole |
| `options.unpack` | `boolean` | No | Unpack Deflate/Flate members into the solid pack (`matchMode` `0x04`, default `true`). `false` is PART_CRC32 sharing only (manifest v1) |
| `options.threads` | `number` | No | Worker threads for preflate unpack |
| `options.maxMemberMb` | `number` | No | Max compressed member size considered for unpack, in MiB (default 64) |
| `options.maxInflatedMb` | `number` | No | Max inflated size per member, in MiB (default 256) |
| `options.timestamp` | `boolean` | No | Submit the archive Merkle root to the Token Service and append `META-INF/TS-SUBMIT.NZIP`. Needs a verified email from `neozip-connect` (or `options.recipientEmail`). Mutually exclusive with `tokenize` |
| `options.tokenize` | `boolean` | No | Mint a token for the Merkle root from the connected wallet and append `META-INF/TOKEN.NZIP`. Needs a wallet from `neozip-connect`. Mutually exclusive with `timestamp` |
| `options.tokenMode` | `"default"` \| `"mint"` | No | With `tokenize`, when a token already exists for the root: `default` reuses one the wallet owns (else mints), `mint` always mints |
| `options.recipientEmail` | `string` | No | Token Service email for `timestamp` (default: the connect profile) |
| `options.serverUrl` | `string` | No | Token Service URL override for `timestamp` |
| `options.network` | `string` | No | Network for `timestamp` / `tokenize` (default: the connection's `defaultNetwork`; must be allowed for the Token Service origin) |

Returns `archiveSize`, `inputBytes`, `savedPercent`, `prunedItems`, `prunedItemBytes`, `skeletonBytes`, `plainBytes`, `formatVersion`, `matchMode`, `verified`, and per-entry `mode` / sizes. Default create is manifest v3 / `matchMode` `0x04`; when savings live in the solid pack, `flatePack` is present and `prunedItems` may be 0. With `timestamp` or `tokenize` it also returns `proof` (`kind`, `merkleRoot`, `network`, `sidecar`, plus `status` / `batchId` for a timestamp and `tokenId` / `transactionHash` / `reusedToken` for a token). Call `connect_status` first.

**Example — pruned archive with a timestamp**

```json
{
  "input": "/home/user/reports",
  "output": "/home/user/reports.nzip",
  "options": { "timestamp": true }
}
```

### `prune_info`

Describe a pruned archive: format version, `matchMode`, creation tool and time, shared parts, and per-entry mode and sizes. When the archive carries a timestamp or token, `proof` reports its `kind`, `status` (for example `pending`, `confirmed-offline`, `token-unverified`, `merkle-mismatch`), `merkleMatch` and `merkleRoot` from an offline check (use `verify` to ask the Token Service / chain); `proof` is `null` when there is none, and the archive is then not rebuilt. For a regular archive, returns `{ "pruned": false, ... }` instead of an error.

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `input` | `string` | Yes | Archive path |

---

## Blockchain Operations

Blockchain tools use [neozip-blockchain](https://www.npmjs.com/package/neozip-blockchain). Wallet-backed operations require a wallet configured via **neozip-connect** (`~/.neozip/connection/`).

Default network comes from the active connection's `defaultNetwork` (testnet / local → `base-sepolia`, production → `base-mainnet`). `NEOZIP_NETWORK` is a session override and is rejected when it is outside the Token Service origin allowlist.

Production Token Service (and local sandbox) may require Stripe membership for stamp / prepare-mint (HTTP 402). Run `neozip-connect membership` in a terminal — MCP tools do not open checkout. `fund_wallet request` remains testnet-only; production Base Mainnet funding is refused client-side.

---

### `mint`

Mint a ZIP merkle root as an NFT on the blockchain (Base network). For a **pruned archive** with a confirmed timestamp, pass `input` instead: it mints a TimestampProofNFT and writes a copy of the archive with `META-INF/TOKEN.NZIP`.

**Requirements**

- Wallet private key configured
- Either a valid 64-character hex merkle root (APPNOTE v1 from `info` / stamp) **or** a pruned archive `input` that has `META-INF/TIMESTAMP.NZIP` (run `stamp` and then `upgrade_timestamped` first; an archive with only a pending `TS-SUBMIT.NZIP` is refused)

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `merkleRoot` | `string` | One of `merkleRoot` / `input` | 64-character hex APPNOTE Merkle root to mint. |
| `input` | `string` | One of `merkleRoot` / `input` | Pruned archive with a confirmed timestamp. Other archive types: pass their `merkleRoot` (from `info`). |
| `output` | `string` | No | Output archive for `input`. Defaults to `<input>-nft.nzip`; the input is never modified. |
| `options` | `object` | No | Minting options (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `network` | `string` | connection `defaultNetwork` | Target blockchain network (e.g. `base-sepolia`, `base-mainnet`). Must be allowed for the Token Service origin. |
| `overwrite` | `boolean` | `false` | With `input`: overwrite `output` if it already exists. |

**Example**

```json
{
  "merkleRoot": "a1b2c3d4e5f6789012345678901234567890abcdef1234567890abcdef123456",
  "options": {
    "network": "base-sepolia"
  }
}
```

**Output**

Token ID, transaction hash, network, and merkle root on success. With `input`, also the output archive path, block, and contract address.

---

### `verify`

Verify a tokenized ZIP file by checking `META-INF/TOKEN.NZIP` metadata against the blockchain. **Pruned archives** are rebuilt to calculate the Merkle root, and `verify` then also accepts timestamp proofs (`META-INF/TS-SUBMIT.NZIP` / `TIMESTAMP.NZIP`); a proof for other content is reported as `FAILED` with a mismatch message.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `input` | `string` | Yes | Path to the tokenized ZIP archive. |
| `options` | `object` | No | Verification options (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `password` | `string` | — | Password when payload entries are encrypted. |
| `network` | `string` | — | Network hint for verification (passed through to verifier when supported). |
| `skipHash` | `boolean` | `false` | Skip local merkle root / hash comparison during verification. |

**Example**

```json
{
  "input": "/home/user/archives/tokenized.nzip",
  "options": { "skipHash": false }
}
```

**Output**

Verification status (`VERIFIED` or `FAILED`), token ID, network, calculated merkle root, and any verifier message.

---

### `stamp`

Submit a ZIP archive's merkle root to the **NeoZip Token Service** for blockchain timestamping. Pruned archives are supported: the root is calculated from the rebuilt files and `META-INF/TS-SUBMIT.NZIP` is appended in place (no recompression). If the pruned archive already has a timestamp or token bound to the same root, `stamp` refuses to replace it.

The archive must have readable content entries so an APPNOTE v1 Merkle root can be computed (`getMerkleRootAsync`). Create with `compress` and `options.timestamp: true`, `options.tokenize: true`, or `useSHA256: true`. Stamping requires a verified recipient email on the Token Service. Production origin also requires active membership (`neozip-connect membership`). Metadata is embedded as `META-INF/TS-SUBMIT.NZIP`.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `input` | `string` | Yes | Path to the ZIP archive. |
| `options` | `object` | No | Token Service options (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `recipientEmail` | `string` | connect profile email | Verified email address for Token Service authentication. |
| `serverUrl` | `string` | connect profile URL or library default | NeoZip Token Service base URL. |

**Configuration source**

| Source | Setting |
|--------|---------|
| `neozip-connect` (`~/.neozip/connection/`) | Verified email, access token, wallet key, Token Service URL |

**Example**

```json
{
  "input": "/home/user/archives/report.nzip",
  "options": {
    "recipientEmail": "user@example.com",
    "serverUrl": "https://testnet.token-service.neozip.io"
  }
}
```

**Output**

Submission confirmation with merkle root, server URL, digest, status, and batch ID (when returned by the service).

---

### `upgrade_timestamped`

Upgrade Timestamped archive: replace pending submission metadata with confirmed timestamp metadata once the batch is on-chain. Pruned archives are supported: the archive is copied to `output` and `META-INF/TS-SUBMIT.NZIP` is replaced by `META-INF/TIMESTAMP.NZIP` in place; if the batch is not confirmed yet no output is left behind. The input is never modified.

Looks for timestamp metadata entries:

- Pending: `META-INF/TS-SUBMIT.NZIP`
- Confirmed: `META-INF/TIMESTAMP.NZIP`

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `input` | `string` | Yes | Path to the timestamped ZIP archive. |
| `output` | `string` | No | Output path for the upgraded archive. Defaults to `<input>-upgraded.<ext>`. |
| `options` | `object` | No | Token Service options (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `serverUrl` | `string` | `TOKEN_SERVICE_URL` or library default | NeoZip Token Service base URL. |
| `wait` | `boolean` | `true` | Poll Token Service until the batch is confirmed (5-minute timeout, 5-second interval). Set `false` for a single verify check. |
| `overwrite` | `boolean` | `false` | Overwrite `output` if it already exists. |

**Example**

```json
{
  "input": "/home/user/archives/pending.nzip",
  "output": "/home/user/archives/confirmed.nzip",
  "options": {
    "serverUrl": "https://testnet.token-service.neozip.io",
    "overwrite": true
  }
}
```

**Output**

Upgrade status, input/output paths, merkle root, and transaction hash when the batch is confirmed. Returns an informational message if the timestamp is already confirmed or not yet ready.

*(Legacy tool name `upgrade` was renamed to `upgrade_timestamped`.)*

---

### `wallet_info`

Display wallet and network status. Does not require a wallet key to run, but balance and address details are only shown when a key is configured.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `options` | `object` | No | Network selection (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `network` | `string` | `NEOZIP_NETWORK` | Network to query for chain ID, contract address, and balance. |

**Example**

```json
{
  "options": { "network": "base-sepolia" }
}
```

**Output**

Network name, chain ID, contract address, masked wallet key, wallet address, ETH balance (when RPC is available), and list of supported networks. When the balance is below the funding threshold (`0.001 ETH`), a hint points to `fund_wallet`.

---

### `fund_wallet`

Request a small native-gas grant for the local Data Wallet from the NeoZip Token Service funding API. The Token Service sends a fixed, cooldown-limited grant to the account's **own primary Data Wallet** — the recipient is chosen server-side and cannot be redirected by the caller.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `action` | `string` | No | `policy`, `status`, or `request`. Default `status`. |
| `confirm` | `boolean` | No | Required (`true`) for `action: request`. |
| `options` | `object` | No | Chain selection / `serverUrl` override (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `network` | `string` | `NEOZIP_NETWORK` | Network name used to resolve the chain ID. |
| `chainId` | `number` | — | Explicit chain ID (overrides `network`). |
| `serverUrl` | `string` | profile URL | Token Service base URL override. |

**Actions**

- `policy` — read-only; shows grant size and cooldown for the chain (no auth).
- `status` — shows eligibility, recipient address, and recent grants (Bearer).
- `request` — requests a grant (Bearer). **Gated** (see below).

**Gating (for `request` only)**

To prevent an agent from spending funds by accident, `request` requires **all** of:

- `NEOZIP_MCP_ALLOW_FUNDING=1` in the MCP environment.
- `confirm: true` in the tool input.
- A **testnet** chain (`84532`, `11155111`, `421614`), unless `NEOZIP_MCP_ALLOW_MAINNET_FUNDING=1`.

`policy` and `status` are always readable. An expired access token is silently renewed via the local Data Wallet before `status`/`request`.

**Example**

```json
{
  "action": "request",
  "confirm": true,
  "options": { "network": "base-sepolia" }
}
```

**Output**

For `policy`/`status`: the funding policy or eligibility summary. For `request`: the grant amount, recipient, transaction hash, and status — or a clear gating/refusal message.

---

## NeoZip Token Service

NeoZip Token Service tools manage the **account, identity, and recipient keys** used for timestamping and recipient encryption. They talk to the Token Service API (or report local neozip-connect readiness) and are configured via **neozip-connect** (`~/.neozip/connection/`) — they do **not** operate on ZIP archives directly.

The default service URL comes from the neozip-connect profile; override per call with `options.serverUrl` where supported.

---

### `lookup_recipient`

Look up a recipient's Token Service X25519 public key by verified email (unauthenticated `GET /crypto/public`). Does not return private keys. Use before `compress` with `options.recipientEmails` to confirm an email is provisioned.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `email` | `string` | Yes | Verified recipient email on the Token Service. |
| `options` | `object` | No | Optional `serverUrl` override. |

**Example**

```json
{
  "email": "colleague@example.com"
}
```

**Output (JSON)**

Success object with `identity`, `identityType` (`zipstamp`), `evmAddress`, `recipientSuites`, and `cryptoProvisionedAt` when available.

---

### `token_service_status`

Check whether an email is registered and verified on the NeoZip Token Service (required before timestamping).

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `email` | `string` | No | Email to check. Defaults to neozip-connect profile email when configured. |
| `options` | `object` | No | Token Service options (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `serverUrl` | `string` | `TOKEN_SERVICE_URL` or library default | NeoZip Token Service base URL. |

**Example**

```json
{
  "email": "user@example.com"
}
```

**Output**

Service URL, masked email, verified yes/no, and next-step hints.

---

### `token_service_register`

Register an email and send a 6-digit verification code. Requires `blockchain` capability.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `email` | `string` | Yes | Email address to register or re-send verification for. |
| `options` | `object` | No | Token Service options (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `serverUrl` | `string` | `TOKEN_SERVICE_URL` or library default | NeoZip Token Service base URL. |

**Example**

```json
{
  "email": "user@example.com"
}
```

**Output**

Confirmation that a verification email was sent; instructs user to call `token_service_verify` with the code.

---

### `token_service_verify`

Complete email verification with the 6-digit code from the registration email. Requires `blockchain` capability.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `email` | `string` | Yes | Email address being verified. |
| `code` | `string` | Yes | 6-digit verification code from email. |
| `options` | `object` | No | Token Service options (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `serverUrl` | `string` | `TOKEN_SERVICE_URL` or library default | NeoZip Token Service base URL. |

**Example**

```json
{
  "email": "user@example.com",
  "code": "123456"
}
```

**Output**

Verification success and reminder to run `neozip-connect verify` to store credentials, then reload MCP. Does not return or store Bearer session tokens in MCP env.

---

### `connect_status`

Fast **neozip-connect readiness** check for agents and users. No network calls; no secret values.

Call this **before** `compress` with `options.timestamp`, `options.tokenize`, or `options.recipientEmails`, or when setup errors mention neozip-connect.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `options` | `object` | No | Output format (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `format` | `"text"` \| `"json"` | `"text"` | Structured JSON for agents. |

**Example**

```json
{
  "options": { "format": "json" }
}
```

**Output**

- **Phase** — `no_profile`, `email_unverified`, `no_wallet`, `ready`, etc.
- **Store** — path, connection counts, readable vs locked accounts
- **Store health** — `ok` or `unrecoverable` (corrupt / wrong-machine credentials; reset via `neozip-connect`)
- **compress options** — readiness for `timestamp`, `tokenize`, `recipientEmails`
- **Tool readiness** — `stamp`, `mint`, `tokenize`
- **Next commands** — interactive wizard (`neozip-connect`) and scriptable CLI step when different
- **Token expiry** — flag and re-auth guidance when the access token is expired

**Related:** `wallet_config_status` (credential sources), `identity_status` (Token Service `/crypto/self`).

---

### `wallet_config_status`

Report how MCP credentials are configured: capability groups, **neozip-connect** profile phase and store path, boolean flags for optional secret env vars (never values), and **readiness** for mint, tokenize, timestamp, and recipient decrypt. No network calls.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `options` | `object` | No | Output format (see below). |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `format` | `"text"` \| `"json"` | `"text"` | Structured JSON for agents. |

**Example**

```json
{
  "options": { "format": "json" }
}
```

**Output**

Capabilities, wallet key source, network source, masked recipient email, Token Service URL, connection phase, secret flags, readiness (`mintReady`, `tokenizeReady`, `timestampReady`, `recipientDecryptConfigured`, `recipientDecryptUnwrapPath`), and pointers to `wallet_info` / `identity_status`.

---

### `identity_status`

Query Token Service `GET /crypto/self` with the neozip-connect access token (Bearer). Reports provisioned X25519 identity (`walletId`, `identityKeyId`, masked public key fingerprint, `recipientSuites`) and whether recipient-encrypted archives can be opened. Does **not** unwrap or return private keys.

**Parameters**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `options` | `object` | No | Server URL and output format. |

**Options**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `serverUrl` | `string` | `TOKEN_SERVICE_URL` / library default | Token Service base URL. |
| `format` | `"text"` \| `"json"` | `"text"` | Structured JSON for agents. |

**Requirements**

- neozip-connect access token; optional `NEOZIP_IDENTITY_PRIVATE_KEY_HEX` for decrypt readiness without calling `/crypto/self`.
- neozip-connect wallet required for the wallet+token unwrap path when env hex is not set.

**Output**

Access token configured, `/crypto/self` result (or error/hint on 404), `recipientDecryptReady`, optional warning if the connect profile email does not match the Token Service account email.

---

## Global Limits and Configuration

These settings apply across operations (not per-tool parameters):

| Variable | Default | Effect |
|----------|---------|--------|
| `NEOZIP_MCP_SANDBOX_PATHS` | cwd, home | Allowed directories for file paths |
| `NEOZIP_MCP_RATE_LIMIT` | `60` | ZIP tool requests per minute |
| `NEOZIP_MCP_BLOCKCHAIN_RATE_LIMIT` | `10` | Blockchain tool requests per minute |
| `NEOZIP_MCP_MAX_FILE_SIZE` | `524288000` (500 MB) | Maximum input file size |
| `NEOZIP_MCP_MAX_ENTRIES` | `10000` | Maximum ZIP entries per archive |
| `NEOZIP_MCP_TIMEOUT` | `300` | Operation timeout in seconds |
| `NEOZIP_MCP_DEFAULT_MAX_CHARS` | `10000` | Default `maxChars` for `read_entry` |
| `NEOZIP_MCP_MAX_READ_CHARS` | `100000` | Hard cap on characters returned by `read_entry` |
| `NEOZIP_MCP_GREP_MAX_MATCHES` | `100` | Default max matches for `grep_entries` |
| `NEOZIP_MCP_GREP_MAX_SNIPPET_CHARS` | `200` | Max snippet length per grep match |
| `NEOZIP_MCP_GREP_MAX_FILE_BYTES` | `1048576` (1 MB) | Skip grepping individual entries larger than this |
| `NEOZIP_MCP_WIKI_ALLOW_ORIGIN_FETCH` | unset (off) | Allow `wiki_origin` with `fetch: true` to download originals |
| `NEOZIP_NETWORK` | connection `defaultNetwork` | Session override for tokenize/mint; clamped to the origin allowlist |
| `NEOZIP_MCP_ALLOW_FUNDING` | unset (off) | Allow the `fund_wallet` `request` action to spend gas |
| `NEOZIP_MCP_ALLOW_MAINNET_FUNDING` | unset (off) | Allow `fund_wallet` `request` on non-testnet chains |
| `NEOZIP_TOKEN_SERVICE_INFO_URL` | `{profile URL}/info` | Setup docs link in Token Service error messages |

Token Service email, access token, wallet key, and service URL are loaded from **neozip-connect** only (`~/.neozip/connection/`).

---

## Typical Workflows

### Timestamp a ZIP

1. **compress** with `options.timestamp: true` (or `useSHA256: true` then **stamp**)
2. **stamp** with a verified `recipientEmail`
3. **upgrade_timestamped** after the batch is confirmed on-chain

### Tokenize and verify

1. **compress** with `options.timestamp: true` (or `useSHA256: true` then **stamp**)
2. **mint** with the merkle root from **info**
3. **verify** on the tokenized archive

### Integrity check

1. **list** or **info** for a quick overview
2. **test** for full per-entry integrity verification

### AI archive inspection (no full extraction)

1. **info** or **list** with `options.format: "json"` for a token-aware manifest (`isTextSafe` per entry)
2. **search_entries** to locate files by name or pattern
3. **grep_entries** to find matching lines across file contents
4. **read_entry** with `offset` / `maxChars` for paginated in-archive reading
5. Optionally fetch `zip://{archive}/{entry}` MCP resources for direct client binding

### Query a ZipWiki package

1. **wiki_open** for the catalog
2. **wiki_search** or **wiki_query** for ranked hits and cited passages
3. **wiki_read** with `okf`, then `parsed` when more detail is needed
4. **wiki_origin** (with `fetch` when enabled) for omitted originals

### Prune a document collection

1. **prune_analyze** on the files or folder to see the shared parts and prunable bytes
2. **prune_create** with an `.nzip` output (verification on by default)
3. **prune_info** or **info** to inspect; **test** to re-check
4. **extract** (or **read_entry** / **grep_entries**) to get documents back, byte-for-byte
