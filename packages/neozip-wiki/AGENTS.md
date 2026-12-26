# neozip-wiki — Agent Documentation

> Context for AI coding agents working on this package.

## Project Overview

**neozip-wiki** creates, opens, searches, reads, extracts and verifies **ZipWiki** (`.zipwiki`) knowledge packages: ZIP archives (NeoZip profile) holding a manifest, files of any type (known text types stored and searched as-is, never parsed; PDFs parsed with LiteParse when it is installed; everything else stored but not indexed), parsed markdown for non-text documents under `wiki/parsed/`, Open Knowledge Format cards under `wiki/okf/`, and the original documents or their origins (Extra Field `0x014F`). ZIP I/O is NeoZipKit (peer `^1.6.3`).

Consumers: the zipwiki CLI and MCP server, neozip-cli, and web portals through `neozip-wiki/browser`.

The package lives in the NeoZip monorepo at `packages/neozip-wiki`, beside `neozipkit` and `neozip-prune`. It is MIT-licensed and published to npm with `pnpm build:publish`. In the workspace, `neozipkit` resolves to the local package (`workspace:*` dev dependency); the published peer range stays `^1.6.3`.

## Directory Structure

```
src/
├── core/      constants, entry types, frontmatter, classify         browser-safe
├── query/     search, evidence, phrase/follow, context, hints      browser-safe
├── browser/   ZipReaderBrowser binding (openPackage, query, ...)   browser-safe
├── archive/   writer, ZIP listing/reading, origin Extra Field      Node
├── okf/       rules OKF (profiles, cards, index, digest)           Node; rules/*.md embedded
├── access/    Node API (create, open, search, query, read, ...)   Node
├── plugins/   ParserAdapter, OkfAdapter, DigestAdapter, ...
├── cli/       commander program, bin neozip-wiki
└── index.ts
tests/
├── unit/       ported zipwiki unit tests (archive, okf, access)    unit tier
├── browser/    browser entry, Node/browser parity                 unit tier
├── roundtrip/  create round-trip, CLI, golden interop             integration tier
├── e2e/        runs examples/simple/run.js against dist           e2e tier
└── helpers/    golden fixture generator
examples/simple/  inputs + run.js (pnpm example)
```

Golden fixtures `minimal` / `with-origin` / `omit-original` `.zipwiki` live in the repo-root `test-corpus/zipwiki/` (do not hand-edit; `earnings-2025.zipwiki` there is not a golden fixture).

## Rules

- `core/`, `query/` and `browser/` must not import `node:*`, Node built-ins or `neozipkit/node`. ESLint enforces it; `pnpm check:browser-bundle` proves it.
- Query logic lives once in `query/` as `ReadStep` generators. Node (`access/source.ts`) and browser (`browser/source.ts`) only bind readers. Do not fork ranking or passage code per runtime.
- Never write `wiki/search.json`, `wiki/okf/log.md` or `wiki/okf/topics/pdf.md` into a package.
- No Merkle code and no blockchain code in this package.
- AI, remote parsers, telemetry and home-directory policy are plug-ins (`src/plugins`), supplied by apps.
- Fixtures are generated: `pnpm fixtures`. A change that alters their bytes is a format change.
- Keep real patient names and other personal data out of tests, fixtures and examples.

## Commands

| Task | Command |
| --- | --- |
| Build (CJS + browser ESM + rule assets) | `pnpm build` |
| Publish build (no comments or source maps in `.js`; `.d.ts` keep docs; runs on `prepublishOnly`) | `pnpm build:publish` |
| Typecheck | `pnpm typecheck` |
| Lint | `pnpm lint` |
| Tests (Vitest; unit + integration) | `pnpm test` (`test:unit`, `test:integration`, `test:e2e`, `test:watch`, `test:coverage`; one folder: `pnpm exec vitest run tests/browser`) |
| Example | `pnpm example` |
| Browser bundle check | `pnpm check:browser-bundle` |
| Regenerate golden fixtures | `pnpm fixtures` |
| Publish dry run | `npm pack --dry-run` |

The CLI and e2e tests run `dist/cli/index.js`; build first after changing `src/` (the CLI test builds once if `dist` is missing; `test:e2e` fails without it).

## Docs

[README.md](README.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/FORMAT.md](docs/FORMAT.md), [docs/BROWSER.md](docs/BROWSER.md), [docs/MIGRATION.md](docs/MIGRATION.md).
