---
name: neozip-mcp
description: >-
  Create, read, extract, search, and inspect ZIP and .nzip archives, and query
  .zipwiki knowledge packages, and create pruned archives of Office document
  collections, via neozip-mcp MCP tools. Use when the user mentions zip, nzip,
  zipwiki, prune, archives, compress, extract, unzip, or NeoZip; or
  when inspecting archive contents (listing, reading one file, searching names or
  file bodies) without full disk extraction. For
  blockchain timestamp/tokenize/verify or recipient encryption, use the
  neozip-notarization skill instead.
---

# NeoZip MCP — Archives

Use **neozip-mcp** MCP tools for all ZIP/.nzip work. End users install the published npm package — do not read or search for neozip-mcp source code.

## Archive tools

| Task | Tool |
|------|------|
| Create archive | `compress` |
| Unpack to directory | `extract` |
| List entries | `list` |
| Metadata / merkle / blockchain status | `info` |
| Integrity check | `test` |
| Read one file inside archive | `read_entry` |
| Find entries by path/name | `search_entries` |
| Search file contents in archive | `grep_entries` |

Prefer in-archive tools (`read_entry`, `grep_entries`, `search_entries`) over shell `unzip` or extracting to a temp directory.

## ZipWiki packages (`.zipwiki`)

A file is a ZipWiki package only when its `META-INF/manifest.json` declares the `"zipwiki"` profile; every other ZIP / NZIP uses the archive tools above. For ZipWiki packages prefer the `wiki_*` tools:

1. `wiki_open` — catalog and read hints (`package` defaults to `wiki.zipwiki` in a sandbox root)
2. `wiki_search` (ranked hits) or `wiki_query` (hits plus cited passages)
3. `wiki_read` with `okf` (concept card) first, then `parsed` only if more detail is needed
4. `wiki_origin` for originals omitted from the package (`fetch: true` only works when the server enables it)
5. `wiki_extract` only when a file on disk is required; `wiki_verify` for an integrity report

These tools only query. To create or update a package, use ZipWiki (`zipwiki pack` or the ZipWiki MCP `pack` tool).

## Pruned archives

For a collection of Office documents (`.docx`, `.xlsx`, `.pptx`) and related ZIP containers from one source, `prune_create` stores the parts they share (fonts, styles, themes, images) once in a `.nzip`. PDF stream bodies are part-pruned by default (`options.pdf: false` stores PDFs whole). Run `prune_analyze` (or `prune_create` with `options.dryRun`) first to see the savings; `prune_info` describes a pruned archive.

`extract`, `test`, `read_entry`, `grep_entries`, `info` and `list` handle pruned archives automatically — they are detected only by a `META-INF/PRUNE.NZIP` manifest, so regular archives are unaffected. Other unzip tools cannot extract the pruned (method 208) entries: tell the user before sharing a pruned archive with someone who does not use NeoZip tools. Pruned archives can also be timestamped or tokenized (`prune_create` with `options.timestamp` / `options.tokenize`, or `stamp` on an existing one); see the **neozip-notarization** skill. `prune_info` shows the proof an archive carries.

## Paths

Use **absolute paths** under the configured sandbox (`NEOZIP_MCP_SANDBOX_PATHS`, typically project root and home). If a tool returns `Path is outside sandbox`, ask the user to widen sandbox paths or use a path inside the allowlist.

## Passwords

For encrypted archives, pass `options.password` to `extract`, `list`, `info`, `test`, `read_entry`, `search_entries`, and `grep_entries`. To create a password ZIP, set `options.password` on `compress`.

## Blockchain and recipient encryption

These need NeoZip Token Service / wallet setup and are covered by the **neozip-notarization** skill:

- `compress` or `prune_create` with `options.timestamp` / `options.tokenize` (and `compress` with `options.recipientEmails`)
- `mint`, `verify`, `stamp`, `upgrade_timestamped` (all accept pruned archives)

Before any of those, call `connect_status`; if it is not ready, tell the user to run `neozip-connect` in a terminal and reload MCP.

## Errors

Tools return `Error: …` as text content — surface that message to the user verbatim.

## Reference

Full parameters: `OPERATIONS.md` in the installed `neozip-mcp` package (`node_modules/neozip-mcp/docs/OPERATIONS.md`).
