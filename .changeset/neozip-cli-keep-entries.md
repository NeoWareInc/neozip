---
"neozip-cli": patch
---

Fix data loss when changing archives.

- `neozip -0` stores files larger than 512 KB instead of writing them empty (fixed in neozipkit).
- `neozip -d` leaves a valid archive. It copies the remaining entries as they are, encrypted ones included, and keeps the archive comment. Before, no remaining file could be extracted.
- `neozip -u` and `-f` keep the entries they do not update, skip files that are not newer, and `-f` no longer adds files.
- `neozip -m` deletes only files that were written to the archive, not files that `-x`, `-u` or `-f` skipped.
- `-u`, `-f` and `-d` stop with an error when the archive cannot be read or is pruned, instead of replacing it.
- Timestamps and tokens are removed when the content changes, because they no longer match it.
