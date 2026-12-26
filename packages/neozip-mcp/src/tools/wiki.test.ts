import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { ZipkitNode } from "../neozipkit-node.js";
import { PathSandbox } from "../security/sandbox.js";
import { ResourceLimiter } from "../security/resource-limiter.js";
import { isolateNeozipEnv, fixture, testConfig, type IsolatedEnv } from "neozip-test-kit";
import type { NeoZipMcpConfig, ToolResult } from "../types/index.js";
import {
  clampLimit,
  clampMaxBytes,
  formatWikiError,
  isZipWikiManifest,
  wiki,
} from "../wiki/adapter.js";
import { executeList } from "./list.js";
import {
  executeWikiExtract,
  executeWikiOpen,
  executeWikiOrigin,
  executeWikiQuery,
  executeWikiRead,
  executeWikiSearch,
  executeWikiVerify,
} from "./wiki.js";

const WITH_ORIGIN_FIXTURE = fixture("zipwiki/with-origin.zipwiki");
/** Original bytes recorded in with-origin.zipwiki's Extra Field 0x014F. */
const SAMPLE_PDF = Buffer.from("%PDF-1.4\n%%EOF\n", "latin1");

function text(result: ToolResult): string {
  return result.content[0].text;
}

function parse(result: ToolResult): any {
  const t = text(result);
  assert.ok(!t.startsWith("Error:"), t);
  return JSON.parse(t);
}

function assertError(result: ToolResult, pattern: RegExp): void {
  const t = text(result);
  assert.ok(t.startsWith("Error:"), `expected error, got: ${t.slice(0, 200)}`);
  assert.match(t, pattern);
}


let env: IsolatedEnv;

beforeAll(() => {
  env = isolateNeozipEnv();
});

afterAll(() => {
  env.restore();
});

describe("wiki adapter helpers", () => {
  it("clamps maxBytes to maxReadChars", () => {
    const config = testConfig<NeoZipMcpConfig>("mcp", { maxReadChars: 1000 });
    assert.equal(clampMaxBytes(undefined, config), 1000);
    assert.equal(clampMaxBytes(50, config), 50);
    assert.equal(clampMaxBytes(5000, config), 1000);
    assert.equal(clampMaxBytes(-1, config), 1000);
  });

  it("clamps search limits", () => {
    assert.equal(clampLimit(undefined), undefined);
    assert.equal(clampLimit(0), 1);
    assert.equal(clampLimit(500), 50);
  });

  it("identifies ZipWiki only by the manifest zipwiki profile", () => {
    assert.equal(isZipWikiManifest({ format: "neozip", profiles: ["zipwiki"] }), true);
    assert.equal(isZipWikiManifest({ format: "neozip", profiles: ["integrity", "zipwiki"] }), true);
    assert.equal(isZipWikiManifest({ format: "neozip", profiles: ["integrity"] }), false);
    assert.equal(isZipWikiManifest({ format: "neozip" }), false);
    assert.equal(isZipWikiManifest({ format: "other", profiles: ["zipwiki"] }), false);
    assert.equal(isZipWikiManifest(undefined), false);
  });

  it("labels AccessError codes", () => {
    assert.equal(
      formatWikiError(Object.assign(new Error("bad crc"), { code: "integrity_failed" })),
      "Integrity check failed [integrity_failed]: bad crc"
    );
    assert.equal(formatWikiError(new Error("plain")), "plain");
  });
});

