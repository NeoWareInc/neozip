/** NEOZIP_APPNOTE §1.2–§1.3, §3.2, §4.3–§4.5, §6, §7.1.1.2, §8.6 in neozip-wiki. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll as after, beforeAll as before, describe, it } from "vitest";
import { validateManifestBlocks } from "neozipkit/node";
import {
  buildCatalog,
  createPackage,
  fetchOrigin,
  guessMime,
  lookupOrigin,
  openPackage,
  queryContext,
  queryReadKind,
  readManifest,
  readOkf,
  readOkfIndex,
  readParsed,
  searchPackage,
  updatePackage,
  verifyPackage,
} from "../../../src/access/index.js";
import {
  buildNeoZipManifest,
  findOrphanParses,
  layoutFromManifest,
  loadPackageInventory,
  normalizeParserRecords,
  readZipEntryVerified,
  writeZipBuffer,
  type NeoZipAiPrimary,
  type ZipArchiveEntry,
} from "../../../src/archive/index.js";
import * as browser from "../../../src/browser/index.js";
import { resolveOkfResource } from "../../../src/core/frontmatter.js";
import { buildZipWikiOkfSources, OKF_PROFILES } from "../../../src/okf/index.js";

let dir: string;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "zw-appnote-"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

let serial = 0;
function zip(entries: Record<string, string | Buffer>, origin?: Record<string, ZipArchiveEntry["origin"]>): string {
  const path = join(dir, `p${serial++}.zipwiki`);
  writeFileSync(
    path,
    writeZipBuffer(
      Object.entries(entries).map(([name, data]) => ({
        name,
        data: Buffer.from(data as string),
        ...(origin?.[name] ? { origin: origin[name] } : {}),
      })),
    ),
  );
  return path;
}

function manifest(ai: Record<string, unknown>, profiles = ["ai-aware"]): string {
  return JSON.stringify({ format: "neozip", specVersion: "0.3.0", createdAt: "2026-01-01T00:00:00Z", profiles, ai });
}

const text = (pkg: string, name: string) => readZipEntryVerified(pkg, name).data.toString("utf8");
const card = (title: string, resource: string) =>
  `---\ntype: Contract\ntitle: ${title}\ndescription: ${title} card.\nsources:\n  - resource: ${resource}\n---\n`;
/** Parser stub: any PDF becomes this markdown. */
const parse = async () => ({ markdown: "# Lease\n\nWarehouse rent is due monthly.\n", parseEngine: "stub" });
const plugins = { parser: { name: "stub", accepts: (p: string) => p.endsWith(".pdf"), parse } };

function inputDir(files: Record<string, string>): string {
  const path = join(dir, `in${serial++}`);
  mkdirSync(path);
  for (const [name, data] of Object.entries(files)) writeFileSync(join(path, name), data);
  return path;
}

