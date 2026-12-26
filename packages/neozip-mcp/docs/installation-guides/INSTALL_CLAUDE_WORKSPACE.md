# Install NeoZip MCP in a Claude Code workspace

Share **neozip-mcp** with your team by committing a **project-scoped** `.mcp.json` at the repository root. Anyone who clones the repo and opens it in Claude Code gets the same MCP server definition after approval.

**Related:** [INSTALL_CLAUDE_CODE.md](./INSTALL_CLAUDE_CODE.md) (user/local scope), [OPERATIONS.md](../OPERATIONS.md) (tools), [NEOZIP_CONNECT_CLI.md](../NEOZIP_CONNECT_CLI.md) (account setup).

---

## What is a Claude Code workspace config?

Claude Code reads MCP servers from several locations. **Project scope** uses:

```
your-repo/
├── .mcp.json                    ← shared MCP config (commit to git)
├── CLAUDE.md                    ← optional always-on memory (recommended)
├── .claude/
│   └── skills/
│       ├── neozip-mcp/          ← archive tools skill (commit to git)
│       └── neozip-notarization/ ← tokenize/timestamp/verify skill (commit to git)
└── …
```

| Scope | File | Commit to git? |
|-------|------|----------------|
| **Project** | `.mcp.json` | **Yes** — team shares the same server definition |
| User | `~/.claude.json` (top-level) | No — personal, all projects |
| Local | `~/.claude.json` (project entry) | No — personal, one project |

Claude Code **merges** scopes by server name; **local** overrides **project**, which overrides **user**.

---

## Prerequisites

1. **Node.js 22.15+** on each developer machine
2. **Claude Code** installed
3. Each teammate installs the package from npm once:

   ```bash
   npm install -g neozip-mcp
   ```

4. **Optional:** each developer runs `neozip-connect` for blockchain features (credentials stay on each machine in `~/.neozip/connection/`). The wizard offers testnet (default), production (Base Mainnet + membership), local, or a custom Token Service URL.

---

## Quick setup (maintainer)

### 1. Add `.mcp.json` to the repo

Copy the example and adjust capabilities/sandbox if needed.

**After global install** (`npm install -g neozip-mcp`):

```bash
pkg="$(npm root -g)/neozip-mcp"
cp "$pkg/docs/examples/mcp.json.claude.example" .mcp.json
```

From a neozip-mcp source checkout:

```bash
cp docs/examples/mcp.json.claude.example .mcp.json
```

**Default workspace config** (capabilities default to `auto`):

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

