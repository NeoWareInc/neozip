import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { analyzeFiles, archiveInfo, scanZipLayoutFromFd } from "neozip-prune";
import { pruneMerkleRoot, writeProofSidecars } from "neozip-prune/blockchain";
import { computeMerkleRootV1FromContents } from "neozipkit";
import {
  buildSubmitSidecar,
  buildTimestampSidecar,
  buildTokenSidecar,
} from "neozip-blockchain/sidecars";
import { ZipkitNode } from "../neozipkit-node.js";
import { AuthGuard } from "../security/auth.js";
import { PathSandbox } from "../security/sandbox.js";
import { ResourceLimiter } from "../security/resource-limiter.js";
import {
  isolateNeozipEnv,
  startTokenServiceStub,
  testConfig,
  writeSampleDocs,
  writeSamplePdfs,
  zipFromPairs,
  type IsolatedEnv,
} from "neozip-test-kit";
import type { NeoZipMcpConfig, ToolResult } from "../types/index.js";
import { closeArchive, openArchive } from "../archive/open-archive.js";
import { extractEntryToBuffer } from "../archive/extract-entry-buffer.js";
import { findEntryByPath } from "../archive/find-entry.js";
import { wiki } from "../wiki/adapter.js";
import { executeExtract } from "../tools/extract.js";
import { executeGrepEntries } from "../tools/grep-entries.js";
import { executeInfo } from "../tools/info.js";
import { executeList } from "../tools/list.js";
import { executeReadEntry } from "../tools/read-entry.js";
import { executeStamp } from "../tools/stamp.js";
import { executeTest } from "../tools/test.js";
import { executeVerify } from "../tools/verify.js";
import { executeMint } from "../tools/mint.js";
import { executeUpgradeTimestamped } from "../tools/upgrade.js";
import { computeMerkleRoot } from "../archive/merkle.js";
import { mapPrunedVerification, verifyPrunedBlockchain } from "../archive/blockchain-status.js";
import type { VerifyArchiveResult } from "neozip-blockchain/archive";
import {
  executePruneAnalyze,
  executePruneCreate,
  executePruneInfo,
} from "../tools/prune.js";
import { expandPruneInputs } from "./inputs.js";
import { formatPruneError } from "./errors.js";
import { readPrunedSidecars, timestampPrunedArchive, upgradePrunedZip } from "./proofs.js";
import { IntegrityError } from "neozip-prune";

function text(result: ToolResult): string {
  return result.content[0].text;
}

function ok(result: ToolResult): string {
  const t = text(result);
  assert.ok(!t.startsWith("Error:"), t);
  return t;
}

function parse(result: ToolResult): any {
  return JSON.parse(ok(result));
}

function assertError(result: ToolResult, pattern: RegExp): void {
  const t = text(result);
  assert.ok(t.startsWith("Error:"), `expected error, got: ${t.slice(0, 200)}`);
  assert.match(t, pattern);
}

