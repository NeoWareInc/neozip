import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  FORBIDDEN_PACKAGE_PATHS,
  createPackage,
  extractEntries,
  fetchOrigin,
  listPackage,
  lookupOrigin,
  openPackage,
  queryContext,
  readEntry,
  readParsed,
  searchPackage,
  searchPhrase,
  updatePackage,
  verifyPackage,
  type WikiPlugins,
} from "../../src/index.js";
import {
  listZipEntriesFromBuffer,
  readZipEntryVerifiedFromBuffer,
  writeZipBuffer,
} from "../../src/archive/index.js";

const LEASE = [
  "# Warehouse Lease",
  "",
  "This commercial lease covers the warehouse at 100 Main Street.",
  "",
  "## Termination",
  "",
  "Either party may end the lease with sixty days written notice.",
  "",
].join("\n");
const NOTES = "Inspection notes: roof inspected in March; loading dock repaired.\n";
const PDF_BYTES = Buffer.from("%PDF-1.4\nInvoice 2041 for pallet racking.\n%%EOF\n");

const silent = () => {};

describe("createPackage round-trip", () => {
  const dir = mkdtempSync(join(tmpdir(), "nw-roundtrip-"));
  const inputs = join(dir, "inputs");
  const out = join(dir, "kb.zipwiki");

  beforeAll(async () => {
    mkdirSync(inputs, { recursive: true });
    writeFileSync(join(inputs, "lease.md"), LEASE);
    writeFileSync(join(inputs, "notes.txt"), NOTES);
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("creates a package from markdown and text", async () => {
    const result = await createPackage({ output: out, inputs: [inputs], title: "Warehouse", log: silent });
    assert.equal(result.package, out);
    assert.deepEqual([...result.documents].sort(), ["lease.md", "notes.txt"]);
    assert.equal(result.okf.rules, 2);
    assert.equal(result.okf.ai, 0);
    assert.ok(result.size > 0);
  });

  it("opens with OKF concepts and both primaries", () => {
    const open = openPackage(out);
    assert.equal(open.okf.present, true);
    assert.equal(open.primaryCount, 2);
    assert.ok(open.okf.concepts.length >= 2);
  });

  it("writes no forbidden paths", () => {
    const names = listPackage({ package: out }).entries.map((e) => e.path);
    for (const forbidden of FORBIDDEN_PACKAGE_PATHS) {
      assert.equal(names.includes(forbidden), false, forbidden);
    }
    assert.ok(names.includes("META-INF/manifest.json"));
    assert.ok(names.includes("wiki/okf/index.md"));
  });

  it("stores text primaries once, with no parse", () => {
    const names = listPackage({ package: out }).entries.map((e) => e.path);
    assert.ok(names.includes("lease.md"));
    assert.ok(names.includes("notes.txt"));
    assert.equal(names.some((n) => n.startsWith("wiki/parsed/")), false);
    const manifest = JSON.parse(readEntry({ package: out, path: "META-INF/manifest.json" }).text!) as {
      ai: { parsedCount: number; primaries: Array<{ path: string; hasParsed: boolean; mimeType: string }> };
    };
    assert.equal(manifest.ai.parsedCount, 0);
    assert.deepEqual(
      manifest.ai.primaries.map((p) => [p.path, p.hasParsed, p.mimeType]),
      [
        ["lease.md", false, "text/markdown"],
        ["notes.txt", false, "text/plain"],
      ],
    );
    const card = readEntry({ package: out, path: "wiki/okf/lease.md" }).text!;
    assert.ok(card.includes("../../lease.md"));
    assert.equal(card.includes("parsed/"), false);
  });

  it("search falls back to text primaries and hints read --entry", () => {
    const search = searchPackage({ package: out, query: "loading dock", in: "parsed" });
    const hit = search.hits.find((h) => h.path === "notes.txt");
    assert.equal(hit?.kind, "text");
    assert.deepEqual(hit?.readHints?.next, ["read --entry notes.txt"]);
  });

  it("searches, queries and finds phrases", () => {
    const search = searchPackage({ package: out, query: "termination notice" });
    assert.ok(search.hits.length > 0);
    assert.ok(search.hits.some((h) => h.path.includes("lease")));

    const query = queryContext({ package: out, query: "lease termination" });
    assert.ok(query.hits.length > 0);
    assert.ok(query.passages.some((p) => p.text.includes("sixty days")));

    assert.ok(searchPhrase(out, "sixty days").length > 0);
  });

  it("reads text primaries back verbatim (read --parsed falls back to the primary)", () => {
    const parsed = readParsed({ package: out, name: "lease.md" });
    assert.equal(parsed.path, "lease.md");
    assert.equal(parsed.text, LEASE);
    const primary = readEntry({ package: out, path: "notes.txt" });
    assert.equal(primary.text, NOTES);
  });

  it("extracts primaries byte-identical to the inputs", () => {
    const dest = join(dir, "extract");
    const result = extractEntries({ package: out, paths: ["lease.md", "notes.txt"], dest });
    assert.equal(result.extracted.length, 2);
    for (const file of result.extracted) {
      assert.deepEqual(readFileSync(file.path), readFileSync(join(inputs, file.entry)));
    }
  });

  it("verifies every entry", () => {
    const verify = verifyPackage(out);
    assert.equal(verify.ok, true);
    assert.equal(verify.failed, 0);
    assert.equal(verify.checked, verify.entries.length);
    assert.deepEqual(verify.forbidden, []);
  });

  it("adds a document with update and keeps the package clean", async () => {
    const extra = join(dir, "addendum.md");
    writeFileSync(extra, "# Addendum\n\nRent rises to 4200 per month in year two.\n");
    await updatePackage({ package: out, add: [extra], quiet: true });
    const search = searchPackage({ package: out, query: "rent addendum" });
    assert.ok(search.hits.some((h) => h.path.includes("addendum")));
    assert.equal(verifyPackage(out).ok, true);
  });
});

describe("createPackage with a parser plug-in", () => {
  const dir = mkdtempSync(join(tmpdir(), "nw-parser-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("parses PDFs through the plug-in and omits the original", async () => {
    const pdf = join(dir, "invoice.pdf");
    writeFileSync(pdf, PDF_BYTES);
    const calls: string[] = [];
    const plugins: WikiPlugins = {
      parser: {
        name: "test-parser",
        accepts: (abs) => abs.endsWith(".pdf"),
        parse: async (abs) => {
          calls.push(abs);
          return { markdown: "# Invoice 2041\n\nPallet racking, 12 bays.\n", parseEngine: "test-parser" };
        },
      },
    };
    const out = join(dir, "invoices.zipwiki");
    const result = await createPackage({ output: out, inputs: [pdf], plugins, log: silent });
    assert.deepEqual(calls, [pdf]);
    assert.deepEqual(result.documents, ["invoice.pdf"]);

    const names = listPackage({ package: out }).entries.map((e) => e.path);
    assert.ok(names.includes("wiki/parsed/invoice.pdf.md"));
    assert.equal(names.includes("invoice.pdf"), false);
    const search = searchPackage({ package: out, query: "pallet racking" });
    assert.ok(search.hits.length > 0);
  });

  it("stores a PDF as a plain primary when no parser is configured", async () => {
    const pdf = join(dir, "raw.pdf");
    writeFileSync(pdf, PDF_BYTES);
    const out = join(dir, "raw.zipwiki");
    const result = await createPackage({ output: out, inputs: [pdf], log: silent });
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(result.okf, { ai: 0, rules: 0, skipped: 0 });
    const names = listPackage({ package: out }).entries.map((e) => e.path);
    assert.ok(names.includes("raw.pdf"));
    assert.equal(names.some((n) => n.startsWith("wiki/")), false);
    assert.equal(verifyPackage(out).ok, true);
  });

  it("warns when the parser accepts a file and fails", async () => {
    const pdf = join(dir, "broken.pdf");
    writeFileSync(pdf, PDF_BYTES);
    const plugins: WikiPlugins = {
      parser: {
        name: "test-parser",
        parse: async () => {
          throw new Error("damaged xref");
        },
      },
    };
    const out = join(dir, "broken.zipwiki");
    const result = await createPackage({ output: out, inputs: [pdf], plugins, log: silent });
    assert.deepEqual(result.warnings, ["broken.pdf: stored without extract (damaged xref)"]);
    const names = listPackage({ package: out }).entries.map((e) => e.path);
    assert.ok(names.includes("broken.pdf"));
    assert.equal(names.some((n) => n.startsWith("wiki/okf/")), false);
  });

  it("never sends text files to the parser", async () => {
    const md = join(dir, "readme.md");
    writeFileSync(md, "# Readme\n\nPlain markdown.\n");
    const calls: string[] = [];
    const plugins: WikiPlugins = {
      parser: {
        name: "test-parser",
        parse: async (abs) => {
          calls.push(abs);
          return { markdown: "# parsed\n" };
        },
      },
    };
    const out = join(dir, "text-only.zipwiki");
    await createPackage({ output: out, inputs: [md], plugins, log: silent });
    assert.deepEqual(calls, []);
    const names = listPackage({ package: out }).entries.map((e) => e.path);
    assert.ok(names.includes("readme.md"));
    assert.equal(names.includes("wiki/parsed/readme.md.md"), false);
  });
});

describe("createPackage with any kind of file", () => {
  const dir = mkdtempSync(join(tmpdir(), "nw-anyfile-"));
  const inputs = join(dir, "inputs");
  const out = join(dir, "mixed.zipwiki");
  const BLOB = Buffer.from([0x89, 0x00, 0x01, 0x02, 0xff, 0xfe, 0x00, 0x10]);

  beforeAll(() => {
    mkdirSync(inputs, { recursive: true });
    writeFileSync(join(inputs, "config.json"), '{"warehouse": "Dock seven", "bays": 12}\n');
    writeFileSync(join(inputs, "CHANGES"), "Version two adds the mezzanine level.\n");
    writeFileSync(join(inputs, "readings.dat"), "sensor humidity forty two percent\n");
    writeFileSync(join(inputs, "blob.bin"), BLOB);
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("stores every file; unknown types get no card and no warning", async () => {
    const result = await createPackage({ output: out, inputs: [inputs], log: silent });
    assert.deepEqual(result.documents, ["CHANGES", "blob.bin", "config.json", "readings.dat"]);
    assert.deepEqual(result.warnings, []);
    assert.equal(result.okf.rules, 1);
    const names = listPackage({ package: out }).entries.map((e) => e.path);
    for (const doc of result.documents) assert.ok(names.includes(doc), doc);
    assert.equal(names.some((n) => n.startsWith("wiki/parsed/")), false);
    const cards = names.filter((n) => n.startsWith("wiki/okf/") && !n.endsWith("index.md") && !n.includes("/topics/"));
    assert.deepEqual(cards, ["wiki/okf/config.md"]);
    assert.equal(verifyPackage(out).ok, true);
  });

  it("lists unknown types in the manifest but searches only known text", () => {
    const manifest = JSON.parse(readEntry({ package: out, path: "META-INF/manifest.json" }).text!) as {
      ai: { primaries: Array<{ path: string; mimeType: string; hasParsed: boolean }> };
    };
    const mime = Object.fromEntries(manifest.ai.primaries.map((p) => [p.path, p.mimeType]));
    assert.deepEqual(mime, {
      CHANGES: "application/octet-stream",
      "blob.bin": "application/octet-stream",
      "config.json": "application/json",
      "readings.dat": "application/octet-stream",
    });
    assert.equal(manifest.ai.primaries.some((p) => p.hasParsed), false);
    const json = searchPackage({ package: out, query: "dock seven", in: "parsed" });
    assert.ok(json.hits.some((h) => h.path === "config.json" && h.kind === "text"));
    for (const query of ["mezzanine", "humidity"]) {
      assert.deepEqual(searchPackage({ package: out, query }).hits, [], query);
    }
    assert.deepEqual(searchPhrase(out, "humidity forty two"), []);
  });

  it("update adds an unknown file as a plain primary", async () => {
    const extra = join(dir, "more.bin");
    writeFileSync(extra, BLOB);
    const result = await updatePackage({ package: out, add: [extra], quiet: true });
    assert.deepEqual(result.warnings, []);
    const names = listPackage({ package: out }).entries.map((e) => e.path);
    assert.ok(names.includes("more.bin"));
    assert.equal(names.includes("wiki/parsed/more.bin.md"), false);
    assert.equal(names.includes("wiki/okf/more.md"), false);
    assert.equal(verifyPackage(out).ok, true);
  });
});

describe("packages written before text primaries", () => {
  const dir = mkdtempSync(join(tmpdir(), "nw-legacy-text-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("search uses the old parse and does not repeat the primary", () => {
    const out = join(dir, "legacy.zipwiki");
    const text = "Legacy text about the boiler service interval.\n";
    writeFileSync(
      out,
      writeZipBuffer([
        {
          name: "META-INF/manifest.json",
          data: Buffer.from(
            JSON.stringify({
              format: "neozip",
              specVersion: "0.2.0",
              ai: { root: "wiki", primaries: [{ path: "old.txt", hasParsed: true }] },
            }),
          ),
        },
        { name: "wiki/parsed/old.txt.md", data: Buffer.from(text) },
        { name: "old.txt", data: Buffer.from(text) },
      ]),
    );
    const search = searchPackage({ package: out, query: "boiler service", in: "parsed" });
    assert.deepEqual(
      search.hits.map((h) => [h.kind, h.path]),
      [["parsed", "wiki/parsed/old.txt.md"]],
    );
  });
});

describe("forbidden paths", () => {
  const dir = mkdtempSync(join(tmpdir(), "nw-forbidden-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("reports forbidden paths in verify and removes them on update", async () => {
    const src = join(dir, "doc.md");
    writeFileSync(src, "# Doc\n\nHello forbidden world.\n");
    const out = join(dir, "kb.zipwiki");
    await createPackage({ output: out, inputs: [src], log: silent });

    const zip = readFileSync(out);
    const entries = listZipEntriesFromBuffer(zip).map((e) => ({
      name: e.name,
      data: readZipEntryVerifiedFromBuffer(zip, e.name).data,
    }));
    entries.push({ name: "wiki/search.json", data: Buffer.from("{}") });
    entries.push({ name: "wiki/okf/log.md", data: Buffer.from("# log\n") });
    const dirty = join(dir, "dirty.zipwiki");
    writeFileSync(dirty, writeZipBuffer(entries));

    const before = verifyPackage(dirty);
    assert.deepEqual([...before.forbidden].sort(), ["wiki/okf/log.md", "wiki/search.json"]);

    const extra = join(dir, "more.md");
    writeFileSync(extra, "# More\n\nSecond document.\n");
    await updatePackage({ package: dirty, add: [extra], quiet: true });
    const names = listPackage({ package: dirty }).entries.map((e) => e.path);
    assert.equal(names.includes("wiki/search.json"), false);
    assert.equal(names.includes("wiki/okf/log.md"), false);
    assert.deepEqual(verifyPackage(dirty).forbidden, []);
  });
});

describe("extract path safety", () => {
  const dir = mkdtempSync(join(tmpdir(), "nw-traversal-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("refuses entries that escape the extract root", () => {
    const evil = join(dir, "evil.zipwiki");
    writeFileSync(
      evil,
      writeZipBuffer([
        { name: "META-INF/manifest.json", data: Buffer.from('{"format":"neozip","ai":{"root":"wiki","primaries":[]}}') },
        { name: "../escaped.txt", data: Buffer.from("nope") },
      ]),
    );
    const dest = join(dir, "out");
    assert.throws(() => extractEntries({ package: evil, dest }));
    assert.equal(existsSync(join(dir, "escaped.txt")), false);
  });
});

describe("origin (Extra Field 0x014F)", () => {
  const dir = mkdtempSync(join(tmpdir(), "nw-origin-"));
  let server: Server;
  let base = "";

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/docs/invoice.pdf") {
        res.writeHead(200, { "content-type": "application/pdf" });
        res.end(PDF_BYTES);
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  });

  it("records the origin, then fetches and verifies the original", async () => {
    const pdf = join(dir, "invoice.pdf");
    writeFileSync(pdf, PDF_BYTES);
    const out = join(dir, "kb.zipwiki");
    await createPackage({
      output: out,
      inputs: [pdf],
      parsed: { [pdf]: "# Invoice\n\nPallet racking.\n" },
      originUrlTemplate: `${base}/docs/{name}.pdf`,
      log: silent,
    });

    const loc = lookupOrigin({ package: out, name: "invoice.pdf" });
    assert.equal(loc.originUri, `${base}/docs/invoice.pdf`);
    assert.equal(loc.originSize, PDF_BYTES.length);

    const fetched = await fetchOrigin({ package: out, name: "invoice.pdf", dest: join(dir, "originals") });
    assert.equal(fetched.verified, true);
    assert.equal(fetched.bytes, PDF_BYTES.length);
    assert.deepEqual(readFileSync(fetched.path!), PDF_BYTES);
  });
});
