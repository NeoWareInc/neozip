---
name: neozip-shared
description: "NeoZip global flags for agents: JSON output, --params/--json input, schema introspection, dry-run, and exit codes. Prerequisite for the other neozip skills."
metadata:
  version: 1.99.0
  openclaw:
    category: "productivity"
    requires:
      bins:
        - neozip
    cliHelp: "neozip --help"
---

# NeoZip — shared agent conventions (CLI 1.99, 2.0 command surface)

Read this before the per-command skills. Prefer the unified `neozip` binary;
`neounzip` / `neolist` are deprecated wrappers.

## Commands

| Prefer | Alias / deprecated |
| --- | --- |
| `neozip` (create) | `neozip create` / `neozip zip` |
| `neozip extract` | `neozip unzip`; deprecated `neounzip` |
| `neozip list` | `neozip ls`; deprecated `neolist` |
| `neozip connect` / `schema` / `skills` / … | — |
| `neozip prune` — shared-part archives; see `neozip-prune` | — |
| `neozip wiki` — `.zipwiki` queries | `neozip zipwiki` |

## Get machine-readable output

Add `--format json` to any command. Output is a single JSON object on stdout:

- Success: `{ "ok": true, ... }`
- Error:   `{ "ok": false, "error": { "code", "exitCode", "message", "nextCommand"? } }`

stdout carries only the JSON object. Human hints/progress go to stderr. Always
parse stdout; never parse human text.

## Introspect before calling

```bash
neozip schema neozip      # or: extract | list | neounzip | neolist | connect | prune
```

Returns accepted `--params` fields, the `--json` payload shape, defaults, and
exit codes. Use it to build your `--params`/`--json` objects.

## Provide input as JSON

- `--params '<JSON>'` — options ("how").
- `--json '<JSON>'` — payload ("what": archive + files/targets).
- Either accepts `-` to read JSON from stdin.
- Explicit CLI flags override values from `--params`/`--json`.

## Always dry-run mutations first

```bash
neozip --format json --dry-run --json '{"archive":"out.zip","files":["src/"]}'
neozip extract --format json --dry-run --params '{"exdir":"out"}' in.zip
neozip prune create --format json --dry-run --json '{"archive":"out.nzip","files":["docs/"]}'
```

## OpenTimestamps

Removed from create and from `neozip extract`. Prefer Token Service (`-ts`).
Deprecated `neounzip` still recognizes `META-INF/*.OTS` sidecars.