describe("neozip-prune support", () => {
  let root: string;
  let outside: string;
  let docsDir: string;
  let docs: string[];
  let pruned: string;
  let plainZip: string;
  let deps: {
    sandbox: PathSandbox;
    resourceLimiter: ResourceLimiter;
    config: NeoZipMcpConfig;
    auth: AuthGuard;
  };
  let env: IsolatedEnv;
  let config: NeoZipMcpConfig;
  let sandbox: PathSandbox;
  let limiter: ResourceLimiter;

  beforeAll(async () => {
    // An empty connection store, so blockchain preflights never see the developer's real neozip-connect setup.
    env = isolateNeozipEnv();
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "neozip-mcp-prune-")));
    outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "neozip-mcp-prune-out-")));
    docsDir = path.join(root, "docs");
    docs = writeSampleDocs(docsDir, 3);
    pruned = path.join(root, "shared.nzip");
    plainZip = path.join(root, "plain.zip");
    fs.writeFileSync(
      plainZip,
      zipFromPairs([
        ["notes.txt", "regular zip payload with needle\n"],
        ["data/readme.md", "# Readme\n"],
      ])
    );
    sandbox = new PathSandbox([root]);
    limiter = new ResourceLimiter(50 * 1024 * 1024, 10_000, 60);
    config = testConfig<NeoZipMcpConfig>("mcp", { sandboxPaths: [root] });
    deps = { sandbox, resourceLimiter: limiter, config, auth: new AuthGuard(config) };
  });

  afterAll(() => {
    env.restore();
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });

  it("expandPruneInputs names files by base name and directories relative to their parent", async () => {
    const files = await expandPruneInputs([docsDir, plainZip], sandbox, limiter);
    assert.deepEqual(
      files.map((f) => f.name),
      ["docs/report-1.docx", "docs/report-2.docx", "docs/report-3.docx", "plain.zip"]
    );
    const excluded = await expandPruneInputs([docsDir], sandbox, limiter, docs[0]);
    assert.equal(excluded.length, 2);
    await assert.rejects(expandPruneInputs([outside], sandbox, limiter));
  });

  it("formatPruneError labels IntegrityError", () => {
    assert.match(formatPruneError(new IntegrityError("bad sha")), /^Integrity check failed \[integrity_failed\]: bad sha/);
    assert.equal(formatPruneError(new Error("plain")), "plain");
  });

  it("prune_analyze reports the shared parts", async () => {
    const report = parse(await executePruneAnalyze({ input: docs }, deps));
    assert.equal(report.files.length, 3);
    assert.ok(report.prunableBytes > 0);
    const names = report.sharedParts.map((p: any) => p.name);
    assert.ok(names.includes("word/fonts/sample.ttf"), names.join(", "));
  });

  it("prune_create dryRun writes nothing", async () => {
    const dry = path.join(root, "dry.nzip");
    const report = parse(await executePruneCreate({ input: docs, output: dry, options: { dryRun: true } }, deps));
    assert.equal(report.dryRun, true);
    assert.ok(report.prunableBytes > 0);
    assert.equal(fs.existsSync(dry), false);
  });

  it("prune_create writes a verified pruned archive", async () => {
    const result = parse(await executePruneCreate({ input: docs, output: pruned }, deps));
    assert.equal(result.output, pruned);
    assert.equal(result.formatVersion, 3);
    assert.equal(result.matchMode, 4);
    assert.ok(result.prunedItems > 0 || result.flatePack, "expected PRUNE/ITEMS or solid pack");
    assert.equal(result.verified, true);
    assert.ok(result.archiveSize < result.inputBytes);
    assert.ok(result.entries.every((e: any) => e.mode === "parts"));
  });

  it("default create writes neozip-prune 1.0 manifest v3 / matchMode 0x04; unpack false is v1", async () => {
    const info = parse(await executePruneInfo({ input: pruned }, deps));
    assert.equal(info.formatVersion, 3);
    assert.equal(info.matchMode, 4);

    const v1Path = path.join(root, "no-unpack.nzip");
    parse(
      await executePruneCreate(
        { input: docs, output: v1Path, options: { unpack: false } },
        deps
      )
    );
    const v1 = parse(await executePruneInfo({ input: v1Path }, deps));
    assert.equal(v1.formatVersion, 1);
    assert.equal(v1.matchMode, 1);
    assert.ok(v1.prunedItems > 0);
  });

  it("prune_create refuses to overwrite, escape the sandbox, or write a non-.nzip", async () => {
    assertError(await executePruneCreate({ input: docs, output: pruned }, deps), /already exists/);
    assertError(
      await executePruneCreate({ input: docs, output: path.join(outside, "x.nzip") }, deps),
      /outside|not allowed|sandbox/i
    );
    assertError(await executePruneCreate({ input: docs, output: path.join(root, "x.zip") }, deps), /\.nzip/);
    const again = parse(
      await executePruneCreate(
        { input: docs, output: pruned, options: { overwrite: true, verify: false, level: 3 } },
        deps
      )
    );
    assert.equal(again.verified, false);
  });

  it("prune_info describes a pruned archive and reports pruned: false otherwise", async () => {
    const info = parse(await executePruneInfo({ input: pruned }, deps));
    assert.equal(info.pruned, true);
    assert.ok(info.prunedItems > 0 || info.flatePack);
    assert.equal(info.entries.filter((e: any) => e.pruned).length, 3);

    const plain = parse(await executePruneInfo({ input: plainZip }, deps));
    assert.equal(plain.pruned, false);
  });

  it("list and info mark pruned archives and report the standard v1 Merkle root", async () => {
    const expectedRoot = computeMerkleRootV1FromContents(
      docs.map((f) => ({ path: path.basename(f), content: fs.readFileSync(f) }))
    );
    const listed = ok(await executeList({ input: pruned, options: { verbose: true } }, sandbox, limiter, config));
    assert.match(listed, /Archive kind: pruned/);
    assert.match(listed, /Prune\s+\S+\s+report-1\.docx/);

    const manifest = JSON.parse(ok(await executeList({ input: pruned, options: { format: "json" } }, sandbox, limiter, config)));
    assert.equal(manifest.archiveKind, "pruned");
    assert.equal(manifest.merkleRoot, expectedRoot);
    assert.ok(manifest.prune.prunedItems > 0 || manifest.prune.matchMode === 4);
    assert.equal(manifest.prune.prunedEntries, 3);

    const info = ok(await executeInfo({ input: pruned }, sandbox, limiter, config));
    assert.match(info, /Archive kind: pruned \(META-INF\/PRUNE\.NZIP v\d+\)/);
    assert.match(info, /Compression methods: .*Prune/);
    assert.match(info, new RegExp(`Merkle root: ${expectedRoot}`));
  });

  it("test rebuilds and checks every pruned entry", async () => {
    const out = ok(await executeTest({ input: pruned }, sandbox, limiter, config));
    assert.match(out, /Pruned archive/);
    assert.match(out, /Result: 3 passed, 0 failed/);
    assert.match(out, /Archive integrity check: PASSED/);
  });

  it("extract restores byte-identical documents without prune sidecars", async () => {
    const dest = path.join(root, "restored");
    const msg = ok(await executeExtract({ input: pruned, output: dest }, sandbox, limiter, config));
    assert.match(msg, /Extracted 3 files/);
    for (const doc of docs) {
      assert.ok(fs.readFileSync(path.join(dest, path.basename(doc))).equals(fs.readFileSync(doc)));
    }
    assert.equal(fs.existsSync(path.join(dest, "META-INF")), false);

    fs.writeFileSync(path.join(dest, "report-1.docx"), "keep me");
    fs.rmSync(path.join(dest, "report-2.docx"));
    fs.rmSync(path.join(dest, "report-3.docx"));
    const again = ok(await executeExtract({ input: pruned, output: dest }, sandbox, limiter, config));
    assert.match(again, /Extracted 2 files/);
    assert.match(again, /Skipped 1 existing/);
    assert.equal(fs.readFileSync(path.join(dest, "report-1.docx"), "utf8"), "keep me");

    const forced = ok(
      await executeExtract({ input: pruned, output: dest, options: { overwrite: true } }, sandbox, limiter, config)
    );
    assert.match(forced, /Extracted 3 files/);
    assert.ok(fs.readFileSync(path.join(dest, "report-1.docx")).equals(fs.readFileSync(docs[0])));
  });

  it("extractEntryToBuffer rebuilds a method 208 entry in memory", async () => {
    const opened = await openArchive(pruned, sandbox, limiter, config);
    try {
      const entry = findEntryByPath(opened.entries, "report-2.docx");
      assert.equal(entry.cmpMethod, 208);
      const buf = await extractEntryToBuffer(opened.zip, entry);
      assert.ok(buf.equals(fs.readFileSync(docs[1])));
    } finally {
      await closeArchive(opened.zip);
    }
  });

  it("read_entry reaches the pruned reader (binary docx is refused as non-text)", async () => {
    assertError(
      await executeReadEntry({ input: pruned, entryPath: "report-1.docx" }, sandbox, limiter, config),
      /not text-safe/
    );
  });

  it("test and extract report integrity failures on a corrupted shared part", async () => {
    const v1Path = path.join(root, "corrupt-src.nzip");
    parse(await executePruneCreate({ input: docs, output: v1Path, options: { unpack: false } }, deps));
    const bad = path.join(root, "corrupt.nzip");
    fs.copyFileSync(v1Path, bad);
    const fd = fs.openSync(bad, "r+");
    try {
      const font = scanZipLayoutFromFd(fd, fs.fstatSync(fd).size).members.find((m) =>
        m.name.startsWith("META-INF/PRUNE/ITEMS/")
      );
      assert.ok(font, "shared part present");
      const pos = font.dataStart + Math.floor(font.compressedSize / 2);
      const b = Buffer.alloc(1);
      fs.readSync(fd, b, 0, 1, pos);
      b[0] ^= 0xff;
      fs.writeSync(fd, b, 0, 1, pos);
    } finally {
      fs.closeSync(fd);
    }

    const out = ok(await executeTest({ input: bad }, sandbox, limiter, config));
    assert.match(out, /FAIL: integrity_failed/);
    assert.match(out, /Archive integrity check: FAILED/);

    assertError(
      await executeExtract({ input: bad, output: path.join(root, "bad-out") }, sandbox, limiter, config),
      /integrity_failed/
    );
  });

  it("records SHA-256 for every file in archives it creates", async () => {
    const info = archiveInfo(pruned);
    assert.ok(info.manifest);
    assert.ok(info.manifest.entries.every((e) => /^[0-9a-f]{64}$/.test(e.sha256 ?? "")));
  });

  it("read_entry explains that a shared part is not a user file", async () => {
    const v1Path = path.join(root, "items-src.nzip");
    parse(await executePruneCreate({ input: docs, output: v1Path, options: { unpack: false } }, deps));
    const listed = JSON.parse(ok(await executeList({ input: v1Path, options: { format: "json" } }, sandbox, limiter, config)));
    const part = listed.entries.find((e: any) => e.path.startsWith("META-INF/PRUNE/ITEMS/"));
    assert.ok(part, "shared part listed");
    assert.equal(part.compressionMethod, "PruneItem");
    assertError(
      await executeReadEntry({ input: v1Path, entryPath: part.path }, sandbox, limiter, config),
      /shared part .* not a user file/
    );
  });

  describe("PDF pruning (neozip-prune 1.0 default)", () => {
    let pdfs: string[];

    beforeAll(() => {
      pdfs = writeSamplePdfs(path.join(root, "pdfs"), 2);
    });

    it("the sample PDFs share a stream the library can prune", () => {
      assert.ok(analyzeFiles(pdfs, { pdf: true }).prunableBytes > 0);
    });

    it("prune_analyze reports PDF stream sharing by default", async () => {
      const report = parse(await executePruneAnalyze({ input: pdfs }, deps));
      assert.ok(report.prunableBytes > 0);
      assert.ok(report.files.some((f: any) => f.mode !== "plain"));
    });

    it("options.pdf false stores PDFs whole next to pruned Office documents", async () => {
      const out = path.join(root, "mixed.nzip");
      const result = parse(
        await executePruneCreate(
          { input: [...docs, ...pdfs], output: out, options: { pdf: false } },
          deps
        )
      );
      const byName = new Map(result.entries.map((e: any) => [e.name, e]));
      for (const pdf of pdfs) assert.equal((byName.get(path.basename(pdf)) as any).mode, "plain");
      for (const doc of docs) assert.equal((byName.get(path.basename(doc)) as any).mode, "parts");
      assert.ok(result.prunedItems > 0 || result.flatePack);

      const dest = path.join(root, "mixed-out");
      assert.match(ok(await executeExtract({ input: out, output: dest }, sandbox, limiter, config)), /Extracted 5 files/);
      for (const f of [...docs, ...pdfs]) {
        assert.ok(fs.readFileSync(path.join(dest, path.basename(f))).equals(fs.readFileSync(f)));
      }
    });

    it("default prune_create prunes PDF streams and restores bytes", async () => {
      const out = path.join(root, "pdfs.nzip");
      const result = parse(await executePruneCreate({ input: pdfs, output: out }, deps));
      assert.ok(result.prunedItems > 0);
      assert.ok(result.entries.some((e: any) => e.mode !== "plain"));
      const dest = path.join(root, "pdfs-out");
      assert.match(ok(await executeExtract({ input: out, output: dest }, sandbox, limiter, config)), /Extracted 2 files/);
      for (const f of pdfs) {
        assert.ok(fs.readFileSync(path.join(dest, path.basename(f))).equals(fs.readFileSync(f)));
      }
    });
  });

  describe("blockchain proofs on pruned archives", () => {
    let expectedRoot: string;
    let plainRoot: string;

    const copyPruned = (name: string): string => {
      const dest = path.join(root, name);
      fs.copyFileSync(pruned, dest);
      return dest;
    };

    beforeAll(async () => {
      expectedRoot =
        computeMerkleRootV1FromContents(
          docs.map((f) => ({ path: path.basename(f), content: fs.readFileSync(f) }))
        ) ?? "";
      // The same files in a standard ZIP (neozipkit) give the same root as the pruned archive.
      const standard = path.join(root, "standard-same-files.zip");
      await new ZipkitNode().createZipFromFiles(docs, standard, { useSHA256: true });
      const zip = new ZipkitNode();
      await zip.loadZipFile(standard);
      try {
        plainRoot = (await computeMerkleRoot(zip)) ?? "";
      } finally {
        await closeArchive(zip);
      }
    });

    it("the pruned root equals the root of a standard ZIP of the same files", async () => {
      assert.equal(plainRoot, expectedRoot);
      assert.equal((await pruneMerkleRoot(pruned)).root, expectedRoot);
      const opened = await openArchive(pruned, sandbox, limiter, config);
      try {
        assert.equal(await computeMerkleRoot(opened.zip), expectedRoot);
      } finally {
        await closeArchive(opened.zip);
      }
    });

    it("prune_create options.timestamp / tokenize fail before writing when neozip-connect is not set up", async () => {
      for (const options of [{ timestamp: true }, { tokenize: true }] as const) {
        const out = path.join(root, `unready-${Object.keys(options)[0]}.nzip`);
        const msg = text(await executePruneCreate({ input: docs, output: out, options }, deps));
        assert.match(msg, /^Error:/);
        assert.match(msg, /prune_create cannot run/);
        assert.match(msg, /neozip-connect/);
        assert.equal(fs.existsSync(out), false, "nothing is written when the proof cannot run");
      }
    });

    it("prune_create validates the blockchain options", async () => {
      const out = path.join(root, "bad-options.nzip");
      assertError(
        await executePruneCreate({ input: docs, output: out, options: { timestamp: true, tokenize: true } }, deps),
        /mutually exclusive/
      );
      assertError(
        await executePruneCreate({ input: docs, output: out, options: { tokenMode: "mint" } }, deps),
        /tokenMode applies only with options\.tokenize/
      );
      assertError(
        await executePruneCreate({ input: docs, output: out, options: { tokenize: true, network: "not-a-network" } }, deps),
        /network/i
      );
      assert.equal(fs.existsSync(out), false);
    });

    it("prune_create dryRun skips the proof and writes nothing", async () => {
      const out = path.join(root, "dry-proof.nzip");
      const report = parse(
        await executePruneCreate({ input: docs, output: out, options: { dryRun: true, timestamp: true } }, deps)
      );
      assert.equal(report.dryRun, true);
      assert.match(report.proof, /timestamp skipped/);
      assert.equal(fs.existsSync(out), false);
    });

    it("stamp on a pruned archive needs neozip-connect (no longer refused)", async () => {
      const msg = text(await executeStamp({ input: pruned }, sandbox, limiter, config));
      assert.match(msg, /^Error:/);
      assert.match(msg, /neozip-connect/);
      assert.doesNotMatch(msg, /not supported/);
    });

    it("prune_info and verify report a sidecar bound to the rebuilt files", async () => {
      const archive = copyPruned("bound-submit.nzip");
      assert.equal(parse(await executePruneInfo({ input: archive }, deps)).proof, null);
      assert.match(
        ok(await executeVerify({ input: archive }, sandbox, limiter, config)),
        /has not been tokenized or timestamped/
      );

      writeProofSidecars(archive, {
        add: [
          buildSubmitSidecar({ digest: expectedRoot, status: "pending", network: "base-sepolia", chainId: 84532 }),
        ],
      });
      const info = parse(await executePruneInfo({ input: archive }, deps));
      assert.equal(info.proof.kind, "submit");
      assert.equal(info.proof.status, "pending");
      assert.equal(info.proof.merkleMatch, true);
      assert.equal(info.proof.merkleRoot, expectedRoot);

      const opened = await openArchive(archive, sandbox, limiter, config);
      try {
        const status = await verifyPrunedBlockchain(archive, "timestamped-pending", opened.entries, config, {
          online: false,
          merkleRoot: expectedRoot,
        });
        assert.equal(status.status, "pending");
        assert.equal(status.merkleRoot, expectedRoot);
        assert.equal(status.kind, "timestamped-pending");
      } finally {
        await closeArchive(opened.zip);
      }
    });

    it("proof sidecars travel with the archive: list reports them, extract keeps the prune internals out", async () => {
      const archive = copyPruned("with-token.nzip");
      writeProofSidecars(archive, {
        add: [buildTokenSidecar({ tokenId: "1", merkleRoot: expectedRoot, network: "base-sepolia" })],
      });
      const listed = JSON.parse(
        ok(await executeList({ input: archive, options: { format: "json" } }, sandbox, limiter, config))
      );
      assert.equal(listed.merkleRoot, expectedRoot);
      assert.equal(listed.blockchain.kind, "tokenized");

      const dest = path.join(root, "with-token-out");
      // Like a regular archive, extract writes META-INF/TOKEN.NZIP next to the files; the
      // prune manifest and shared parts are internal and never written.
      assert.match(ok(await executeExtract({ input: archive, output: dest }, sandbox, limiter, config)), /Extracted 4 files/);
      assert.deepEqual(fs.readdirSync(path.join(dest, "META-INF")), ["TOKEN.NZIP"]);
      for (const doc of docs) {
        assert.ok(fs.readFileSync(path.join(dest, path.basename(doc))).equals(fs.readFileSync(doc)));
      }
    });

    it("a proof for other content is reported as a mismatch (test, verify, info)", async () => {
      const archive = copyPruned("foreign-token.nzip");
      const foreign = "ab".repeat(32);
      writeProofSidecars(archive, {
        add: [buildTokenSidecar({ tokenId: "1", merkleRoot: foreign, network: "base-sepolia" })],
      });

      const verified = ok(await executeVerify({ input: archive }, sandbox, limiter, config));
      assert.match(verified, /Status: FAILED/);
      assert.match(verified, /does not match the archive content/);
      assert.match(verified, new RegExp(`Merkle root: ${expectedRoot}`));

      const tested = ok(await executeTest({ input: archive }, sandbox, limiter, config));
      assert.match(tested, /Archive integrity check: PASSED/);
      assert.match(tested, /Blockchain verification check: FAILED/);

      const info = parse(await executePruneInfo({ input: archive }, deps));
      assert.equal(info.proof.status, "merkle-mismatch");
      assert.equal(info.proof.merkleMatch, false);
    });

    it("timestamp, upgrade and verify a pruned archive against a mock Token Service", async () => {
      const stub = await startTokenServiceStub();
      const mockConfig = testConfig<NeoZipMcpConfig>("mcp", {
        sandboxPaths: [root],
        tokenServiceUrl: stub.url,
        recipientEmail: "me@example.com",
      });
      try {
        const archive = copyPruned("mock-ts.nzip");
        const stamped = await timestampPrunedArchive(archive, mockConfig, {});
        assert.equal(stamped.kind, "timestamp");
        assert.equal(stamped.merkleRoot, expectedRoot);
        assert.equal(stamped.sidecar, "META-INF/TS-SUBMIT.NZIP");
        assert.equal(stamped.batchId, "batch-1");
        assert.equal(stamped.status, "pending");
        assert.deepEqual(stub.stamps, [{ digest: expectedRoot, chainId: 84532, email: "me@example.com" }]);

        // Stamping again would replace nothing bound yet, but the sidecar is in place and the archive still works.
        assert.ok(readPrunedSidecars(archive).submit);
        assert.match(ok(await executeTest({ input: archive, options: { skipBlockchainCheck: true } }, sandbox, limiter, config)), /PASSED/);
        assert.equal(parse(await executePruneInfo({ input: archive }, deps)).proof.status, "pending");

        // The batch is not on-chain yet: no output file is left behind.
        const upgradedPath = path.join(root, "mock-ts-upgraded.nzip");
        const pending = await upgradePrunedZip(archive, upgradedPath, mockConfig, { wait: false });
        assert.equal(pending.status, "pending");
        assert.equal(fs.existsSync(upgradedPath), false);

        stub.confirm();
        const upgraded = await upgradePrunedZip(archive, upgradedPath, mockConfig, { wait: false });
        assert.equal(upgraded.status, "confirmed");
        assert.equal(upgraded.merkleRoot, expectedRoot);
        assert.equal(upgraded.transactionHash, "0xabc123");
        assert.equal(upgraded.blockNumber, 42);

        // The input keeps its pending proof; the output carries the confirmed one.
        assert.ok(readPrunedSidecars(archive).submit);
        const after = readPrunedSidecars(upgradedPath);
        assert.ok(after.timestamp && !after.submit);

        const opened = await openArchive(upgradedPath, sandbox, limiter, mockConfig);
        try {
          const status = await verifyPrunedBlockchain(upgradedPath, "timestamped-confirmed", opened.entries, mockConfig, {
            online: true,
          });
          assert.equal(status.status, "verified", status.message);
          assert.equal(status.verifiedOnChain, true);
          assert.equal(status.transactionHash, "0xabc123");
          assert.equal(status.merkleRoot, expectedRoot);
        } finally {
          await closeArchive(opened.zip);
        }

        const restored = path.join(root, "mock-ts-restored");
        assert.match(
          ok(await executeExtract({ input: upgradedPath, output: restored }, sandbox, limiter, config)),
          /Extracted 4 files/ // 3 documents + META-INF/TIMESTAMP.NZIP (TS-SUBMIT was replaced)
        );
        assert.ok(fs.readFileSync(path.join(restored, "report-1.docx")).equals(fs.readFileSync(docs[0])));

        // Stamping the same, already confirmed content again would replace the proof: refused.
        await assert.rejects(
          timestampPrunedArchive(upgradedPath, mockConfig, {}),
          /already has a timestamp or token bound to this Merkle root/
        );
      } finally {
        await stub.close();
      }
    });

    it("a damaged archive is an integrity error, not a proof", async () => {
      const result = mapPrunedVerification(
        "tokenized",
        { kind: "token", merkle: { match: false, root: null }, status: "integrity-error", details: { error: "bad crc" } },
        "META-INF/TOKEN.NZIP"
      );
      assert.equal(result.status, "error");
      assert.match(result.message, /damaged.*bad crc/);
    });

    it("mapPrunedVerification covers every proof status", () => {
      const run = (status: VerifyArchiveResult["status"], details?: Record<string, unknown>) =>
        mapPrunedVerification(
          "timestamped-confirmed",
          { kind: "timestamp", merkle: { match: true, root: expectedRoot }, status, details },
          "META-INF/TIMESTAMP.NZIP"
        );
      const expected: Record<string, [string, boolean]> = {
        pending: ["pending", false],
        upgradable: ["verified", true],
        confirmed: ["verified", true],
        "confirmed-offline": ["pending", false],
        unconfirmed: ["failed", false],
        "invalid-proof": ["failed", false],
        "incomplete-proof": ["error", false],
        "token-unverified": ["pending", false],
        "token-valid": ["verified", true],
        "token-invalid": ["failed", false],
        "merkle-mismatch": ["failed", false],
      };
      for (const [status, [state, onChain]] of Object.entries(expected)) {
        const mapped = run(status as VerifyArchiveResult["status"]);
        assert.equal(mapped.status, state, status);
        assert.equal(mapped.verifiedOnChain, onChain, status);
        assert.equal(mapped.merkleRoot, expectedRoot);
      }
      const confirmed = run("confirmed", {
        metadata: { network: "base-sepolia", transactionHash: "0xabc", blockNumber: 7, batchId: "b1", tokenId: 9 },
      });
      assert.equal(confirmed.network, "base-sepolia");
      assert.equal(confirmed.transactionHash, "0xabc");
      assert.equal(confirmed.blockNumber, 7);
      assert.equal(confirmed.batchId, "b1");
      assert.equal(confirmed.tokenId, "9");
    });

    it("upgrade_timestamped checks the sidecars of a pruned archive first", async () => {
      assertError(
        await executeUpgradeTimestamped({ input: pruned }, sandbox, limiter, config),
        /No Token Service timestamp found/
      );
      const confirmed = copyPruned("confirmed-ts.nzip");
      writeProofSidecars(confirmed, {
        add: [buildTimestampSidecar({ digest: expectedRoot, status: "confirmed", network: "base-sepolia", chainId: 84532 })],
      });
      assertError(
        await executeUpgradeTimestamped({ input: confirmed }, sandbox, limiter, config),
        /already confirmed/
      );
      // A pending timestamp needs the Token Service, which this empty connection store lacks.
      const pending = copyPruned("pending-ts.nzip");
      writeProofSidecars(pending, {
        add: [buildSubmitSidecar({ digest: expectedRoot, status: "pending", network: "base-sepolia", chainId: 84532 })],
      });
      assertError(await executeUpgradeTimestamped({ input: pending }, sandbox, limiter, config), /neozip-connect/);
    });

    it("mint with a pruned archive input validates before touching the chain", async () => {
      const mint = (args: Parameters<typeof executeMint>[0]) =>
        executeMint(args, deps.auth, limiter, config, config.network, sandbox);
      assertError(await mint({}), /merkleRoot .* is required/);
      assertError(await mint({ merkleRoot: expectedRoot, input: pruned }), /either merkleRoot or input/);
      assertError(await mint({ input: plainZip }), /supports pruned archives/);
      assertError(await mint({ input: pruned }), /No Token Service timestamp found/);

      const pending = copyPruned("mint-pending.nzip");
      writeProofSidecars(pending, {
        add: [buildSubmitSidecar({ digest: expectedRoot, status: "pending", network: "base-sepolia", chainId: 84532 })],
      });
      assertError(await mint({ input: pending }), /confirmed timestamp.*upgrade_timestamped/);

      const confirmed = copyPruned("mint-confirmed.nzip");
      writeProofSidecars(confirmed, {
        add: [buildTimestampSidecar({ digest: expectedRoot, status: "confirmed", network: "base-sepolia", chainId: 84532 })],
      });
      // Past the sidecar checks the wallet setup is required; no output is created without it.
      assertError(await mint({ input: confirmed }), /neozip-connect/);
      assert.equal(fs.existsSync(path.join(root, "mint-confirmed-nft.nzip")), false);
    });
  });

  describe("regular archives are unchanged", () => {
    it("plain ZIP: list/info/test/extract/read_entry/grep work and are not marked pruned", async () => {
      const listed = ok(await executeList({ input: plainZip }, sandbox, limiter, config));
      assert.doesNotMatch(listed, /pruned/i);
      const info = JSON.parse(ok(await executeInfo({ input: plainZip, options: { format: "json" } }, sandbox, limiter, config)));
      assert.equal(info.prune, undefined);
      assert.notEqual(info.archiveKind, "pruned");
      assert.match(ok(await executeTest({ input: plainZip }, sandbox, limiter, config)), /PASSED/);
      const dest = path.join(root, "plain-out");
      assert.match(ok(await executeExtract({ input: plainZip, output: dest }, sandbox, limiter, config)), /Extracted 2 files/);
      assert.equal(fs.readFileSync(path.join(dest, "notes.txt"), "utf8"), "regular zip payload with needle\n");
      assert.match(ok(await executeReadEntry({ input: plainZip, entryPath: "notes.txt" }, sandbox, limiter, config)), /needle/);
      assert.match(ok(await executeGrepEntries({ input: plainZip, pattern: "needle" }, sandbox, limiter, config)), /notes\.txt/);
    });

    it("NZIP from neozipkit and a .zipwiki are not treated as pruned", async () => {
      const src = path.join(root, "src.md");
      fs.writeFileSync(src, "# Notes\n\nHello pruned world.\n");
      const nzip = path.join(root, "regular.nzip");
      await new ZipkitNode().createZipFromFiles([src], nzip, {});
      const zipwiki = path.join(root, "wiki.zipwiki");
      await wiki.createPackage({ output: zipwiki, inputs: [src], title: "Notes" });
      for (const input of [nzip, zipwiki]) {
        const listed = ok(await executeList({ input }, sandbox, limiter, config));
        assert.doesNotMatch(listed, /pruned/i);
        assert.match(ok(await executeTest({ input }, sandbox, limiter, config)), /PASSED/);
        assert.equal(parse(await executePruneInfo({ input }, deps)).pruned, false);
      }
    });

    it("an invalid META-INF/PRUNE.NZIP does not switch to the pruned path", async () => {
      const fake = path.join(root, "fake-prune.zip");
      fs.writeFileSync(
        fake,
        zipFromPairs([
          ["META-INF/PRUNE.NZIP", "not a manifest"],
          ["notes.txt", "still a regular zip\n"],
        ])
      );
      const listed = ok(await executeList({ input: fake }, sandbox, limiter, config));
      assert.doesNotMatch(listed, /Archive kind: pruned/);
      assert.match(ok(await executeReadEntry({ input: fake, entryPath: "notes.txt" }, sandbox, limiter, config)), /regular zip/);
      assert.equal(parse(await executePruneInfo({ input: fake }, deps)).pruned, false);
    });

    it("prune entries without a META-INF/PRUNE.NZIP manifest are a clear error", async () => {
      const source = path.join(root, "with-manifest.nzip");
      ok(await executePruneCreate({ input: docs, output: source }, deps));
      const broken = path.join(root, "no-manifest.nzip");
      const bytes = fs.readFileSync(source);
      const name = Buffer.from("META-INF/PRUNE.NZIP");
      for (let at = bytes.indexOf(name); at >= 0; at = bytes.indexOf(name, at + 1)) {
        bytes.write("META-INF/OTHER.NZIP", at, "ascii");
      }
      fs.writeFileSync(broken, bytes);
      await assert.rejects(
        openArchive(broken, sandbox, limiter, config),
        /PRUNE\.NZIP is missing/
      );
      assertError(await executeList({ input: broken }, sandbox, limiter, config), /PRUNE\.NZIP is missing/);
    });
  });
});
