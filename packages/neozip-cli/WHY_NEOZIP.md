# Why NeoZip CLI?

NeoZip CLI (`neozip-cli`) is a command-line ZIP application for people and automation that need more from an archive than "the files are in there". It creates, extracts, lists and tests standard ZIP files, and adds three things on top:

- **Verifiable integrity and provenance.** Archives carry a Merkle root, and the root can be timestamped through the NeoZip Token Service or tokenized as an NFT on an EVM blockchain.
- **Smaller archives for document collections.** `neozip prune` stores the parts shared across Office documents and PDFs once, and rebuilds every original byte for byte.
- **Agent-ready operation.** JSON input and output, schema introspection, dry runs, bundled agent skills, and queryable `.zipwiki` knowledge packages.

NeoZip CLI is one application in the open source [NeoZip monorepo](https://github.com/NeoWareInc/neozip). The file format it writes is defined in the [NeoZip Application Note](../../NEOZIP_APPNOTE.md). More at [https://neozip.io](https://neozip.io).

## The problem with traditional archives

ZIP has served well for decades, but it has fundamental limits:

- **No cryptographic proof.** A ZIP stores CRC-32 checksums, which catch accidents but not tampering. You cannot show that an archive is unmodified without an outside system.
- **No authenticity.** There is no built-in way to show who created an archive.
- **No trustworthy time.** The dates inside a ZIP are whatever the creating tool wrote. Nothing shows when the archive really existed.
- **No provenance.** The origin and history of archived data live in external systems and manual process.
- **Wasted space on document sets.** Office files and PDFs are themselves containers, so a folder of similar documents repeats the same fonts, styles, themes and images in every file, and ZIP compresses each copy separately.

These limits matter for legal records, software distribution, digital preservation, compliance evidence and any workflow where an archive is an artifact someone else will rely on.

## What NeoZip CLI does about it

### Standard ZIP, extended in place

NeoZip archives are ZIP files. The extra information (Merkle roots, timestamp and token sidecars, encryption details, AI metadata) is stored in documented ZIP extension points, so ZIP tools that understand the methods used can still read the files. The CLI is about 99% compatible with Info-ZIP behavior. Its default compression is zstd, which stock Info-ZIP `unzip` cannot read, so for recipients who need plain ZIP, `--legacy` writes deflate or store with PKZIP encryption. Legacy mode turns off the NeoZip extensions, so it cannot be combined with blockchain features. The CLI supports Zip64 and streams its input and output.

### Merkle integrity

Every file is hashed with SHA-256 and the hashes are combined into a Merkle tree. The root is a compact fingerprint of the whole archive. It is computed over the files' bytes, so it equals the root of a standard ZIP of the same files, and it is what gets timestamped or tokenized. `neozip test` checks an archive without writing anything, and `neozip extract` verifies as it extracts.

### Timestamps through the Token Service (`-ts`)

`neozip -ts archive.nzip files…` submits the Merkle root to the NeoZip Token Service, which anchors it on Ethereum. You get a third-party record that the archive existed at a given time. It needs an email-verified NeoZip account, which `neozip connect` walks you through. A new timestamp starts out pending; `neozip upgrade` writes the confirmed proof into the archive once the batch is anchored.

### Tokenization as an NFT (`-b`)

`neozip -b archive.nzip files…` signs locally with your own wallet and mints a token for the archive on an EVM network (Base Sepolia, Base Mainnet, Arbitrum and others). The token is a permanent on-chain record of the Merkle root, the creation time, the network and the wallet that created it. `neozip extract --pre-verify` checks an archive against that on-chain record before extracting. Keys stay on your machine, and `neozip connect fund` can request a small testnet gas grant.

### Shared-part archives (`neozip prune`)

`neozip prune` finds fonts, styles, themes, images and PDF streams that repeat across a set of `.docx`, `.xlsx`, `.pptx`, ODF, epub and PDF files, and stores each one once. Every original rebuilds byte for byte and is checked against its SHA-256. A plain `neozip extract` restores pruned entries, and pruned archives can be timestamped and tokenized like any other. `neozip benchmark` compares deflate, zstd and pruning on your own files.

### Encryption

AES-256 is the default for password-protected archives, and the legacy PKZIP method is available for compatibility. The method is detected automatically on extraction, and archives encrypted by Info-ZIP and WinZip AES tools can be read.

### Built for agents and automation

Commands take and return machine-readable JSON, `neozip schema` describes the options, and `--dry-run` previews create, extract and prune plans without writing. Bundled [skills](skills/) teach AI coding agents the command surface, and `neozip wiki` queries `.zipwiki` knowledge packages (beta). For a long-running agent connection, the sibling `neozip-mcp` package exposes the same capabilities as an MCP server.

## Where the CLI fits in the NeoZip ecosystem

NeoZip CLI is the application layer over a set of libraries in the same repository, all MIT licensed:

| Package | Role |
| --- | --- |
| [`neozipkit`](../neozipkit) | ZIP creation, compression, encryption and Merkle hashing for Node.js and the browser. The CLI's engine. |
| [`neozip-blockchain`](../neozip-blockchain) | Token Service timestamping, NFT minting and verification, wallet management and recipient-based encryption. |
| [`neozip-prune`](../neozip-prune) | The shared-part archive format behind `neozip prune`. |
| [`neozip-wiki`](../neozip-wiki) | The `.zipwiki` knowledge package format behind `neozip wiki`. |
| [`neozip-connect-core`](../neozip-connect-core) | The account and connection store behind `neozip connect`, shared with the MCP server. |
| [`neozip-mcp`](../neozip-mcp) | The same operations for AI agents, over MCP. |

If you are building your own tool, start with `neozipkit`. If you just need to create, verify and extract archives, you need only the CLI.

## Use cases

### Evidence and compliance records

Legal filings, contracts, financial records, audit trails and clinical or regulatory data can be archived with a timestamp or token that proves the exact contents existed at a point in time. The on-chain or Token Service record supports a retention or audit process; it does not replace your own legal and regulatory review.

### Software distribution and CI/CD

Build artifacts and release bundles can be archived, timestamped and verified in a pipeline, because `neozip` is non-interactive and scriptable. Consumers verify with `neozip test` or `neozip extract --pre-verify` before installing.

### Intellectual property and research data

A timestamped or tokenized archive of drafts, designs, datasets or lab notebooks is a record of what existed and when. It shows existence at a time, not authorship or ownership by itself.

### Document collections and backups

`neozip prune` reduces storage and transfer for large sets of near-identical Office documents and PDFs (contract templates, reports, patents, statutory documents) without changing a single byte of any original. Timestamp the result for a verifiable backup.

### Digital preservation

Libraries, archives and museums need to prove decades later that a collection is unchanged. A Merkle root plus an independent timestamp lets a future reader verify the collection without trusting the original system.

### AI agents and knowledge packages

Agents can create, inspect and verify archives through JSON commands and skills, and `.zipwiki` packages bundle documents with parsed text and knowledge cards so an agent can search a collection from one file.

## Get started

```bash
npm install -g neozip-cli
neozip --help
```

Create a plain archive, then add integrity features as you need them:

```bash
neozip -r archive.nzip file1.txt folder/     # create (-r recurses into folders)
neozip -r -ts archive.nzip file1.txt folder/ # create and timestamp (needs `neozip connect`)
neozip test archive.nzip                     # verify integrity
neozip extract archive.nzip                  # extract
```

Read the [README](README.md) for the full command reference, [AGENTS.md](AGENTS.md) for automation, and [https://neozip.io](https://neozip.io) for documentation, tutorials and updates.
