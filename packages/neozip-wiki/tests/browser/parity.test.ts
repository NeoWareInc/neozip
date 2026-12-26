import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as browser from "../../src/browser/index.js";
import {
  createPackage,
  queryContext,
  readFollow,
  searchPackage,
  searchPhrase,
  verifyPackage,
} from "../../src/index.js";
import { GOLDEN_FIXTURES_DIR } from "../helpers/fixtures-generate.js";

const QUERIES = ["termination notice", "warehouse lease", "roof inspection", "rent", "golden fixture"];

async function parity(zipPath: string): Promise<void> {
  const pkg = await browser.openPackage(new Uint8Array(readFileSync(zipPath)), { filename: "kb.zipwiki" });
  for (const q of QUERIES) {
    assert.deepEqual(await browser.searchPackage(pkg, q), searchPackage({ package: zipPath, query: q }).hits, q);
    const { package: _pkg, ...nodeQuery } = queryContext({ package: zipPath, query: q });
    assert.deepEqual(await browser.queryPackage(pkg, q), nodeQuery, q);
  }
  for (const phrase of ["sixty days", "golden fixture primary text"]) {
    assert.deepEqual(await browser.searchPackagePhrase(pkg, phrase), searchPhrase(zipPath, phrase), phrase);
  }
  for (const entry of pkg.entries) {
    assert.deepEqual(await browser.readPackageFollow(pkg, entry.name, 0), readFollow(zipPath, entry.name, 0), entry.name);
  }
  const lines = await browser.testArchiveIntegrity(pkg);
  assert.equal(
    lines.every((l) => l.ok),
    verifyPackage(zipPath).ok,
  );
}

describe("Node and browser parity", () => {
  const dir = mkdtempSync(join(tmpdir(), "nw-parity-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("matches on a created package", async () => {
    const inputs = join(dir, "inputs");
    mkdirSync(inputs, { recursive: true });
    writeFileSync(
      join(inputs, "lease.md"),
      "# Warehouse Lease\n\n## Termination\n\nEither party may end the lease with sixty days written notice.\n",
    );
    writeFileSync(join(inputs, "inspection.txt"), "Roof inspection in March found two loose panels.\n");
    writeFileSync(join(inputs, "rent.md"), "# Rent\n\nRent is 4000 per month, rising to 4200 in year two.\n");
    const out = join(dir, "kb.zipwiki");
    await createPackage({ output: out, inputs: [inputs], log: () => {} });
    await parity(out);
  });

  it.each(["minimal.zipwiki", "with-origin.zipwiki", "omit-original.zipwiki"])("matches on %s", async (name) => {
    await parity(join(GOLDEN_FIXTURES_DIR, name));
  });
});