After `neozip-connect` reaches `phase: ready`, reload MCP so blockchain tools appear. Pin capabilities explicitly if needed (see [installation-guides/README.md](./README.md#capability-presets)).

### 2. Add agent skills (recommended)

Copy project skills from the globally installed npm package so Claude auto-invokes the right procedures. Commit `.claude/skills/` so every teammate gets the same agent behavior.

```bash
pkg="$(npm root -g)/neozip-mcp"
cp -R "$pkg/docs/examples/claude/skills" .claude/
```

From a neozip-mcp source checkout:

```bash
cp -R docs/examples/claude/skills .claude/
```

| Skill | Purpose |
|-------|---------|
| `neozip-mcp` | Archives — `compress`, `extract`, `list`, `info`, `test`, `read_entry`, `search_entries`, `grep_entries`; ZipWiki — `wiki_open`, `wiki_search`, `wiki_query`, `wiki_read`, `wiki_extract`, `wiki_origin`, `wiki_verify`; Prune — `prune_analyze`, `prune_create`, `prune_info` |
| `neozip-notarization` | Tokenize, timestamp, verify, stamp, mint, recipient encryption — call `connect_status` first |

Optional always-on project memory — copy or merge [`docs/examples/CLAUDE.md.example`](../examples/CLAUDE.md.example) to `CLAUDE.md`:

```bash
pkg="$(npm root -g)/neozip-mcp"
cp "$pkg/docs/examples/CLAUDE.md.example" CLAUDE.md
# or merge the NeoZip section into an existing CLAUDE.md
```

**Cursor teammates (optional)** — same skill content, personal install:

```bash
pkg="$(npm root -g)/neozip-mcp"
mkdir -p ~/.cursor/skills/neozip-mcp ~/.cursor/skills/neozip-notarization
cp "$pkg/docs/examples/claude/skills/neozip-mcp/SKILL.md" ~/.cursor/skills/neozip-mcp/
cp "$pkg/docs/examples/claude/skills/neozip-notarization/SKILL.md" ~/.cursor/skills/neozip-notarization/
```

### 3. Commit and push

```bash
git add .mcp.json .claude/skills CLAUDE.md
git commit -m "Add NeoZip MCP workspace config for Claude Code"
git push
```

`.mcp.json` and `.claude/skills/` are **meant to be committed**. `CLAUDE.md` is optional. Do not add secrets to any of these files (see [Secrets](#secrets-and-credentials) below).

---

## Alternative: CLI project scope

From the repo root, in your **system terminal**:

```bash
cd /path/to/your/project

claude mcp add-json neozip-mcp \
  '{"type":"stdio","command":"neozip-mcp","env":{"NEOZIP_MCP_SANDBOX_PATHS":"${CLAUDE_PROJECT_DIR:-.},${HOME}"}}' \
  --scope project
```

Claude Code creates or updates `.mcp.json` automatically. Review the file, then commit it.

---

## Teammate onboarding

Each developer:

1. **Clone** the repository
2. **Install** the global binary (once per machine):

   ```bash
   npm install -g neozip-mcp
   which neozip-mcp
   ```

3. **Open Claude Code** in the project root:

   ```bash
   cd your-repo
   claude
   ```

4. **Approve project MCP servers** when prompted (security review of `.mcp.json`)

5. **Optional — blockchain:** run `neozip-connect` once, then start a new Claude Code session

6. **Verify:**

   ```bash
   claude mcp list
   ```

   Inside Claude Code: `/mcp` → confirm **neozip-mcp** tools are listed

---

## Secrets and credentials

NeoZip uses a **connect-only** credential model for production use:

| Secret | Where it lives | Commit to git? |
|--------|----------------|----------------|
| Wallet / Token Service tokens | `~/.neozip/connection/` via `neozip-connect` | **Never** |
| MCP capabilities / sandbox | `.mcp.json` | **Yes** |
| Custom unlock passphrase | Per-user `~/.claude.json` merge (optional) | **Never** |

### Splitting config (optional pattern)

Commit **server definition** in `.mcp.json`. Teammates can merge **personal env** in `~/.claude.json` under the same server name:

**.mcp.json** (committed):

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

**~/.claude.json** (personal, not committed):

```json
{
  "mcpServers": {
    "neozip-mcp": {
      "env": {
        "NEOZIP_UNLOCK_PASSPHRASE": "your-custom-passphrase-if-used"
      }
    }
  }
}
```

Server names must match exactly. Claude Code merges env at session start.

> **Do not** put `NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN`, wallet private keys, or API secrets in `.mcp.json`. Use `neozip-connect` instead.

---

## Sandbox paths for monorepos

Default `${CLAUDE_PROJECT_DIR:-.},${HOME}` allows the repo root and home directory.

**Archive output outside the repo:**

```json
"NEOZIP_MCP_SANDBOX_PATHS": "${CLAUDE_PROJECT_DIR:-.},${HOME},/shared/archives"
```

**Restrict to repo only:**

```json
"NEOZIP_MCP_SANDBOX_PATHS": "${CLAUDE_PROJECT_DIR:-.}"
```

---

## Project approval and security

Claude Code prompts before running project-scoped servers from `.mcp.json` (they execute commands on your machine). Teammates should read `.mcp.json` before approving.

Reset approval choices:

```bash
claude mcp reset-project-choices
```

Pending servers show as `⏸ Pending approval` in `claude mcp list`.

---

## Example team workflow

1. Maintainer adds `.mcp.json`, `.claude/skills/`, and optionally `CLAUDE.md`
2. Developer clones, runs `npm install -g neozip-mcp`, then `claude` in repo root
3. Developer approves **neozip-mcp** when prompted
4. In chat: "Zip the `docs/` folder to `dist/docs.nzip`" → agent calls `compress`
5. For tokenized archives: developer runs `neozip-connect` once; agent calls `connect_status` then `compress` with `options.tokenize: true`

More example prompts: see [docs/examples/claude/skills/neozip-mcp/SKILL.md](../examples/claude/skills/neozip-mcp/SKILL.md) (archives) and [docs/examples/claude/skills/neozip-notarization/SKILL.md](../examples/claude/skills/neozip-notarization/SKILL.md) (notarization + recipient encryption).

---

## Troubleshooting

| Symptom | What to do |
|---------|------------|
| `.mcp.json` ignored | Start Claude Code from repo root; check file name and JSON syntax |
| Pending approval forever | Run interactively once to approve; or `claude mcp reset-project-choices` |
| Works for maintainer, not teammate | Teammate needs `npm install -g neozip-mcp` and `which neozip-mcp` on PATH |
| Sandbox errors on CI paths | Add paths to `NEOZIP_MCP_SANDBOX_PATHS` |
| Tokenize fails for everyone | Each user needs their own `neozip-connect` profile on their machine |
| Conflicts with personal config | Check `claude mcp list`; remove duplicate: `claude mcp remove neozip-mcp --scope user` |

---

## Related files in the npm package

After install, examples ship under the package directory:

```bash
npm root -g
# e.g. …/node_modules/neozip-mcp/docs/examples/mcp.json.claude.example
# e.g. …/node_modules/neozip-mcp/docs/examples/claude/skills/
# e.g. …/node_modules/neozip-mcp/docs/examples/CLAUDE.md.example
```

See [OPERATIONS.md](../OPERATIONS.md) and the package README for full reference.

---

## Related

The neozip-mcp **development** repository uses different launcher config. Consumer installs use the `neozip-mcp` binary from the npm package only.
