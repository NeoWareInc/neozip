# Scripts

All standalone scripts resolve built binaries from `bin/` (after `pnpm build`) or `NEOZIP_BIN*` overrides, read test fixtures from `/test-corpus` or external sets via `neozip-test-kit/core`, and write outputs to OS temporary directories (or `--out <dir>`) — never inside the repository or `/test-corpus`.

---

## demo.mjs

Manual CLI demo runner replacing the ~60 former `package.json` demo scripts (`neozip-*`, `neounzip-*`, `neolist-*`). Runs the built `bin/neozip`, `bin/neounzip`, and `bin/neolist` binaries against `/test-corpus` fixtures and writes temporary output to `$TMPDIR/neozip-cli-demos` (or `--out <dir>`).

To regenerate Info-ZIP interoperability fixtures themselves, use `/test-corpus/zip-interop/regenerate.sh`.

```bash
node scripts/demo.mjs --list
node scripts/demo.mjs neozip
node scripts/demo.mjs neolist-json
node scripts/demo.mjs neounzip-infozip-aes-sm --out /tmp/my-demo
```

---

## connect-setup.js

Starts the interactive Token Service wizard (`neozip connect`). Requires a TTY.

```bash
pnpm setup
pnpm neozip-connect
```

---

## prune-sample.mjs

Walks through `neozip prune` end to end on the Florida Laws fixtures (`/test-corpus/office/cli-variants/`), then runs:

1. `neozip prune analyze` — shared parts by type, and the most duplicated parts by name
2. `neozip prune create --dry-run` — the same report, nothing written
3. `neozip prune create` with `--format json`, `--params` and `--json` (agent style)
4. A standard `neozip` archive of the same files, for a size comparison
5. `neozip prune info` — Pruned Data Table and restored parts per entry
6. `neozip prune verify` — rebuilds every file without writing
7. `neozip prune extract -d` — then compares each restored file's SHA-256 with the original

Output goes to `$TMPDIR/neozip-prune-sample` (or `--out <dir>`). The script exits non-zero if a step fails or a restored file differs.

```bash
pnpm prune:sample
pnpm prune:sample:timestamp

# Against an installed binary
NEOZIP_BIN=neozip pnpm prune:sample
```

---

## prune-corpus.mjs

Runs the external-corpus prune verification gates (`small-business-templates` and `mobile-apps` BinaryEye APKs) via `neozip-test-kit/core`. The Vitest corpus tier (`pnpm test:corpus`, `tests/corpus/prune-corpus.test.ts`) enforces the same gates with `describeCorpus`.

```bash
pnpm test:corpus
node scripts/prune-corpus.mjs [--out /tmp/prune-corpus]
```

---

## prune-florida-laws.mjs

Compresses the Florida Laws 2025 DOCX set (`florida-laws-2025-docx` external set, `~/Documents/Florida-Laws/2025-docx/*.docx`, or positional folder override) three ways: `--legacy` ZIP (Deflate), default NeoZip (zstd), and `neozip prune create`. Output goes to `$TMPDIR/neozip-florida-laws` (or `--out <dir>`).

```bash
pnpm bench:prune-florida                            # builds, then runs against dist/
pnpm bench:prune-florida -- --extract               # also extract the pruned archives and compare SHA-256
pnpm bench:prune-florida -- /path/to/Florida-Laws   # folder containing 2025-docx/
NEOZIP_BIN=neozip node scripts/prune-florida-laws.mjs
```

---

## pdf-sections.mjs

Benchmarks whole-PDF vs section-level PDF prune modes on the Florida Laws 2025 PDF set (`florida-laws-2025-pdf` external set, `~/Documents/Florida-Laws/2025-pdf`, or positional folder override). Output goes to `$TMPDIR/neozip-pdf-sections` (or `--out <dir>`).

```bash
pnpm bench:pdf-sections
pnpm bench:pdf-sections -- /path/to/2025-pdf --limit 50
```

---

## research-prune-suite.mjs

Runs the reproducible research prune suite (E1 primary + C1 negative control, E2 ablation, E3 per-type breakdown) against external corpus sets via `neozip-test-kit/core`, writing `{MACHINE,packages,E*,TABLES,RESULTS}.md` under `$TMPDIR/neozip-research-prune` (or `--out <dir>`).

```bash
pnpm bench:prune-research
NEOZIP_CORPUS_DIR=/path node scripts/research-prune-suite.mjs --out /tmp/research-prune
```

---

## compression-bench.mjs

Measures **deflate**, **zstd**, **deflate+prune**, and **zstd+prune** for size, compression speed, test speed, and unzip speed on Office and EPUB corpora (`florida-laws-2025-docx`, `2025-docx-msword`, `office-samples`, `small-business-templates`, `dickens-epub`). Respects `COMPRESSION_BENCH_ROOT` and `--root`.

```bash
pnpm bench:compression                         # all available datasets → REPORT.md
pnpm bench:compression:quick                   # Florida Laws DOCX only
pnpm bench:compression -- --root /path/to/Florida-Laws
pnpm bench:compression -- --dataset small-business-templates
```

Output goes to `$TMPDIR/neozip-compression-bench/` (`REPORT.md`, `results.json`, and `archives/`).

---

`neozipkit`, `neozip-blockchain`, `neozip-prune`, and `neozip-wiki` are `workspace:^` packages in the NeoZip monorepo. Run `pnpm install` and `pnpm build` from the repo root.
