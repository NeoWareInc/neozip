---
"neozip-wiki": minor
---

Match NeoZip Application Note 1.0.

- OKF cards no longer contain the path of the source file on the computer that made the package. A card for an original that is not stored cites its origin URI, or its path in the package.
- Readers use the locations that the manifest declares (`ai.root`, `ai.parsedDir`, `ai.okf`) instead of always `wiki/`, in Node and in the browser. New packages may only use a registered AI root (`wiki`, `ai`, `context`), and `wiki` for ZipWiki packages.
- The manifest is found in any letter case. A package with two manifests is rejected.
- `verify` fails when a parse or asset has no document (`orphans`) or there is a second AI root (`mixedRoots`). Creating or updating a package rejects orphan assets too.
- `update` keeps the package notice in the OKF index and removes the `timestamped` profile together with the timestamp.
- Search skips a binary file with a text extension when the manifest records a binary type, and more file types get their own MIME type.
- An origin stored on a document that has no parse shows up in the catalog. `OriginSummary.parsedPath` is now optional: it is absent when the package has no parse for the document.
- `OKF_PROFILES` and the command-line help list `earnings`.
- Breaking: `buildZipWikiOkfSources` no longer takes `absolutePath` (pass `originUri`), and the unused `buildCollectionLlmsTxt`, `buildStructuredPack` and `readStructuredPackMember` helpers for the pre-0.2 layout are gone.
