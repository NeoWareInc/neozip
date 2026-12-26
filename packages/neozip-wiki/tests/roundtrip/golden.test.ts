import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ZipkitNode } from "neozipkit/node";
import {
  listPackage,
  lookupOrigin,
  openPackage,
  readEntry,
  searchPackage,
  verifyPackage,
} from "../../src/index.js";
import {
  GOLDEN_FIXTURE_NAMES,
  GOLDEN_FIXTURES_DIR,
  buildGoldenFixtures,
} from "../helpers/fixtures-generate.js";

const fixture = (name: string) => join(GOLDEN_FIXTURES_DIR, name);
const DOC_LINE = "ZipWiki golden fixture primary text.";

describe("golden fixtures", () => {
  it("regenerate byte-identical to the checked-in files", () => {
    const built = buildGoldenFixtures();
    for (const name of GOLDEN_FIXTURE_NAMES) {
      assert.deepEqual(built[name], readFileSync(fixture(name)), name);
    }
  });

  it.each(GOLDEN_FIXTURE_NAMES)("%s verifies and opens", (name) => {
    const verify = verifyPackage(fixture(name));
    assert.equal(verify.ok, true);
    assert.equal(verify.failed, 0);
    assert.deepEqual(verify.forbidden, []);
    assert.equal(openPackage(fixture(name)).primaryCount, 2);
  });

  it("minimal: stored PDF, zstd text primary searched without a parse", () => {
    const entries = listPackage({ package: fixture("minimal.zipwiki") }).entries;
    assert.deepEqual(
      entries.map((e) => [e.path, e.method]),
      [
        ["META-INF/manifest.json", 93],
        ["doc.txt", 93],
        ["sample.pdf", 0],
      ],
    );
    const search = searchPackage({ package: fixture("minimal.zipwiki"), query: "golden fixture" });
    assert.ok(search.hits.some((h) => h.path === "doc.txt" && h.kind === "text"));
    const doc = readEntry({ package: fixture("minimal.zipwiki"), path: "doc.txt" });
    assert.equal(doc.text, `${DOC_LINE}\n`.repeat(12));
  });

  it("with-origin: Extra Field 0x014F on the PDF parse and the text primary", () => {
    const pdf = lookupOrigin({ package: fixture("with-origin.zipwiki"), name: "sample.pdf" });
    assert.equal(pdf.originUri, "https://example.com/files/sample.pdf");
    assert.equal(pdf.originCrc32, "03b786f2");
    assert.equal(pdf.originSize, 15);
    assert.equal(pdf.originMtimeUtc, "2026-01-15T12:00:00Z");
    const doc = lookupOrigin({ package: fixture("with-origin.zipwiki"), name: "doc.txt" });
    assert.equal(doc.primaryPath, "doc.txt");
    assert.equal(doc.originUri, "https://example.com/files/doc.txt");
    assert.equal(doc.originSize, 444);
  });

  it("omit-original: the PDF lives only as origin metadata", () => {
    const names = listPackage({ package: fixture("omit-original.zipwiki") }).entries.map((e) => e.path);
    assert.equal(names.includes("sample.pdf"), false);
    const open = openPackage(fixture("omit-original.zipwiki"));
    assert.deepEqual(
      open.origins.map((o) => o.primaryPath),
      ["sample.pdf"],
    );
  });

  it.each(GOLDEN_FIXTURE_NAMES)("%s extracts through stock NeoZipKit", async (name) => {
    const kit = new ZipkitNode();
    const entries = await kit.loadZipFile(fixture(name));
    assert.ok(entries.length >= 3);
    for (const entry of entries) {
      await kit.testEntry(entry);
    }
    const doc = entries.find((e) => e.filename === "doc.txt");
    assert.ok(doc);
    const data = await kit.extractToBuffer(doc);
    assert.equal(data.toString("utf8"), `${DOC_LINE}\n`.repeat(12));
  });
});