describe("a package that declares its own layout (§3.1, §4.3, §4.4)", () => {
  let pkg: string;
  before(() => {
    pkg = zip({
      "META-INF/manifest.json": manifest({
        root: "context",
        parsedDir: "text",
        okf: { present: true, root: "context/cards/", index: "context/cards/index.md", version: "0.2" },
        primaries: [
          { path: "lease.pdf", hasParsed: true, sourceIncluded: false },
          { path: "wiki/note.txt", mimeType: "text/plain", hasParsed: false },
        ],
      }),
      "context/text/lease.pdf.md": "# Lease\n\nThe warehouse tenant pays rent monthly.\n",
      "context/cards/index.md": "# Files\n\n* [Lease](lease.md) - Warehouse lease\n",
      "context/cards/lease.md": card("Warehouse Lease", "../text/lease.pdf.md"),
      "wiki/note.txt": "zebra crossing",
    });
  });

  it("opens, lists and reads through the declared paths", () => {
    const open = openPackage(pkg);
    assert.equal(open.okf.root, "context/cards/");
    assert.deepEqual(open.okf.concepts, ["context/cards/lease.md"]);
    assert.equal(readOkfIndex({ package: pkg }).path, "context/cards/index.md");
    assert.equal(readOkf({ package: pkg, stem: "lease" }).path, "context/cards/lease.md");
    assert.equal(readParsed({ package: pkg, name: "lease.pdf" }).path, "context/text/lease.pdf.md");
    // `wiki/` is ordinary content here.
    assert.equal(readParsed({ package: pkg, name: "wiki/note.txt" }).text, "zebra crossing");
    const row = buildCatalog(pkg).rows.find((r) => r.primary === "lease.pdf")!;
    assert.equal(row.okfPath, "context/cards/lease.md");
    assert.equal(row.parsedPath, "context/text/lease.pdf.md");
    assert.equal(verifyPackage(pkg).ok, true);
  });

  it("searches and answers from the declared paths, in Node and the browser", async () => {
    const hit = searchPackage({ package: pkg, query: "warehouse lease" }).hits[0]!;
    assert.equal(hit.path, "context/cards/lease.md");
    assert.ok(hit.readHints?.next.includes("read --parsed lease.pdf"));
    const context = queryContext({ package: pkg, query: "warehouse tenant rent" });
    assert.ok(context.passages.some((p) => p.path === "context/text/lease.pdf.md"));
    assert.equal(searchPackage({ package: pkg, query: "zebra" }).hits[0]!.path, "wiki/note.txt");

    const opened = await browser.openPackage(new Uint8Array(readFileSync(pkg)));
    assert.deepEqual(opened.parsed, ["context/text/lease.pdf.md"]);
    assert.deepEqual(opened.okf.concepts, ["context/cards/lease.md"]);
    assert.equal((await browser.searchPackage(opened, "warehouse lease"))[0]!.path, "context/cards/lease.md");
  });

  it("ignores unusable declared paths", () => {
    const layout = layoutFromManifest({ ai: { root: "../up", parsedDir: "/", okf: { root: "a//b" } } });
    assert.equal(layout.parsed, "wiki/parsed/");
    assert.equal(layout.okfRoot, "wiki/okf/");
  });
});

describe("AI root (§1.2)", () => {
  it("writes only registered roots, and wiki for the zipwiki profile", () => {
    const build = (aiRoot: string, profiles?: string[]) =>
      buildNeoZipManifest({ aiRoot, primaries: [], ...(profiles ? { profiles } : {}) });
    assert.throws(() => build("codex"), /AI root "codex" is not allowed/);
    assert.throws(() => build("context"), /use "wiki"/);
    assert.equal(build("context", ["ai-aware"]).ai?.root, "context");
  });

  it("reports a retired root as invalid but still reads the package", () => {
    const body = manifest({ root: "codex", primaries: [{ path: "a.pdf", hasParsed: true, sourceIncluded: false }] });
    assert.deepEqual(validateManifestBlocks(JSON.parse(body)), [
      'ai: ai.root must be one of "wiki", "ai", "context"',
    ]);
    const pkg = zip({ "META-INF/manifest.json": body, "codex/parsed/a.pdf.md": "old text" });
    assert.equal(readParsed({ package: pkg, name: "a.pdf" }).text, "old text");
  });

  it("verify fails a package with a second AI root, but not a folder of documents", () => {
    const base = { "a.txt": "a", "context/parsed/list.txt": "b" };
    const declared = manifest({ root: "wiki", primaries: [{ path: "a.txt" }, { path: "context/parsed/list.txt" }] });
    assert.equal(verifyPackage(zip({ "META-INF/manifest.json": declared, ...base })).ok, true);
    const mixed = verifyPackage(
      zip({ "META-INF/manifest.json": declared, ...base, "ai/okf/a.md": card("A", "../../a.txt") }),
    );
    assert.equal(mixed.ok, false);
    assert.deepEqual(mixed.mixedRoots, ["ai/okf/a.md"]);
  });
});

