---
"neozip-cli": patch
---

Large results piped from `neozip prune`, `neozip wiki`, `neozip benchmark`, `neozip --dry-run`, `neounzip`, and `neolist` are no longer cut off at 8 KiB. The commands now flush stdout before they exit.
