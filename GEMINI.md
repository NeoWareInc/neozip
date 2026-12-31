# NeoZip

Use **neozip-mcp** MCP tools for ZIP and `.nzip` archives. Do not read or search neozip-mcp source.

- Create, list, inspect, search, read, extract, and test archives with `compress`, `list`, `info`, `test`, `read_entry`, `search_entries`, `grep_entries`, and `extract`.
- For `.zipwiki` packages, use `wiki_open`, then `wiki_search` or `wiki_query`, then `wiki_read`.
- Pruned archives use `prune_analyze` and `prune_create`. `extract`, `test`, `read_entry`, and `grep_entries` handle them automatically.
- Archive tools need no account. Timestamp, tokenize, mint, stamp, and recipient encryption need `npx neozip-connect` first.

The server runs as `npx -y neozip-mcp` with the version pinned in `gemini-extension.json`. Node.js 22.15 or later is required.
