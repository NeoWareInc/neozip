import assert from "node:assert/strict";
import * as fs from "fs";
import * as path from "path";
import {
  computeArchiveMerkleRoot,
  matchMerkleRoot,
  contentDigest,
  isMetaInfPath,
} from "neozipkit";
import { makeTempDir, removeDir } from "neozip-test-kit";
import { ZipkitNode } from "../neozipkit-node.js";
import { closeArchive } from "./open-archive.js";
import { computeMerkleRoot, matchDeclaredMerkleRoot } from "./merkle.js";
import { isMetadataEntryPath, findTokenMetadataEntry } from "./metadata-paths.js";


describe("APPNOTE merkle v1", () => {
  let tmpDir: string;
  let archivePath: string;
  let aContent: Buffer;
  let bContent: Buffer;

  beforeAll(async () => {
    tmpDir = fs.realpathSync(makeTempDir("neozip-mcp-merkle-"));
    const aPath = path.join(tmpDir, "a.txt");
    const bPath = path.join(tmpDir, "b.txt");
    aContent = Buffer.from("hello merkle v1\n");
    bContent = Buffer.from("second file\n");
    await fs.promises.writeFile(aPath, aContent);
    await fs.promises.writeFile(bPath, bContent);
    archivePath = path.join(tmpDir, "content.nzip");

    const zip = new ZipkitNode();
    await zip.createZipFromFiles([aPath, bPath], archivePath, {
      level: 6,
      useZstd: false,
      useSHA256: true,
    });
  });

  afterAll(() => {
    if (tmpDir) removeDir(tmpDir);
  });

  it("v1 and v0 roots differ; matchMerkleRoot prefers v1 then v0", () => {
    const entries = [
      {
        path: "b.txt",
        content: bContent,
        contentSha256: contentDigest(bContent).toString("hex"),
      },
      {
        path: "a.txt",
        content: aContent,
        contentSha256: contentDigest(aContent).toString("hex"),
      },
    ];
    const v1 = computeArchiveMerkleRoot(entries, "v1");
    const v0 = computeArchiveMerkleRoot(entries, "v0");
    assert.ok(v1 && v0);
    assert.notEqual(v1, v0);
    const m1 = matchMerkleRoot(entries, v1!);
    const m0 = matchMerkleRoot(entries, v0!);
    assert.equal(m1?.algorithm, "v1");
    assert.equal(m1?.security, "high");
    assert.equal(m0?.algorithm, "v0");
    assert.equal(m0?.security, "legacy");
  });

  it("isMetaInfPath excludes META-INF/** case-insensitively", () => {
    assert.equal(isMetaInfPath("META-INF/TOKEN.NZIP"), true);
    assert.equal(isMetaInfPath("meta-inf/timestamp.nzip"), true);
    assert.equal(isMetadataEntryPath("Meta-Inf/ACCESS.NZIP"), true);
    assert.equal(isMetadataEntryPath("payload.txt"), false);
  });

  it("findTokenMetadataEntry is ASCII case-insensitive", () => {
    const found = findTokenMetadataEntry([
      { filename: "readme.txt" },
      { fileName: "meta-inf/token.nzip" },
    ]);
    assert.ok(found);
    assert.match(found.fileName || found.filename, /token\.nzip/i);
    assert.equal(findTokenMetadataEntry([{ filename: "a.txt" }]), undefined);
  });

  it("computeMerkleRoot uses getMerkleRootAsync v1 and self-matches", async () => {
    const zip = new ZipkitNode();
    await zip.loadZipFile(archivePath);
    try {
      const root = await computeMerkleRoot(zip);
      assert.ok(root);
      assert.match(root!, /^[0-9a-f]{64}$/i);
      const match = await matchDeclaredMerkleRoot(zip, root!);
      assert.ok(match);
      assert.equal(match!.algorithm, "v1");
      assert.equal(match!.security, "high");
    } finally {
      await closeArchive(zip);
    }
  });
});