describe("manifest name (§1.3)", () => {
  const body = manifest({ root: "wiki", digest: "Folded.", primaries: [{ path: "a.txt" }] }, ["zipwiki"]);

  it("is found in any ASCII case and rewritten in canonical case", async () => {
    const pkg = zip({ "meta-inf/MANIFEST.JSON": body, "a.txt": "alpha" });
    assert.equal(openPackage(pkg).digest, "Folded.");
    assert.match(readManifest({ package: pkg }).text!, /Folded/);
    const add = join(inputDir({ "b.txt": "beta" }), "b.txt");
    await updatePackage({ package: pkg, add: [add], quiet: true });
    const names = [...loadPackageInventory(pkg).names].filter((n) => /manifest/i.test(n));
    assert.deepEqual(names, ["META-INF/manifest.json"]);
  });

  it("is rejected when two spellings are present", async () => {
    const pkg = zip({ "META-INF/manifest.json": body, "META-INF/MANIFEST.JSON": body, "a.txt": "alpha" });
    assert.throws(() => openPackage(pkg), /malformed archive/);
    assert.throws(() => verifyPackage(pkg), /malformed archive/);
    assert.throws(() => searchPackage({ package: pkg, query: "alpha" }), /malformed archive/);
  });
});

describe("pairing (§3.2, §5.2)", () => {
  it("reports orphan assets as well as orphan parses", () => {
    const names = ["wiki/parsed/a.pdf.md", "wiki/parsed/a.pdf.assets/f.png", "wiki/parsed/b.pdf.assets/f.png"];
    assert.deepEqual(findOrphanParses(names, "wiki", "parsed", new Set(["a.pdf"])), [names[2]]);
    assert.deepEqual(findOrphanParses(names).length, 3);
    // A document inside a folder named `x.assets` is not an asset of `x`.
    assert.deepEqual(findOrphanParses(["x.assets/a.pdf", "wiki/parsed/x.assets/a.pdf.md"]), []);
  });

  it("makes verify fail", () => {
    const pkg = zip({
      "META-INF/manifest.json": manifest({ root: "wiki", primaries: [] }),
      "wiki/parsed/gone.pdf.md": "x",
    });
    const result = verifyPackage(pkg);
    assert.equal(result.failed, 0);
    assert.equal(result.ok, false);
    assert.deepEqual(result.orphans, ["wiki/parsed/gone.pdf.md"]);
  });
});

