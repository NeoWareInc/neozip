# NeoZip MCP — installation guides

Step-by-step setup for **neozip-mcp**  in common MCP host applications. NeoZip MCP is a **local stdio server** (no remote HTTP endpoint). Install the npm package once, then point your host at the `neozip-mcp` binary.

## Guides by host

| Host | Guide | Config location |
|------|-------|-----------------|
| **Claude Code** (CLI, user/local scope) | [INSTALL_CLAUDE_CODE.md](./INSTALL_CLAUDE_CODE.md) | `~/.claude.json`, `~/.claude/skills/` |
| **Claude Code workspace** (shared project `.mcp.json`) | [INSTALL_CLAUDE_WORKSPACE.md](./INSTALL_CLAUDE_WORKSPACE.md) | `.mcp.json`, `.claude/skills/`, `CLAUDE.md` |
| **Cursor** | [package README](../README.md#cursor-setup) | `~/.cursor/mcp.json` or `.cursor/mcp.json` |
| **Agent plugin** (Claude / Cursor / Grok Bot) | [plugins/neozip/README.md](https://github.com/NeoWareInc/neozip/blob/main/plugins/neozip/README.md) | `plugins/neozip/` in the NeoZip monorepo |
| **Cline and other MCP hosts** | [llms-install.md](../../../../llms-install.md) | Host MCP config that runs `npx -y neozip-mcp` with the published version pinned |
| **Gemini CLI** | [gemini-extension.json](../../../../gemini-extension.json) | `gemini extensions install https://github.com/NeoWareInc/neozip` |
| **Antigravity** | [.antigravity-plugin/plugin.json](../../../../.antigravity-plugin/plugin.json) | `agy plugin install https://github.com/NeoWareInc/neozip` |
| **Codex** | [.agents/plugins/marketplace.json](../../../../.agents/plugins/marketplace.json) | `codex plugin marketplace add NeoWareInc/neozip` then `codex plugin add neozip@neozip` |
| **VS Code / GitHub Copilot** | [llms-install.md](../../../../llms-install.md) | `~/.copilot/mcp-config.json` or the VS Code install link |
| **Devin Desktop / Windsurf** | [llms-install.md](../../../../llms-install.md) | `~/.config/devin/mcp_config.json` |

## Before you configure MCP

1. **Install the package globally** (Node.js 22.15+) — once per machine:

   ```bash
   npm install -g neozip-mcp
   ```

   Do **not** use the npmjs.com sidebar command `npm i neozip-mcp` (missing `-g`). See the package README [Installation](https://www.npmjs.com/package/neozip-mcp) section.

2. **Verify binaries**:

   ```bash
   which neozip-mcp
   which neozip-connect
   neozip-connect status
   ```

3. **Optional account setup** — required only for tokenize, timestamp, recipient encryption, mint, and stamp:

   ```bash
   neozip-connect
   ```

   Credentials are stored in `~/.neozip/connection/` (machine-local encryption). They are **not** passed through MCP config env vars.

## Shared configuration reference

Example JSON blocks live in:

- [`.cursor/mcp.json.global.example`](../../.cursor/mcp.json.global.example) — Cursor global MCP
- [`docs/examples/mcp.json.claude.example`](../examples/mcp.json.claude.example) — Claude Code (user scope: merge into `~/.claude.json`; project scope: copy to `.mcp.json`)
- [`docs/examples/claude/skills/neozip-mcp/`](../examples/claude/skills/neozip-mcp/) — Agent skill for archives (Claude: `~/.claude/skills/` or commit `.claude/skills/`; Cursor: `~/.cursor/skills/`)
- [`docs/examples/claude/skills/neozip-notarization/`](../examples/claude/skills/neozip-notarization/) — Agent skill for tokenize/timestamp/verify + recipient encryption
- [`docs/examples/CLAUDE.md.example`](../examples/CLAUDE.md.example) — Optional always-on Claude project memory
- [`docs/examples/neozip-mcp-cursor-rule.mdc`](../examples/neozip-mcp-cursor-rule.mdc) — Cursor rule (always-on alternative to skills)

### Capability presets

Default: **`auto`** (omit `NEOZIP_MCP_CAPABILITIES` or set to `auto`). Resolves to `zip,blockchain,readonly` when `neozip-connect` is `phase: ready`; otherwise `zip,readonly`. Reload MCP after connect finishes.

| Use case | `NEOZIP_MCP_CAPABILITIES` |
|----------|---------------------------|
| Default (recommended) | omit or `auto` |
| ZIP only (no verify/stamp tools) | `zip` |
| ZIP + read-only verify, no blockchain until ready | `zip,readonly` |
| Always expose blockchain (startup gate if not ready) | `zip,blockchain,readonly` |
| Strict startup until account ready | add `account` and `NEOZIP_MCP_REQUIRE_ACCOUNT=true` |

### Sandbox

`NEOZIP_MCP_SANDBOX_PATHS` is a comma-separated allowlist of directories tools may read/write. Use your project root plus home (or specific folders) so archives under the workspace and `~/` are allowed.

Full tool reference: [OPERATIONS.md](../OPERATIONS.md).

Connect CLI reference: [NEOZIP_CONNECT_CLI.md](../NEOZIP_CONNECT_CLI.md).

## Troubleshooting (all hosts)

| Symptom | What to check |
|---------|----------------|
| MCP server fails to start | `which neozip-mcp`; Node 20+; run `neozip-mcp` manually and read stderr (`[neozip-mcp]` prefix) |
| `Path is outside sandbox` | Add the directory to `NEOZIP_MCP_SANDBOX_PATHS` |
| Tokenize / wallet errors | Run `neozip-connect`, finish wizard, restart MCP session; ask agent to call `connect_status` |
| Blockchain tools missing | Run `neozip-connect`, finish wizard, **reload MCP** (auto adds `blockchain` when ready). Or set `NEOZIP_MCP_CAPABILITIES=zip,blockchain,readonly` explicitly |
| Stale connect profile | Run `neozip-connect` — wizard offers reset at startup |
