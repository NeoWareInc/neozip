---
name: neozip-mcp-dev
description: >-
  Maintainer workflow for adding or changing tools in the neozip-mcp server
  repository: where tools register, server conventions, the doc-sync checklist,
  and build/test commands. Use when developing neozip-mcp itself — adding a new
  MCP tool, editing src/tools/, or updating its docs and shipped skills.
---

# neozip-mcp — Maintainer Workflow

For developing the **neozip-mcp** server in this repo. Ambient conventions live in `.cursor/rules/project-context.mdc`; this skill covers the add/maintain-a-tool workflow.

## Where tools live

- Registration: [src/register/tools.ts](src/register/tools.ts) — each tool calls `registerTool(deps, name, description, parameters, execute)`; `registerTool` skips tools not enabled by the active capability scope. Prefect FastMCP (`@prefecthq/fastmcp-ts`) registers via `server.tool({ name, description, input: zodSchema }, handler)` and wraps results in `ToolResult` so `errorResult` / `successResult` stay `{ content: [{ type: "text", text }] }`. Dual-era stdio (`initialize` + 2026-07-28) is handled by Prefect; do not switch back to punkpeye `fastmcp` 4.x.
- Per-tool implementation: `src/tools/<tool>.ts` — exports a zod `*Parameters` schema and an `execute*` function.
- Capability groups: [src/security/capabilities.ts](src/security/capabilities.ts) (`TOOL_GROUPS`, `isToolEnabled`).
- Server wiring: [src/server.ts](src/server.ts) builds `PathSandbox`, `CapabilityScope`, `RateLimiter`, `ResourceLimiter`, `AuthGuard` and passes them to `registerTools`.

## Conventions

- Never throw from a tool `execute` — return `errorResult(...)` from `src/types/index.js` so output stays `Error: …` text.
- All stdout must be pure JSON-RPC; log only to stderr via `console.error()`.
- Validate every filesystem path with `sandbox.validatePath(path, write?)` before use.
- Blockchain/wallet tools require `auth.requireWalletKey()` (see [src/security/auth.ts](src/security/auth.ts)).
- Tools return `{ content: [{ type: "text", text }] }`.

## Add a new tool — checklist

1. Create `src/tools/<tool>.ts` with a zod `*Parameters` schema and `execute*` (sandbox/auth/limits as needed).
2. Register it in [src/register/tools.ts](src/register/tools.ts) with a precise `description`.
3. Add the tool name to the right group(s) in [src/security/capabilities.ts](src/security/capabilities.ts).
4. Add a Vitest unit test next to the tool (`src/tools/<tool>.test.ts`; picked up automatically). Use `neozip-test-kit` helpers (`testConfig<NeoZipMcpConfig>("mcp", …)`, `isolateNeozipEnv`, `makeTempDir`, `fixture(…)`) and never write inside the repo.
5. Doc-sync (do all that apply):
   - [docs/OPERATIONS.md](docs/OPERATIONS.md) — add a tool section under ZIP Operations, Blockchain Operations, or NeoZip Token Service, and update the capability table at the top.
   - [README.md](README.md) — add to the relevant Features subsection.
   - Shipped skills — `docs/examples/claude/skills/neozip-mcp/SKILL.md` (archive tools) or `docs/examples/claude/skills/neozip-notarization/SKILL.md` (blockchain / recipient / Token Service). Mirror the same files under `../../plugins/neozip/skills/` (monorepo root) when they change.
   - Claude install guides and [docs/examples/CLAUDE.md.example](docs/examples/CLAUDE.md.example) when always-on project memory should change.
   - Agent plugin — [plugins/neozip/README.md](../../plugins/neozip/README.md) / manifests if MCP launch or plugin metadata changes; run `pnpm check:plugin-pins` from the monorepo root.

## Build & test

```bash
pnpm build          # tsc -> dist/ (test files are excluded)
pnpm typecheck      # src + tests (tsconfig.test.json)
pnpm test           # Vitest unit tier on the TS sources (offline, no wallet)
pnpm test:e2e       # Sample archive build + tool smoke in a temp dir
pnpm test:corpus    # prune regression on the external corpus (NEOZIP_CORPUS_DIR)
pnpm test:network   # live tokenize + on-chain verify (needs neozip-connect)
```

Shared fixtures live in the monorepo `test-corpus/` (`fixture('sample/references.txt')`); see `docs/TESTING.md` at the monorepo root.
