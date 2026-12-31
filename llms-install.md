# NeoZip MCP install

This file is for agents that install MCP servers, including Cline.

## Requirements

- Node.js 22.15 or later
- `npx` on PATH

Archive tools need no account. Timestamp, tokenize, mint, stamp, and recipient encryption need `neozip-connect` after the server is installed.

## Install

Add this server to the host MCP config:

```json
{
  "mcpServers": {
    "neozip-mcp": {
      "command": "npx",
      "args": ["-y", "neozip-mcp@2.1.2"],
      "env": {
        "NEOZIP_MCP_CAPABILITIES": "auto"
      }
    }
  }
}
```

The published package is `neozip-mcp` on npm. Pin the version above. Do not use a local `npm install neozip-mcp` without `-g` if the host expects `neozip-mcp` on PATH.

Gemini CLI: `gemini extensions install https://github.com/NeoWareInc/neozip`

Antigravity CLI: `agy plugin install https://github.com/NeoWareInc/neozip`

Codex: `codex plugin marketplace add NeoWareInc/neozip` then `codex plugin add neozip@neozip`

VS Code / GitHub Copilot: add the JSON above to `~/.copilot/mcp-config.json`, or open this install link:

`vscode:mcp/install?%7B%22name%22%3A%22neozip-mcp%22%2C%22type%22%3A%22stdio%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22neozip-mcp%402.1.2%22%5D%2C%22env%22%3A%7B%22NEOZIP_MCP_CAPABILITIES%22%3A%22auto%22%7D%7D`

Devin Desktop / Windsurf: add the JSON above to `~/.config/devin/mcp_config.json`. Older Windsurf builds use `~/.codeium/windsurf/mcp_config.json`.

## Verify

After the host starts the server, it should list tools such as `compress`, `list`, `info`, `test`, `read_entry`, `search_entries`, and `grep_entries`.

A first archive check:

1. Create a small folder with one text file.
2. Call `compress` with that folder as `input` and a `.zip` path as `output`.
3. Call `list` and `test` on the new archive.

## Optional account setup

Only for blockchain timestamp, tokenize, mint, stamp, or recipient encryption:

```bash
npx neozip-connect
```

Then reload the MCP server. Credentials stay in `~/.neozip/connection/`. Do not put wallet keys or tokens in MCP config.
