---
name: neozip-legacy
description: "Produce InfoZip/PKZIP-compatible archives with neozip --legacy so stock unzip and other standard tools can read them."
metadata:
  version: 1.99.0
  openclaw:
    category: "productivity"
    requires:
      bins:
        - neozip
      skills:
        - neozip-create
    cliHelp: "neozip --help"
---

# InfoZip / PKZIP compatibility (`--legacy`)

By default `neozip` uses **zstd** compression (method 93), which stock InfoZip
`unzip` cannot read. When the consumer is a standard ZIP tool, use `--legacy`.

## What `--legacy` does

- Forces **deflate** (method 8), or **store** (method 0) at `-0`.
- Forces **PKZIP** (ZipCrypto) encryption when encrypting (AES-256 is not
  InfoZip-readable).
- Disables all NeoZip extensions: zstd, blockchain (`-b`/`-bd`/`-bm`),
  Token Service (`-ts`). (OpenTimestamps create was removed in CLI 1.95.)

## Use it

```bash
# Standard, broadly-compatible archive
neozip --legacy -9 out.zip src/

# JSON-driven
neozip --format json --params '{"legacy":true,"level":9}' \
  --json '{"archive":"out.zip","files":["src/"]}'

# Legacy + encryption (PKZIP)
neozip --legacy -e -P 's3cret' out.zip secret.txt
```

## Rules

1. `--legacy` with any blockchain feature is a hard error (exit 10). Choose one.
2. To confirm compatibility, the resulting archive opens with stock `unzip`:
   `unzip -t out.zip`.
3. If you need both tokenization and broad compatibility, produce two archives.
