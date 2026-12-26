# Install NeoZip MCP in Claude Code

Use **neozip-mcp** with [Claude Code](https://code.claude.com/) (terminal agent). Claude Code spawns the `neozip-mcp` stdio server; the agent calls MCP tools (`compress`, `list`, `info`, …). No neozip-mcp source checkout is required.

**Related:** [INSTALL_CLAUDE_WORKSPACE.md](./INSTALL_CLAUDE_WORKSPACE.md) (team `.mcp.json`), [OPERATIONS.md](../OPERATIONS.md) (tools), [NEOZIP_CONNECT_CLI.md](../NEOZIP_CONNECT_CLI.md) (account setup).

---

## Prerequisites

1. **Node.js 22.15+** — [nodejs.org](https://nodejs.org/) (native zstd via Node zlib)
2. **Claude Code** installed and authenticated
3. Open Claude Code **inside the project directory** you want to work in (recommended for correct sandbox scope)
4. **Optional:** [neozip-connect](../NEOZIP_CONNECT_CLI.md) account — only for tokenize, timestamp, recipient encryption, mint, and stamp

Plain ZIP operations (`compress` without blockchain options) do **not** require `neozip-connect`.

---

## 1. Install neozip-mcp

Run in your **system terminal** (not inside a Claude Code session):

```bash
npm install -g neozip-mcp
```

This installs:

| Command | Purpose |
|---------|---------|
| `neozip-mcp` | MCP server (Claude Code spawns this) |
| `neozip-connect` | Interactive account setup |

Verify:

```bash
which neozip-mcp
which neozip-connect
neozip-connect status
```

---

## 2. Choose a configuration scope

Claude Code stores MCP servers at three scopes. Pick one:

| Scope | Stored in | Who gets it | Best for |
|-------|-----------|-------------|----------|
| **User** | `~/.claude.json` (top-level `mcpServers`) | You, all projects | Personal default on every machine |
| **Local** | `~/.claude.json` (under this project path) | You, this project only | Private experiments |
| **Project** | `.mcp.json` in repo root | Everyone who clones the repo | Team workspace — see [INSTALL_CLAUDE_WORKSPACE.md](./INSTALL_CLAUDE_WORKSPACE.md) |

When the same server name exists in multiple scopes, **local** wins over **project**, which wins over **user**.

---

## 3. User scope (recommended for individuals)

Available in **every project** on your machine. Good default when you use NeoZip across many repos.

### Option A — CLI (Claude Code 2.1.1+)

Run in your **system terminal** from any directory:

```bash
claude mcp add-json neozip-mcp \
  '{"type":"stdio","command":"neozip-mcp","env":{"NEOZIP_MCP_SANDBOX_PATHS":"${CLAUDE_PROJECT_DIR:-.},${HOME}"}}' \
  --scope user
```

Capabilities default to **`auto`**: blockchain tools appear after `neozip-connect` reaches `phase: ready` and you reload MCP. Pin `NEOZIP_MCP_CAPABILITIES` in `env` to override (see [Capability presets](#capability-presets) below).

### Option B — Edit `~/.claude.json`

Add or merge this block under the top-level `mcpServers` key:

```json
{
  "mcpServers": {
    "neozip-mcp": {
      "type": "stdio",
      "command": "neozip-mcp",
      "env": {
        "NEOZIP_MCP_SANDBOX_PATHS": "${CLAUDE_PROJECT_DIR:-.},${HOME}"
      }
    }
  }
}
```

Copy from: [`docs/examples/mcp.json.claude.example`](../examples/mcp.json.claude.example) (same JSON works for user and project scope; merge into `~/.claude.json` here, or copy to `.mcp.json` for workspace scope).

> **Note:** `~/.claude.json` also stores per-project state. For user-scoped MCP, put `mcpServers` at the **top level**, not nested under a project path. Using `claude mcp add --scope user` avoids editing the file by hand.

---

## 4. Local scope (this project only)

Private to you for the current project. Stored in `~/.claude.json` under that project's entry.

```bash
cd /path/to/your/project

claude mcp add-json neozip-mcp \
  '{"type":"stdio","command":"neozip-mcp","env":{"NEOZIP_MCP_SANDBOX_PATHS":"${CLAUDE_PROJECT_DIR:-.},${HOME}"}}' \
  --scope local
```

`--scope local` is the default if you omit `--scope`.

---

## 5. One-time account setup (optional)

For **tokenize**, **timestamp**, **recipient encryption**, **mint**, or **stamp**:

```bash
neozip-connect
```

Complete the wizard (Token Service URL → email → verification code → wallet). The four-option picker is:

1. NeoZip Testnet — Base Sepolia only · free (default)
2. NeoZip Production — Base Mainnet only · Stripe membership
3. Local Development — Sepolia default, switchable to Mainnet
4. Custom URL

Production stamp/mint need `neozip-connect membership` after setup. Secrets are saved to `~/.neozip/connection/` with machine-local encryption — **do not** put wallet or Token Service tokens in MCP config.

Then start a **new** Claude Code session in your project.

---

## 6. Verify installation

In your system terminal:

```bash
claude mcp list
claude mcp get neozip-mcp
```

Start Claude Code in your project:

```bash
cd /path/to/your/project
claude
```

Inside Claude Code:

- Run `/mcp` to inspect connected servers and tools
- Confirm **neozip-mcp** appears with tools such as `compress`, `list`, `info`

**Smoke test prompts:**

- "List entries in `/path/to/archive.nzip`" → should call `list`
- "Is neozip-connect ready for tokenize?" → should call `connect_status`

---

## Configuration reference

### Capability presets

| Use case | `NEOZIP_MCP_CAPABILITIES` |
|----------|---------------------------|
| Default (recommended) | omit or `auto` |
| ZIP only | `zip` |
| ZIP + read-only verify | `zip,readonly` |
| Always expose blockchain | `zip,blockchain,readonly` |
| Strict startup gate | add `account` and `"NEOZIP_MCP_REQUIRE_ACCOUNT": "true"` |

### Sandbox paths

`NEOZIP_MCP_SANDBOX_PATHS` limits which paths tools may touch. Recommended for Claude Code:

```json
"NEOZIP_MCP_SANDBOX_PATHS": "${CLAUDE_PROJECT_DIR:-.},${HOME}"
```

- `${CLAUDE_PROJECT_DIR:-.}` — project root where Claude Code was launched
- `${HOME}` — archives under your home directory

For a fixed allowlist, use absolute paths:

```json
"NEOZIP_MCP_SANDBOX_PATHS": "/Users/you/projects,/Users/you/archives"
```

### Optional environment variables

| Variable | Purpose |
|----------|---------|
| `NEOZIP_MCP_REQUIRE_ACCOUNT` | `"true"` — exit at startup until `neozip-connect` is `phase: ready` |
| `NEOZIP_UNLOCK_PASSPHRASE` | Custom passphrase for `~/.neozip/connection/` (if not using machine-local default) |
| `NEOZIP_MCP_STARTUP_SUMMARY` | Log account summary to stderr on start (default: on) |

Token Service URL, access token, and wallet key come from **neozip-connect** only — not from MCP env.

Full list: [README.md](../../README.md#configuration) and [OPERATIONS.md](../OPERATIONS.md).

---

## Agent instructions (recommended)

Claude Code loads skills from `.claude/skills/` (project, committable) or `~/.claude/skills/` (personal, all projects). Skills auto-invoke when your prompt matches their description, or invoke directly with `/neozip-mcp` and `/neozip-notarization`.

### Personal skills (all projects)

After `npm install -g`, copy once per machine:

```bash
pkg="$(npm root -g)/neozip-mcp"
mkdir -p ~/.claude/skills/neozip-mcp ~/.claude/skills/neozip-notarization
cp "$pkg/docs/examples/claude/skills/neozip-mcp/SKILL.md" ~/.claude/skills/neozip-mcp/
cp "$pkg/docs/examples/claude/skills/neozip-notarization/SKILL.md" ~/.claude/skills/neozip-notarization/
```

If installed to `~/.local`:

```bash
pkg=~/.local/lib/node_modules/neozip-mcp
mkdir -p ~/.claude/skills/neozip-mcp ~/.claude/skills/neozip-notarization
cp "$pkg/docs/examples/claude/skills/neozip-mcp/SKILL.md" ~/.claude/skills/neozip-mcp/
cp "$pkg/docs/examples/claude/skills/neozip-notarization/SKILL.md" ~/.claude/skills/neozip-notarization/
```

| Skill | Purpose |
|-------|---------|
| `neozip-mcp` | Archives — compress, extract, list, info, test, read_entry, search_entries, grep_entries; ZipWiki — wiki_open, wiki_search, wiki_query, wiki_read, wiki_extract, wiki_origin, wiki_verify; Prune — prune_analyze, prune_create, prune_info |
| `neozip-notarization` | Tokenize, timestamp, verify, stamp, mint, recipient encryption |

Source: [`docs/examples/claude/skills/`](../examples/claude/skills/)

### Project memory (optional)

For always-on instructions in every session, copy or merge [`docs/examples/CLAUDE.md.example`](../examples/CLAUDE.md.example) into your repo's `CLAUDE.md`. For team workspaces, prefer committing `.claude/skills/` instead — see [INSTALL_CLAUDE_WORKSPACE.md](./INSTALL_CLAUDE_WORKSPACE.md).

### Cursor (optional)

Copy the same skill files to `~/.cursor/skills/`:

```bash
pkg="$(npm root -g)/neozip-mcp"
mkdir -p ~/.cursor/skills/neozip-mcp ~/.cursor/skills/neozip-notarization
cp "$pkg/docs/examples/claude/skills/neozip-mcp/SKILL.md" ~/.cursor/skills/neozip-mcp/
cp "$pkg/docs/examples/claude/skills/neozip-notarization/SKILL.md" ~/.cursor/skills/neozip-notarization/
```

Always-on Cursor rule (alternative): [`docs/examples/neozip-mcp-cursor-rule.mdc`](../examples/neozip-mcp-cursor-rule.mdc).

---

## Troubleshooting

| Symptom | What to do |
|---------|------------|
| `neozip-mcp`: command not found | Re-run `npm install -g neozip-mcp`; ensure npm global bin is on `PATH` |
| Server not in `claude mcp list` | Re-run `claude mcp add-json …` with correct `--scope`; validate JSON |
| Tools not appearing | New Claude Code session; run `/mcp`; check stderr from manual `neozip-mcp` |
| `Path is outside sandbox` | Add directory to `NEOZIP_MCP_SANDBOX_PATHS` |
| Tokenize / wallet errors | Run `neozip-connect`; new session; ask agent to run `connect_status` |
| `mint` / `stamp` missing | Run `neozip-connect`, reload MCP (default `auto` adds blockchain when ready), or set `NEOZIP_MCP_CAPABILITIES=zip,blockchain,readonly` |
| Duplicate server warnings | Same name in user + project scopes — remove one: `claude mcp remove neozip-mcp` |

### Remove and re-add

```bash
claude mcp remove neozip-mcp --scope user
# or --scope local / --scope project
```

Then repeat setup from section 3 or 4.

### Logs

- Inside Claude Code: `/mcp`
- Manual server test: run `neozip-mcp` in a terminal; logs go to stderr with `[neozip-mcp]` prefix

---

## Team projects

To share MCP config with teammates via git, use **project scope** and a committed `.mcp.json`. See [INSTALL_CLAUDE_WORKSPACE.md](./INSTALL_CLAUDE_WORKSPACE.md).

---

## Repo developers

Contributors building neozip-mcp from source use the repo launcher — not covered in this guide.
