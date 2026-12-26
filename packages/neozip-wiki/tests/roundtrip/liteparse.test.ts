import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  createPackage,
  liteParseAdapter,
  liteParseAvailable,
  listPackage,
  readEntry,
  readParsed,
  searchPackage,
  updatePackage,
  ingestHooksFromPlugins,
  verifyPackage,
  type WikiPlugins,
} from "../../src/index.js";

const INPUTS = resolve(__dirname, "../../examples/florida-laws/inputs");
const PDF = join(INPUTS, "laws/Ch_2025-103.pdf");
const PDFS = ["laws/Ch_2025-103.pdf", "laws/Ch_2025-117.pdf", "laws/Ch_2025-226.pdf"];
const UNINDEXED = ["data/chapters.dat", "images/Ch_2025-117-page1.png", "images/Ch_2025-226-page1.jpg"];
const silent = () => undefined;

type Primary = { path: string; mimeType: string; hasParsed: boolean; sourceIncluded?: boolean };

function primaries(pkg: string): Record<string, Primary> {
  const manifest = JSON.parse(readEntry({ package: pkg, path: "META-INF/manifest.json" }).text!) as {
    ai: { primaries: Primary[] };
  };
  return Object.fromEntries(manifest.ai.primaries.map((p) => [p.path, p]));
}

function lawHits(pkg: string): string[] {
  return searchPackage({ package: pkg, query: "automatic restrictions ammunition" })
    .hits.map((h) => h.path)
    .filter((p) => p.includes("Ch_2025-103"));
}

describe("Florida-Laws inputs without a PDF parser", () => {
  const dir = mkdtempSync(join(tmpdir(), "nw-fl-plain-"));
  const out = join(dir, "plain.zipwiki");
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("stores PDFs, images and unknown files as plain primaries", async () => {
    const result = await createPackage({ output: out, inputs: [INPUTS], log: silent });
    assert.deepEqual(result.warnings, []);
    assert.equal(result.okf.rules, 2);
    const names = listPackage({ package: out }).entries.map((e) => e.path);
    for (const file of [...PDFS, ...UNINDEXED]) {
      assert.ok(names.includes(file), file);
      assert.equal(names.includes(`wiki/parsed/${file}.md`), false, file);
    }
    const p = primaries(out);
    assert.equal(p["laws/Ch_2025-103.pdf"]!.mimeType, "application/pdf");
    assert.equal(p["images/Ch_2025-117-page1.png"]!.mimeType, "image/png");
    assert.equal(p["images/Ch_2025-226-page1.jpg"]!.mimeType, "image/jpeg");
    assert.equal(p["data/chapters.dat"]!.mimeType, "application/octet-stream");
    assert.equal(Object.values(p).some((x) => x.hasParsed), false);
    assert.equal(verifyPackage(out).ok, true);
  });

  it("keeps the originals byte-identical and out of search", () => {
    const stored = readEntry({ package: out, path: "laws/Ch_2025-103.pdf", asBinary: true });
    assert.equal(stored.encoding, "base64");
    assert.deepEqual(Buffer.from(stored.data!, "base64"), readFileSync(PDF));
    assert.deepEqual(lawHits(out), []);
    assert.deepEqual(searchPackage({ package: out, query: "bellwether" }).hits, []);
    assert.ok(
      searchPackage({ package: out, query: "septic conversion grant" }).hits.some(
        (h) => h.path.includes("utilities-briefing"),
      ),
    );
  });
});

const hasLiteParse = liteParseAvailable();
if (!hasLiteParse) {
  console.warn("liteparse.test.ts: skipping LiteParse tests: optional peer @llamaindex/liteparse is not installed");
}

describe.skipIf(!hasLiteParse)("Florida-Laws inputs with LiteParse", () => {
  const dir = mkdtempSync(join(tmpdir(), "nw-fl-lite-"));
  const out = join(dir, "parsed.zipwiki");
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("accepts only PDFs", () => {
    const parser = liteParseAdapter()!;
    assert.equal(parser.name, "liteparse");
    assert.equal(parser.accepts!(PDF), true);
    assert.equal(parser.accepts!(join(INPUTS, "images/Ch_2025-117-page1.png")), false);
    assert.equal(parser.accepts!(join(INPUTS, "data/chapters.dat")), false);
  });

  it("parses PDFs to searchable markdown and omits the originals", async () => {
    const plugins: WikiPlugins = { parser: liteParseAdapter()! };
    const result = await createPackage({ output: out, inputs: [INPUTS], plugins, log: silent });
    assert.deepEqual(result.warnings, []);
    assert.equal(result.okf.rules, 5);
    const names = listPackage({ package: out }).entries.map((e) => e.path);
    for (const pdf of PDFS) {
      assert.ok(names.includes(`wiki/parsed/${pdf}.md`), pdf);
      assert.equal(names.includes(pdf), false, pdf);
    }
    for (const file of UNINDEXED) assert.ok(names.includes(file), file);
    const p = primaries(out);
    assert.equal(p["laws/Ch_2025-117.pdf"]!.hasParsed, true);
    assert.equal(p["laws/Ch_2025-117.pdf"]!.sourceIncluded, false);
    assert.equal(p["images/Ch_2025-117-page1.png"]!.hasParsed, false);

    assert.ok(lawHits(out).length > 0);
    const parsed = readParsed({ package: out, name: "Ch_2025-117.pdf" });
    assert.match(parsed.text ?? "", /sewer collection systems/);
    assert.equal(verifyPackage(out).ok, true);
  });

  it("update parses an added PDF through the plug-in hooks", async () => {
    const base = join(dir, "base.zipwiki");
    await createPackage({ output: base, inputs: [join(INPUTS, "notes")], log: silent });
    const hooks = ingestHooksFromPlugins({ parser: liteParseAdapter()! });
    const result = await updatePackage({ package: base, add: [PDF], hooks, quiet: true });
    assert.deepEqual(result.warnings, []);
    const names = listPackage({ package: base }).entries.map((e) => e.path);
    assert.ok(names.includes("wiki/parsed/Ch_2025-103.pdf.md"));
    assert.ok(names.includes("wiki/okf/Ch_2025-103.md"));
    assert.ok(lawHits(base).length > 0);
  });
});
