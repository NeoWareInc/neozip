# NeoZip agent plugin

Portable agent plugin that launches the **neozip-mcp** stdio server (npm) and ships archive + notarization skills. Lives in the [NeoZip monorepo](https://github.com/NeoWareInc/neozip) next to the server (`packages/neozip-mcp`), so the server, docs, and plugin stay versioned together.

| Path | Role |
|------|------|
| `plugin.json` + `mcp.json` | [Agent Plugins](https://agent-plugins.org/) 1.0 (portable) |
| `.mcp.json` | Claude Code / Claude plugin MCP entry |
| `.claude-plugin/` | Claude plugin manifest |
| `.codex-plugin/` | Codex compatibility manifest |
| `.cursor-plugin/` | Cursor marketplace extras (rules, variables) |
| `assets/logo.svg` | Marketplace logo, copied from the NeoZip app icon |
| `skills/` | Agent skills (same content as `packages/neozip-mcp/docs/examples/claude/skills/`) |
| `rules/` | Cursor always-on rule |

Repo marketplace indexes: [`.cursor-plugin/marketplace.json`](../../.cursor-plugin/marketplace.json), [`.claude-plugin/marketplace.json`](../../.claude-plugin/marketplace.json), and [`.agents/plugins/marketplace.json`](../../.agents/plugins/marketplace.json).

## Why `plugins/neozip` (not `neozip-mcp`)

- **Plugin name** = product brand (`neozip`).
- **MCP server id** inside config stays `neozip-mcp` (matches the npm binary and tool namespace).
- Room for future sibling plugins under `plugins/` without renaming the product.

## Prerequisites

- Node.js **22.15+**
- Host that can spawn stdio MCP (`npx` on PATH)

Account setup (`neozip-connect`) is optional and only required for tokenize / timestamp / recipient encryption / mint / stamp (including `prune_create` with `timestamp` / `tokenize` on pruned archives). Credentials stay in `~/.neozip/connection/` — never in plugin JSON.

## Optional blockchain verification

NeoZip is a ZIP archiver, not a cryptocurrency product. It has no features for buying, selling, trading or investing in cryptocurrency. It can optionally use a public blockchain, such as Base, to verify data: it records a cryptographic fingerprint of an archive, so anyone can later check that the contents haven't changed and when they were recorded. The files themselves never go on the blockchain. Creating, reading, searching and extracting archives needs no wallet, account or blockchain.

Some optional verification features use a local wallet. Minting a verification token (an NFT that holds the fingerprint) is a blockchain transaction, so it costs a small network fee and sometimes a mint fee, both paid in the network's own currency, ETH. The `fund_wallet` tool can request a small amount of ETH for these fees. Requests are off by default and, once enabled, are limited to test networks unless a second setting allows others.

## Install by host

### Claude Code (primary)

**Option A — this plugin (when the host supports Claude plugins from a path/repo):**

Point Claude at `plugins/neozip` (or install from the GitHub repo once listed). Skills load from `skills/`; MCP from `.mcp.json`.

**Option B — classic project config (already documented):**

```bash
npm install -g neozip-mcp
# from any project:
cp "$(npm root -g)/neozip-mcp/docs/examples/mcp.json.claude.example" .mcp.json
cp -R "$(npm root -g)/neozip-mcp/docs/examples/claude/skills" .claude/
```

See [INSTALL_CLAUDE_CODE.md](../../packages/neozip-mcp/docs/installation-guides/INSTALL_CLAUDE_CODE.md).

### Cursor

**Local test of this plugin:**

```bash
mkdir -p ~/.cursor/plugins/local
ln -sfn "$(pwd)/plugins/neozip" ~/.cursor/plugins/local/neozip
# Developer: Reload Window, then check Customize / MCP
```

**Or** keep using project/global `mcp.json` that runs `neozip-mcp` / `scripts/mcp-start.sh` (contributor workflow).

Marketplace: submit this **repository URL** (multi-plugin via the root `.cursor-plugin/marketplace.json`). Claude Code: `claude plugin marketplace add NeoWareInc/neozip` (root `.claude-plugin/marketplace.json`). See [cursor.com/marketplace/publish](https://cursor.com/marketplace/publish).

### Cline, OpenBot, and other MCP hosts

These hosts install the stdio server, not the Cursor/Claude plugin folder:

```json
{
  "mcpServers": {
    "neozip-mcp": {
      "command": "npx",
      "args": ["-y", "neozip-mcp@2.1.1"]
    }
  }
}
```

Agent install notes: [`llms-install.md`](../../llms-install.md). OpenBot lists the same `npx` command in its Apps catalog.

### Gemini CLI and Antigravity

Gemini CLI installs this repository as an extension:

```bash
gemini extensions install https://github.com/NeoWareInc/neozip
```

Antigravity CLI installs the same repository as a plugin:

```bash
agy plugin install https://github.com/NeoWareInc/neozip
```

Both launch `npx -y neozip-mcp` with the version pinned in the root manifests.

### Codex

Add this repository as a Codex marketplace, then install the plugin:

```bash
codex plugin marketplace add NeoWareInc/neozip
codex plugin add neozip@neozip
```

The marketplace index is [`.agents/plugins/marketplace.json`](../../.agents/plugins/marketplace.json). The public ChatGPT / Codex plugin directory still requires partner approval for a local stdio server.

### VS Code and GitHub Copilot

Add the `npx` server to `~/.copilot/mcp-config.json`, or use the VS Code install link in [`llms-install.md`](../../llms-install.md). After the official MCP Registry lists NeoZip, VS Code can also discover it from that registry.

### Devin Desktop / Windsurf

Add the same `npx` server to `~/.config/devin/mcp_config.json`. Older Windsurf builds use `~/.codeium/windsurf/mcp_config.json`.

### Grok Bot computer (later)

Add a **custom connector → Command** on the Bot computer (not your laptop):

- Command: `npx`
- Args: `-y` `neozip-mcp@<version>`, with the version pinned in `mcp.json`

Same binary as this plugin’s `mcp.json`. Catalog-style install later may need Streamable HTTP + OAuth in the server.

## Sandbox

`mcp.json` does **not** set `NEOZIP_MCP_SANDBOX_PATHS`. The server then defaults to **process cwd + home directory**, which is portable under Agent Plugins (only `${PLUGIN_ROOT}` / `${PLUGIN_DATA}` are expanded in plugin env).

Override in the host when needed (Cursor plugin variable `NEOZIP_MCP_SANDBOX_PATHS`, or host MCP env).

## Keeping skills in sync

Canonical copies for the **npm package** remain under `packages/neozip-mcp/docs/examples/claude/skills/` (shipped in the tarball). Plugin skills under `plugins/neozip/skills/` and the Gemini CLI copies under `skills/` should match those files. When editing a skill, update all three (or copy from docs → plugins → root `skills/`).

## Versioning

Plugin `version` tracks the intended **neozip-mcp** npm line. `mcp.json` / `.mcp.json` pin `neozip-mcp` at that version. The plugin manifests, both pins, the marketplace `metadata.version`, `packages/neozip-mcp/server.json`, the Gemini, Antigravity, and Codex manifests, and the install notes must equal `packages/neozip-mcp/package.json` `version`; `pnpm check:plugin` enforces packaging, pins, and skill/rule sync, and `pnpm version-packages` updates the pins during a release. `pnpm test:plugin` also smoke-launches the plugin MCP entry.

## License

MIT. See [LICENSE](LICENSE).
