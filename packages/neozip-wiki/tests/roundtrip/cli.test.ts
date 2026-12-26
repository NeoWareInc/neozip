import assert from "node:assert/strict";
import { execSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildProgram } from "../../src/cli/program";

const ROOT = resolve(__dirname, "../..");
const BIN = join(ROOT, "dist/cli/index.js");

function cli(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8" });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function json<T = Record<string, unknown>>(...args: string[]): T {
  const r = cli(...args, "--json");
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as T;
}

describe("neozip-wiki CLI", () => {
  const dir = mkdtempSync(join(tmpdir(), "nw-cli-"));
  const inputs = join(dir, "inputs");
  const pkg = join(dir, "kb.zipwiki");

  beforeAll(() => {
    if (!existsSync(BIN)) execSync("pnpm run build", { cwd: ROOT, stdio: "ignore" });
    mkdirSync(inputs, { recursive: true });
    writeFileSync(
      join(inputs, "lease.md"),
      "# Lease\n\nWarehouse lease. Either party may terminate with sixty days written notice.\n",
    );
    writeFileSync(join(inputs, "notes.txt"), "Roof inspected in March.\n");
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("prints help and version", () => {
    const help = cli("--help");
    assert.equal(help.status, 0);
    for (const cmd of ["create", "open", "search", "query", "read", "extract", "verify", "origin", "update"]) {
      assert.ok(help.stdout.includes(cmd), cmd);
    }
    const version = cli("--version");
    assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+/);
  });

  it("buildProgram takes a host command name", () => {
    const program = buildProgram({ name: "neozip wiki" });
    assert.equal(program.name(), "neozip wiki");
    assert.match(program.helpInformation(), /^Usage: neozip wiki /);
    assert.equal(buildProgram().name(), "neozip-wiki");
  });

  it("create → open → list", () => {
    const created = json<{ documents: string[] }>("create", pkg, inputs, "-q");
    assert.deepEqual([...created.documents].sort(), ["lease.md", "notes.txt"]);

    const catalog = json<{ okfPresent: boolean; rows: Array<{ hasOkf: boolean; hasParsed: boolean }> }>("open", pkg);
    assert.equal(catalog.okfPresent, true);
    assert.equal(catalog.rows.length, 2);
    // Text files are stored as-is: OKF cards, no parse.
    assert.ok(catalog.rows.every((r) => r.hasOkf && !r.hasParsed));

    const list = json<{ entries: Array<{ name: string }> }>("list", pkg);
    const names = list.entries.map((e) => e.name);
    assert.ok(names.includes("lease.md"));
    for (const forbidden of ["wiki/search.json", "wiki/okf/log.md", "wiki/okf/topics/pdf.md"]) {
      assert.equal(names.includes(forbidden), false);
    }
  });

  it("search, query, phrase and read", () => {
    const search = json<{ hits: Array<{ path: string }> }>("search", pkg, "terminate notice");
    assert.ok(search.hits.some((h) => h.path.includes("lease")));

    const query = cli("query", pkg, "lease termination");
    assert.equal(query.status, 0, query.stderr);
    assert.ok(query.stdout.includes("sixty days"));

    const phrase = json<{ hits: unknown[] }>("phrase", pkg, "sixty days");
    assert.ok(phrase.hits.length > 0);

    const read = cli("read", pkg, "--parsed", "lease.md");
    assert.equal(read.status, 0, read.stderr);
    assert.ok(read.stdout.includes("sixty days"));

    const entry = cli("read", pkg, "--entry", "notes.txt");
    assert.ok(entry.stdout.includes("Roof inspected in March."));
  });

  it("every read hint printed by search resolves", () => {
    const text = cli("search", pkg, "lease notice roof").stdout;
    const hints = [...text.matchAll(/read (--okf|--parsed|--entry) (\S+)/g)].map((m) => [m[1]!, m[2]!]);
    assert.ok(hints.some(([flag]) => flag === "--entry"));
    assert.equal(hints.some(([flag]) => flag === "--parsed"), false);
    for (const [flag, value] of hints) {
      const r = cli("read", pkg, flag, value);
      assert.equal(r.status, 0, `read ${flag} ${value}: ${r.stderr}`);
    }
  });

  it("extract writes byte-identical primaries", () => {
    const dest = join(dir, "out");
    const r = cli("extract", pkg, dest, "--path", "lease.md", "--path", "notes.txt");
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(readFileSync(join(dest, "lease.md")), readFileSync(join(inputs, "lease.md")));
    assert.deepEqual(readFileSync(join(dest, "notes.txt")), readFileSync(join(inputs, "notes.txt")));
  });

  it("verify passes and update adds a document", () => {
    const verify = cli("verify", pkg);
    assert.equal(verify.status, 0);
    assert.match(verify.stdout, /No errors detected/);

    const extra = join(dir, "addendum.md");
    writeFileSync(extra, "# Addendum\n\nRent rises in year two.\n");
    const update = cli("update", pkg, "--add", extra, "-j");
    assert.equal(update.status, 0, update.stderr);
    const search = json<{ hits: Array<{ path: string }> }>("search", pkg, "rent addendum");
    assert.ok(search.hits.some((h) => h.path.includes("addendum")));
  });

  it("exits 2 on a corrupted package", () => {
    const bad = join(dir, "bad.zipwiki");
    const buf = Buffer.from(readFileSync(pkg));
    const at = buf.indexOf(Buffer.from("notes.txt"));
    assert.ok(at > 0);
    // Flip a payload byte after the first local header for notes.txt.
    const payload = at + "notes.txt".length + 4;
    buf[payload] = buf[payload]! ^ 0xff;
    writeFileSync(bad, buf);
    const r = cli("verify", bad);
    assert.equal(r.status, 2);
  });

  it("reports errors with the CLI name and exit 1", () => {
    const r = cli("open", join(dir, "missing.zipwiki"));
    assert.equal(r.status, 1);
    assert.match(r.stderr, /^neozip-wiki: /);
  });
});