describe("OKF sources (§6.3)", () => {
  it("never records a path on the build host", async () => {
    const input = inputDir({ "lease.pdf": "%PDF-1.4" });
    const out = join(dir, "omit.zipwiki");
    await createPackage({ output: out, inputs: [input], plugins });
    const md = text(out, "wiki/okf/lease.md");
    assert.ok(!md.includes(input), md);
    assert.match(md, /resource: "?\.\.\/\.\.\/lease\.pdf/);
    assert.match(md, /resource: "?\.\.\/parsed\/lease\.pdf\.md/);

    const cited = buildZipWikiOkfSources({
      originalName: "lease.pdf",
      parseAvailable: true,
      primaryInPackage: false,
      originUri: "https://example.com/lease.pdf",
      parsedDir: "text",
    }).map((s) => s.resource);
    assert.deepEqual(cited, ["https://example.com/lease.pdf", "../text/lease.pdf.md"]);
  });

  it("ignores absolute paths and URIs, including Windows drive paths", () => {
    for (const r of ["C:/Users/x/a.pdf", "C:\\Users\\x\\a.pdf", "/home/x/a.pdf", "file:///a.pdf", "urn:a:b"]) {
      assert.equal(resolveOkfResource("wiki/okf", r), null, r);
    }
    assert.equal(resolveOkfResource("wiki/okf", "../../a.pdf"), "a.pdf");
  });
});

describe("update (§6.1, §8.6)", () => {
  it("keeps the notice in the index and drops both proof profiles", async () => {
    const input = inputDir({ "a.txt": "alpha lease text", ".zipwiki-notice.md": "Drafts only." });
    const out = join(dir, "notice.zipwiki");
    await createPackage({ output: out, inputs: [input] });
    assert.match(text(out, "wiki/okf/index.md"), /Drafts only\./);

    const stamped = JSON.parse(text(out, "META-INF/manifest.json"));
    stamped.profiles = ["zipwiki", "tokenized", "timestamped"];
    const entries = Object.fromEntries(
      [...loadPackageInventory(out).names].map((n) => [n, readZipEntryVerified(out, n).data]),
    );
    const pkg = zip({
      ...entries,
      "META-INF/manifest.json": JSON.stringify(stamped),
      "META-INF/TIMESTAMP.NZIP": "{}",
    });
    const add = join(inputDir({ "b.txt": "beta" }), "b.txt");
    const result = await updatePackage({ package: pkg, add: [add], quiet: true, noAiOkf: true });
    assert.deepEqual(result.droppedSidecars, ["META-INF/TIMESTAMP.NZIP"]);
    assert.deepEqual(JSON.parse(text(pkg, "META-INF/manifest.json")).profiles, ["zipwiki"]);
    assert.equal(text(pkg, "wiki/okf/index.md").split("Drafts only.").length, 2);
  });
});

describe("manifest records (§3.2.2, §4.3.1, §4.5)", () => {
  it("lifts a uniform parser when text files are present", () => {
    const primaries: NeoZipAiPrimary[] = [
      { path: "a.pdf", hasParsed: true, parser: { engine: "liteparse" } },
      { path: "b.txt", hasParsed: false },
    ];
    assert.deepEqual(normalizeParserRecords(primaries), { engine: "liteparse" });
    assert.equal(primaries[0]!.parser, undefined);
  });

  it("does not search a binary file that has a text extension", () => {
    const pkg = zip({
      "META-INF/manifest.json": manifest({
        root: "wiki",
        primaries: [
          { path: "clip.ts", mimeType: "application/octet-stream" },
          { path: "code.ts", mimeType: "text/plain" },
        ],
      }),
      "clip.ts": "needle",
      "code.ts": "needle",
    });
    assert.deepEqual(searchPackage({ package: pkg, query: "needle" }).hits.map((h) => h.path), ["code.ts"]);
    const layout = layoutFromManifest(JSON.parse(text(pkg, "META-INF/manifest.json")));
    assert.equal(queryReadKind("clip.ts", layout), "binary");
  });

  it("names common binary types and the earnings profile", () => {
    assert.match(guessMime("a.xlsx"), /spreadsheetml/);
    assert.match(guessMime("a.pptx"), /presentationml/);
    assert.equal(guessMime("a.epub"), "application/epub+zip");
    assert.equal(guessMime("a.webp"), "image/webp");
    assert.ok((OKF_PROFILES as readonly string[]).includes("earnings"));
  });
});

describe("origin of a document with no parse (§7.1.1.2)", () => {
  it("is found on the document itself, with no invented parse path", () => {
    const pkg = zip(
      { "META-INF/manifest.json": manifest({ root: "wiki", primaries: [{ path: "a.txt" }] }), "a.txt": "a" },
      { "a.txt": { uri: "https://example.com/a.txt" } },
    );
    assert.equal(buildCatalog(pkg).rows[0]!.originUri, "https://example.com/a.txt");
    const found = lookupOrigin({ package: pkg, path: "a.txt" });
    assert.equal(found.originUri, "https://example.com/a.txt");
    assert.equal(found.parsedPath, undefined);
    assert.equal(openPackage(pkg).origins[0]!.parsedPath, undefined);
  });

  it("is reported as unverified when nothing was recorded to check it with", async () => {
    const source = join(inputDir({ "a.txt": "original" }), "a.txt");
    const pkg = zip(
      { "META-INF/manifest.json": manifest({ root: "wiki", primaries: [{ path: "a.txt" }] }), "a.txt": "a" },
      { "a.txt": { uri: `file://${source}` } },
    );
    const got = await fetchOrigin({ package: pkg, path: "a.txt", dest: join(dir, "fetched.txt") });
    assert.equal(got.verified, false);
    assert.equal(got.path, join(dir, "fetched.txt"));
  });
});
