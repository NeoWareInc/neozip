import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { useTempDir } from "neozip-test-kit";

const ROOT = resolve(__dirname, "../..");
const tempDir = useTempDir("nw-example-");

describe("examples", () => {
  it("simple/run.js builds, queries and extracts a package byte-identical to its inputs", () => {
    assert.ok(existsSync(join(ROOT, "dist/cli/index.js")), "dist/cli/index.js is missing; run pnpm build first");
    const out = tempDir();
    const r = spawnSync(process.execPath, [join(ROOT, "examples/simple/run.js"), out], {
      cwd: ROOT,
      encoding: "utf8",
    });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /PASS: .*simple\.zipwiki/);
    assert.ok(existsSync(join(out, "simple.zipwiki")));
  });
});