describe("wiki_* tools", () => {
  let root: string;
  let outside: string;
  let energy: string;
  let origin: string;
  let deps: { sandbox: PathSandbox; resourceLimiter: ResourceLimiter; config: NeoZipMcpConfig };

  beforeAll(async () => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "neozip-mcp-wiki-")));
    outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "neozip-mcp-wiki-out-")));
    const src = path.join(root, "src");
    fs.mkdirSync(src);
    fs.writeFileSync(
      path.join(src, "solar.md"),
      "# Solar Power\n\nPhotovoltaic panels convert sunlight into electricity. Inverters change DC to AC.\n"
    );
    fs.writeFileSync(
      path.join(src, "wind.md"),
      "# Wind Turbines\n\nTurbine blades capture kinetic energy from wind. Offshore farms produce steady power.\n"
    );
    energy = path.join(root, "wiki.zipwiki");
    await wiki.createPackage({
      output: energy,
      inputs: [path.join(src, "solar.md"), path.join(src, "wind.md")],
      title: "Energy",
    });
    origin = path.join(root, "with-origin.zipwiki");
    fs.copyFileSync(WITH_ORIGIN_FIXTURE, origin);
    deps = {
      sandbox: new PathSandbox([root]),
      resourceLimiter: new ResourceLimiter(50 * 1024 * 1024, 10_000, 60),
      config: testConfig<NeoZipMcpConfig>("mcp", { sandboxPaths: [root] }),
    };
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });

  it("wiki_open defaults to wiki.zipwiki in a sandbox root", async () => {
    const result = parse(await executeWikiOpen({}, deps));
    assert.equal(result.package, energy);
    assert.equal(result.okf.present, true);
    assert.ok(result.okf.conceptCount >= 2);
  });

  it("wiki_open text format renders the catalog", async () => {
    const t = text(await executeWikiOpen({ package: energy, format: "text" }, deps));
    assert.ok(!t.startsWith("Error:"), t);
    assert.match(t, /solar/i);
  });

  it("wiki_search returns OKF hits with read hints", async () => {
    const result = parse(await executeWikiSearch({ package: energy, query: "inverters" }, deps));
    assert.ok(result.hits.length >= 1);
    assert.equal(result.hits[0].kind, "okf");
    assert.equal(result.hits[0].readHints.okfStem, "solar");
  });

  it("wiki_search falls back to parsed evidence", async () => {
    const result = parse(
      await executeWikiSearch({ package: origin, query: "parsed extract", in: "parsed" }, deps)
    );
    assert.ok(result.hits.length >= 1);
    assert.match(result.hits[0].path, /^wiki\/parsed\//);
  });

  it("wiki_query returns cited passages", async () => {
    const result = parse(await executeWikiQuery({ package: energy, query: "turbine blades" }, deps));
    assert.ok(result.hits.length >= 1);
    assert.ok(Array.isArray(result.topK));
  });

  it("wiki_query with no match returns empty hits", async () => {
    const result = parse(await executeWikiQuery({ package: energy, query: "zebra" }, deps));
    assert.deepEqual(result.hits, []);
  });

  it("wiki_read reads OKF cards and the manifest", async () => {
    const okf = parse(await executeWikiRead({ package: energy, okf: "solar" }, deps));
    assert.equal(okf.kind, "okf");
    assert.match(okf.text, /Photovoltaic/);
    const manifest = parse(await executeWikiRead({ package: energy, manifest: true }, deps));
    assert.equal(JSON.parse(manifest.text).format, "neozip");
  });

  it("wiki_read reads parsed documents", async () => {
    const parsed = parse(await executeWikiRead({ package: origin, parsed: "sample.pdf" }, deps));
    assert.equal(parsed.kind, "parsed");
    assert.match(parsed.text, /Parsed extract/);
  });

  it("wiki_read honors maxBytes", async () => {
    const parsed = parse(
      await executeWikiRead({ package: origin, parsed: "sample.pdf", maxBytes: 20 }, deps)
    );
    assert.equal(parsed.truncated, true);
  });

  it("wiki_read requires exactly one selector", async () => {
    assertError(await executeWikiRead({ package: energy }, deps), /exactly one/);
    assertError(
      await executeWikiRead({ package: energy, okf: "solar", manifest: true }, deps),
      /exactly one/
    );
  });

  it("wiki_read reports missing entries as not_found", async () => {
    assertError(
      await executeWikiRead({ package: energy, path: "missing.md" }, deps),
      /not_found|not found/i
    );
  });

  it("rejects packages outside the sandbox", async () => {
    const copy = path.join(outside, "wiki.zipwiki");
    fs.copyFileSync(energy, copy);
    assertError(await executeWikiOpen({ package: copy }, deps), /outside sandbox/);
  });

  it("rejects plain ZIP archives", async () => {
    const plain = path.join(root, "plain.zip");
    const zip = new ZipkitNode();
    await zip.createZipFromFiles([path.join(root, "src", "solar.md")], plain, {});
    assertError(await executeWikiSearch({ package: plain, query: "solar" }, deps), /Not a ZipWiki package/);
  });

  it("rejects a regular .nzip whose NeoZip manifest has no zipwiki profile", async () => {
    const nzip = path.join(root, "regular.nzip");
    const manifest = JSON.stringify({ format: "neozip", specVersion: "0.2.0", profiles: ["integrity"] });
    fs.writeFileSync(
      nzip,
      wiki.archive.writeZipBuffer(
        [
          { name: "META-INF/manifest.json", data: Buffer.from(manifest) },
          { name: "notes.txt", data: Buffer.from("regular nzip payload\n") },
        ],
        { compression: "store" }
      )
    );
    assertError(await executeWikiOpen({ package: nzip }, deps), /does not declare the "zipwiki" profile/);

    const listed = text(await executeList({ input: nzip }, deps.sandbox, deps.resourceLimiter, deps.config));
    assert.ok(!listed.startsWith("Error:"), listed);
    assert.match(listed, /notes\.txt/);
  });

  it("reports a package with two manifests as malformed (APPNOTE §1.3)", async () => {
    const twice = path.join(root, "twice.zipwiki");
    const data = Buffer.from(JSON.stringify({ format: "neozip", profiles: ["zipwiki"] }));
    fs.writeFileSync(
      twice,
      wiki.archive.writeZipBuffer(
        [
          { name: "META-INF/manifest.json", data },
          { name: "META-INF/MANIFEST.JSON", data },
        ],
        { compression: "store" }
      )
    );
    assertError(await executeWikiOpen({ package: twice }, deps), /malformed archive/);
  });

  it("regular ZIP tools still process plain ZIPs and .zipwiki files", async () => {
    const plain = path.join(root, "plain-for-list.zip");
    await new ZipkitNode().createZipFromFiles([path.join(root, "src", "wind.md")], plain, {});
    for (const input of [plain, energy]) {
      const listed = text(await executeList({ input }, deps.sandbox, deps.resourceLimiter, deps.config));
      assert.ok(!listed.startsWith("Error:"), listed);
    }
  });

  it("rejects unsupported extensions", async () => {
    assertError(await executeWikiOpen({ package: path.join(root, "notes.txt") }, deps), /Unsupported package extension/);
  });

  it("wiki_extract writes into a sandboxed dest", async () => {
    const dest = path.join(root, "extracted");
    const result = parse(
      await executeWikiExtract({ package: energy, dest, paths: ["solar.md"] }, deps)
    );
    assert.equal(result.extracted.length, 1);
    assert.ok(fs.readFileSync(path.join(dest, "solar.md"), "utf8").includes("Photovoltaic"));
  });

  it("wiki_extract refuses a dest outside the sandbox", async () => {
    assertError(
      await executeWikiExtract({ package: energy, dest: path.join(outside, "x") }, deps),
      /outside sandbox/
    );
  });

  it("wiki_verify passes on an intact package", async () => {
    const result = parse(await executeWikiVerify({ package: energy }, deps));
    assert.equal(result.ok, true);
    assert.equal(result.failed, 0);
  });

  it("wiki_verify reports corrupted entries", async () => {
    const corrupt = path.join(root, "corrupt.zipwiki");
    await wiki.createPackage({
      output: corrupt,
      inputs: [path.join(root, "src", "solar.md")],
      compression: "store",
    });
    const buf = fs.readFileSync(corrupt);
    // Last occurrence is the stored solar.md primary (manifest and OKF come first).
    const at = buf.lastIndexOf("Inverters");
    assert.ok(at > 0);
    buf[at] ^= 0x20;
    fs.writeFileSync(corrupt, buf);
    const result = parse(await executeWikiVerify({ package: corrupt }, deps));
    assert.equal(result.ok, false);
    assert.ok(result.failed >= 1);
  });

  it("wiki_origin looks up the original without fetching", async () => {
    const result = parse(await executeWikiOrigin({ package: origin, parsed: "sample.pdf" }, deps));
    assert.equal(result.fetched, false);
    assert.equal(result.originUri, "https://example.com/files/sample.pdf");
  });

  it("wiki_origin fetch is disabled by default", async () => {
    assertError(
      await executeWikiOrigin({ package: origin, parsed: "sample.pdf", fetch: true }, deps),
      /NEOZIP_MCP_WIKI_ALLOW_ORIGIN_FETCH/
    );
  });

  it("wiki_origin fetch verifies and writes when enabled", async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const res = new Response(new Uint8Array(SAMPLE_PDF));
      Object.defineProperty(res, "url", {
        value: String(input instanceof Request ? input.url : input),
      });
      return res;
    }) as typeof fetch;
    try {
      const enabled = { ...deps, config: { ...deps.config, wikiAllowOriginFetch: true } };
      const dest = path.join(root, "originals") + path.sep;
      const result = parse(
        await executeWikiOrigin(
          { package: origin, parsed: "sample.pdf", fetch: true, dest },
          enabled
        )
      );
      assert.equal(result.fetched, true);
      assert.equal(result.bytes, SAMPLE_PDF.length);
      assert.ok(fs.existsSync(result.path));
      assert.ok(result.path.startsWith(root));
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("wiki_origin requires parsed or path", async () => {
    assertError(await executeWikiOrigin({ package: origin }, deps), /requires `parsed` or `path`/);
  });
});
