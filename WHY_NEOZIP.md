# Why NeoZip?

ZIP is the most widely used container for files in the world. It holds documents, software releases, backups, Office files, e-books and mobile apps. It is also a format that was designed in 1989 to save disk space, and it says nothing about whether the files inside can be trusted, when they existed, or how they relate to each other.

NeoZip keeps ZIP and fills those gaps. **It is built specifically to support ZIP files in the AI era**, when archives are no longer only opened by people: AI agents read them, search them, create them and hand them to other agents, and the people relying on the result need to know what went in and that it was not altered. A NeoZip archive is a ZIP file with extra, documented information stored in the format's own extension points. The same idea is delivered as a specification, a set of libraries, and two applications: a command-line tool for people and pipelines, and an MCP server for AI agents.

- **Specification:** [`NEOZIP_APPNOTE.md`](NEOZIP_APPNOTE.md), the NeoZip Application Note (pre-release 0.99.0; 1.0 will be the first open source revision).
- **Code:** this repository, MIT licensed. See the [README](README.md) for the packages.
- **More:** [https://neozip.io](https://neozip.io)

## What traditional ZIP cannot tell you

- **Whether the files were changed.** A ZIP stores CRC-32 checksums. They catch accidental corruption, not deliberate tampering, because anyone who edits a file can recompute them.
- **When the archive existed.** Dates inside a ZIP are whatever the creating tool wrote. Nothing independent vouches for them.
- **Who made it, and where it came from.** There is no standard place to record provenance or an origin.
- **What it contains, to a machine.** A ZIP is a list of names and bytes. An AI agent or search tool has to unpack and parse everything to learn what the archive is about.
- **What it costs to store many similar files.** Office documents and PDFs are containers too. A folder of reports repeats the same fonts, styles, themes and images in every file, and ZIP compresses every copy on its own.

These limits are tolerable for casual use. They matter when an archive is evidence, a release artifact, a regulatory record, a long-term preservation copy, or input to an AI system.

## ZIP in the AI era

Most of the world's documents already travel as ZIP files, either directly or as the container inside Office, e-book and software package formats. AI systems now sit in that path, and they change what an archive has to do:

- **Agents are readers.** An agent asked about a folder of contracts should not have to unpack, parse and index every file to find out what is there. It needs a manifest it can read first, searchable text, and a way to open one file without extracting the rest.
- **Agents are writers.** Agents produce reports, datasets and code bundles. Whoever receives that output needs to know when it was produced, that it has not changed since, and which inputs it came from.
- **Inputs and outputs are evidence.** When a decision depends on what an AI system was given or produced, the exact bytes matter. A Merkle root, an independent timestamp and recorded origins make that checkable later.
- **Trust crosses boundaries.** Archives pass between people, services and agents that do not trust each other. Verification has to work with the archive alone, without asking the sender.
- **Volume is high and mostly redundant.** AI workloads gather large sets of similar documents. Storing shared fonts, styles and images once, and restoring every original exactly, keeps collections affordable.
- **Agents need safe, scoped tools.** An agent that touches the filesystem should work through a sandboxed, structured interface, not a shell.

Each of these maps to a part of NeoZip:

| AI-era need | NeoZip answer |
| --- | --- |
| Know what an archive holds without unpacking it | AI metadata in the manifest and extra fields; ZipWiki packages with parsed markdown and knowledge cards |
| Open one file, or search across files, without a full extract | `read_entry`, `search_entries` and `grep_entries` in the MCP server; `neozip wiki` in the CLI |
| Prove what an agent was given or produced | Merkle roots, Token Service timestamps, tokenization |
| Verify without trusting the sender | Recompute the root and compare with the proof inside the archive |
| Keep large document sets small, losslessly | `neozip-prune` shared-part archives |
| Give agents a safe interface | An MCP server limited to configured sandbox paths, JSON commands, `--dry-run`, and bundled skills |

NeoZip does not make an AI system correct, and it does not prove that content is true. It makes the container reliable: you can tell what is in it, that it is unchanged, and when it existed.

## The NeoZip approach

Four ideas run through the whole project.

### 1. Stay ZIP

NeoZip does not invent a new container. Everything it adds lives in standard extension points: extra fields on entries, and `META-INF/` sidecar files. Tools that understand the compression methods and encryption used can still list and extract the files. Where a recipient needs plain ZIP, the CLI's `--legacy` mode writes deflate or store with PKZIP encryption, and turns the NeoZip extensions off.

The default is not plain ZIP, though. NeoZip uses Zstandard compression by default (stock Info-ZIP `unzip` cannot read it), and some features, such as pruned archives, need a NeoZip-aware tool to extract. The Application Note defines exactly what each feature requires.

### 2. Make integrity provable

Every file is hashed, and the hashes are combined into a Merkle tree. The Merkle root is a short fingerprint of the whole archive. It is computed over the files' own bytes, so it does not depend on how the archive was compressed or packed, and it identifies the content, not the container. Changing any file changes the root.

### 3. Anchor the fingerprint outside your control

A root that you publish yourself proves little. NeoZip lets you record it somewhere you cannot quietly rewrite:

- **Token Service timestamps.** The root is submitted to the NeoZip Token Service, which batches submissions and anchors them on Ethereum. The archive carries the resulting proof, giving an independent record that it existed by a given time.
- **Tokenization.** You sign with your own wallet and mint a token for the archive on an EVM network. The token records the root, the time, the network and your wallet address. Your keys stay on your machine.
- **Verification.** Anyone with the archive can recompute the root and compare it with the timestamp proof or the token, with no need to trust the person who sent it.

Encrypted sharing builds on the same identities: an archive can be encrypted to specific recipients, not only to a shared password.

### 4. Make archives useful to machines and agents

- **AI metadata.** The format reserves places to describe an archive's contents, parsers and origins in a form an agent can read without unpacking everything.
- **ZipWiki.** A `.zipwiki` is a ZIP holding documents, parsed markdown and Open Knowledge Format cards. An agent can search and read a collection from a single file, and verify where each original came from.
- **Shared-part archives (pruning).** `neozip-prune` stores the parts that repeat across Office documents and PDFs once, and rebuilds every original byte for byte. Document collections get smaller without changing any file.
- **Agent interfaces.** The CLI speaks JSON and ships agent skills. The MCP server exposes archive, notarization, pruning and wiki operations to any MCP host.

## How the pieces fit

| Layer | Package | Purpose |
| --- | --- | --- |
| Specification | [`NEOZIP_APPNOTE.md`](NEOZIP_APPNOTE.md) | The format: extra fields, sidecars, Merkle rules, timestamps, encryption, pruning, ZipWiki. |
| Core library | [`neozipkit`](packages/neozipkit) | Create, read and encrypt ZIP files; Merkle hashing. Node.js and browser. |
| Blockchain library | [`neozip-blockchain`](packages/neozip-blockchain) | Token Service timestamps, NFT minting and verification, wallets, recipient encryption. |
| Format libraries | [`neozip-prune`](packages/neozip-prune), [`neozip-wiki`](packages/neozip-wiki) | Shared-part archives and ZipWiki knowledge packages. |
| Account layer | [`neozip-connect-core`](packages/neozip-connect-core) | NeoZip Connect: accounts, connection store and Token Service onboarding. |
| Applications | [`neozip-cli`](packages/neozip-cli), [`neozip-mcp`](packages/neozip-mcp) | The `neozip` command for people and automation; the MCP server for AI agents. |

You can adopt as little or as much as you need. Use `neozipkit` alone for a ZIP library. Use the CLI to create and verify archives. Add blockchain features only when you need independent proof.

## Who it is for

- **Teams that rely on archives as records.** Legal, financial, healthcare, regulatory and audit teams can keep a verifiable record that a set of files existed, unchanged, at a given time. This supports a retention or audit process; it does not replace legal or regulatory review.
- **Software and release engineering.** Build artifacts and release bundles can be timestamped in a pipeline, and consumers can verify them before installing.
- **Researchers, creators and inventors.** A timestamped archive of drafts, data or designs is a record of what existed and when. It shows existence at a time, not authorship or ownership by itself.
- **Libraries, archives and preservation teams.** A Merkle root plus an independent timestamp lets a future reader verify a collection without trusting the original system.
- **Anyone storing document collections.** Pruning reduces the size of large sets of similar Office documents and PDFs, with exact restoration.
- **AI and agent developers.** Archives and knowledge packages that agents can create, search and verify, locally and over MCP.

## What NeoZip does not claim

- It does not make a ZIP unreadable to other tools by default; it does mean the default settings favor features over maximum compatibility, and `--legacy` exists for the cases where compatibility wins.
- A timestamp or token proves that specific bytes existed by a specific time. It does not prove who authored them, that they are true, or that you own them.
- Blockchain features need a network connection and, for tokenization, a funded wallet. The Token Service route needs a verified NeoZip account. Local archiving, testing and extraction never do.
- The Application Note is a pre-release. Formats may still change before 1.0. [`docs/APPNOTE_1.0_READINESS.md`](docs/APPNOTE_1.0_READINESS.md) lists the work that remains.

## Get started

```bash
npm install -g neozip-cli
neozip --help
neozip -r archive.nzip folder/        # create
neozip test archive.nzip              # verify integrity
neozip extract archive.nzip           # extract
```

For AI agents, run `npx neozip-mcp`, or install the plugin from [`plugins/neozip`](plugins/neozip). To build on the libraries, start with `npm install neozipkit`. To work on this repository, see the [README](README.md) and [`docs/TESTING.md`](docs/TESTING.md).

The CLI has its own introduction to what the command-line tool does: [`packages/neozip-cli/WHY_NEOZIP.md`](packages/neozip-cli/WHY_NEOZIP.md).
