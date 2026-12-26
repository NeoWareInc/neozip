---
name: neozip-list
description: "List ZIP archive contents as JSON with neozip list: file metadata, sizes, compression method, encryption flags, and tokenization status."
metadata:
  version: 1.99.0
  openclaw:
    category: "productivity"
    requires:
      bins:
        - neozip
      skills:
        - neozip-shared
    cliHelp: "neozip list --help"
---

# List archives with `neozip list`

Prefer `neozip list` / `neozip ls`. Deprecated `neolist` keeps the legacy `-j`
JSON shape (no `{ ok: true }` envelope).

## Quick reference

```bash
neozip list --format json <archive>
# alias:
neozip ls --format json <archive>
```

With options as JSON:

```bash
neozip list --format json --params '{"sortBy":"size","exclude":["*.tmp"]}' in.zip
```

## Key `--params` fields

- `sortBy` ("name" | "size" | "date")
- `include[]`, `exclude[]`
- `noComments`, `inMemory`, `verbose`

## Output shape (`neozip list --format json`)

```json
{
  "ok": true,
  "archive": "in.zip",
  "size": 278,
  "fileCount": 2,
  "files": [ { "name": "a.txt", "size": 12, "compressedSize": 14,
              "method": "deflate", "isEncrypted": false } ],
  "summary": { "totalSize": 24, "compressionRatio": 0 },
  "tokenized": false
}
```

OTS filenames may appear in listings; there is no OTS network verify on list.
Deprecated `neolist -j` omits the `"ok": true` envelope.
