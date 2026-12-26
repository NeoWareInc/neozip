import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildZipBufferSync } from "neozipkit/node";
import {
  NO_EXTRACT_REASON,
  integritySummary,
  openPackage,
  originLink,
  queryPackage,
  readPackageFollow,
  searchPackage,
  searchPackagePhrase,
  testArchiveIntegrity,
} from "../../src/browser/index.js";
import { GOLDEN_FIXTURES_DIR } from "../helpers/fixtures-generate.js";

function fixtureBytes(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(GOLDEN_FIXTURES_DIR, name)));
}

const openFixture = (name = "minimal.zipwiki") => openPackage(fixtureBytes(name), { filename: name });

describe("minimal.zipwiki in the browser entry", () => {
  it("lists entries and manifest primaries", async () => {
    const pkg = await openFixture();
    assert.equal(pkg.entryCount, 3);
    assert.equal(pkg.primaries.length, 2);
    assert.deepEqual(pkg.parsed, []);
    assert.deepEqual(pkg.methods, ["Stored", "Zstd"]);
  });

  it("searchPackage ranks the text primary (no parse)", async () => {
    const pkg = await openFixture();
    const hits = await searchPackage(pkg, "golden fixture primary");
    assert.ok(hits.length > 0);
    assert.equal(hits[0]!.path, "doc.txt");
    assert.equal(hits[0]!.kind, "text");
    assert.deepEqual(hits[0]!.readHints?.next, ["read --entry doc.txt"]);
  });

  it("queryPackage finds text-primary evidence", async () => {
    const pkg = await openFixture();
    const found = await queryPackage(pkg, "golden fixture primary");
    assert.ok(found.hits.length > 0);
    assert.equal(found.hits[0]!.kind, "text");
    assert.equal(found.hits[0]!.path, "doc.txt");
    assert.ok(found.excerpts.length > 0);
    assert.equal(found.skipped.length, 0);
  });

  it("queryPackage returns an empty structure for an empty query", async () => {
    const pkg = await openFixture();
    const found = await queryPackage(pkg, "   ");
    assert.deepEqual(found.hits, []);
    assert.deepEqual(found.excerpts, []);
  });

  it("searchPackagePhrase and readPackageFollow read stored text", async () => {
    const pkg = await openFixture();
    const hits = await searchPackagePhrase(pkg, "golden fixture primary text");
    assert.ok(hits.some((h) => h.path === "doc.txt"));
    const loaded = await readPackageFollow(pkg, "doc.txt", 0);
    assert.ok(!("error" in loaded));
    const pdf = await readPackageFollow(pkg, "sample.pdf", 0);
    assert.deepEqual(pdf, { error: NO_EXTRACT_REASON });
  });

  it("testArchiveIntegrity passes every file", async () => {
    const pkg = await openFixture();
    const seen: string[] = [];
    const lines = await testArchiveIntegrity(pkg, (l) => seen.push(l.name));
    assert.equal(lines.length, 3);
    assert.ok(lines.every((l) => l.ok));
    assert.equal(seen.length, 3);
    assert.equal(integritySummary(lines), "No errors detected in 3 files.");
  });

  it("testArchiveIntegrity flags a corrupted payload", async () => {
    const bytes = fixtureBytes("minimal.zipwiki");
    const name = new TextEncoder().encode("sample.pdf");
    let at = -1;
    for (let i = 0; i < bytes.length - name.length; i++) {
      if (name.every((b, j) => bytes[i + j] === b)) {
        at = i;
        break;
      }
    }
    assert.ok(at > 0);
    // sample.pdf is stored: its payload starts right after the local header name.
    bytes[at + name.length + 2] ^= 0xff;
    const pkg = await openPackage(bytes, { filename: "bad.zipwiki" });
    const lines = await testArchiveIntegrity(pkg);
    const bad = lines.find((l) => l.name === "sample.pdf");
    assert.equal(bad?.ok, false);
    assert.notEqual(integritySummary(lines), "No errors detected in 3 files.");
  });
});

describe("a file that does not match its SHA-256", () => {
  it("readPackageFollow names the failed check", async () => {
    const bytes = new Uint8Array(
      buildZipBufferSync([
        { name: "META-INF/manifest.json", data: Buffer.from("{}"), method: 0 },
        { name: "doc.txt", data: Buffer.from("stored text\n"), method: 0, useSHA256: true },
      ]),
    );
    bytes[Buffer.from(bytes).indexOf("stored text")] ^= 0x01;
    const pkg = await openPackage(bytes, { filename: "bad.zipwiki" });
    assert.deepEqual(await readPackageFollow(pkg, "doc.txt", 0), {
      error: "SHA-256 mismatch: doc.txt",
    });
  });
});

describe("with-origin.zipwiki in the browser entry", () => {
  it("surfaces Extra Field 0x014F origins", async () => {
    const pkg = await openFixture("with-origin.zipwiki");
    const pdf = pkg.primaries.find((p) => p.path === "sample.pdf");
    assert.equal(pdf?.originUri, "https://example.com/files/sample.pdf");
    assert.equal(pdf?.originCrc32, "03b786f2");
    assert.equal(originLink(pkg.entries, "wiki/parsed/sample.pdf.md"), "https://example.com/files/sample.pdf");
  });
});
