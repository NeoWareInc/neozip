# Security

Security considerations for **neozip-mcp** and how to report vulnerabilities.

## Scope of this package

**neozip-mcp** is a local MCP (stdio) server. It reads and writes ZIP archives within configured sandbox paths, optionally talks to the NeoZip Token Service and Base network, and stores account credentials in `~/.neozip/connection/` (machine-local encryption).

ZIP format handling uses [neozipkit](https://www.npmjs.com/package/neozipkit). On-chain operations use [neozip-blockchain](https://www.npmjs.com/package/neozip-blockchain). See those packages for library-level crypto and archive security.

## MCP host configuration

- **Sandbox paths** — Set `NEOZIP_MCP_SANDBOX_PATHS` to the smallest directory set the agent needs. The server rejects paths outside the allowlist.
- **Capabilities** — Default `auto` enables blockchain tools only after `neozip-connect` reaches `phase: ready`. Use `NEOZIP_MCP_CAPABILITIES=zip,readonly` for ZIP-only hosts.
- **Secrets in env** — Do not put wallet keys, Token Service tokens, or archive passwords in MCP `env` blocks committed to git. Use `neozip-connect` for account secrets; pass archive passwords per tool call when needed.

## Connection store

- Credentials live under `~/.neozip/connection/` and are encrypted with a machine-local key (hostname + username by default, or `NEOZIP_UNLOCK_PASSPHRASE`).
- Treat this directory like SSH keys: restrict filesystem permissions and do not copy it to shared machines without understanding the risk.

## General practices

- **Dependencies** — Run `pnpm audit` (or `npm audit`) before release; address high/critical issues.
- **Published tarball** — Recipient encryption comes from the public `neozip-blockchain` dependency (`neozip-blockchain/encryption`); no private GitHub Packages package is required at install time.
- **Inputs** — The server validates paths via `PathSandbox`; still avoid pointing sandbox paths at sensitive system directories unless required.

## Reporting a vulnerability

1. **Do not** open a public GitHub issue for security bugs.
2. Report privately via [GitHub Security Advisories](https://github.com/NeoWareInc/neozip/security/advisories) for this repository, or email [support@neozip.io](mailto:support@neozip.io).
3. Allow time for a fix before public disclosure.

## References

- [OWASP Top 10](https://owasp.org/www-project-top-ten/)
- [Model Context Protocol security best practices](https://modelcontextprotocol.io/)
