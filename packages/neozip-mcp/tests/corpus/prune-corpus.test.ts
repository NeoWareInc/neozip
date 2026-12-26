/**
 * Full-corpus regression through the neozip-mcp prune_create / test / prune_info
 * handlers, with the same size gates as neozip-prune's corpus run. Needs the
 * external corpus (NEOZIP_CORPUS_DIR or ~/NeoZipCorpus); missing sets are skipped
 * with a printed reason. Run with `pnpm test:corpus`.
 */
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { describeCorpus, makeTempDir, removeDir, testConfig } from "neozip-test-kit";
import { AuthGuard } from "../../src/security/auth.js";
import { ResourceLimiter } from "../../src/security/resource-limiter.js";
import { PathSandbox } from "../../src/security/sandbox.js";
import { executePruneCreate, executePruneInfo } from "../../src/tools/prune.js";
import { executeTest } from "../../src/tools/test.js";
import type { NeoZipMcpConfig, ToolResult } from "../../src/types/index.js";

function ok(result: ToolResult): string {
  const text = result.content[0].text;
  assert.ok(!text.startsWith("Error:"), text);
  return text;
}

const GATES: Array<{ set: string; minSaving: number; filter?: (file: string) => boolean }> = [
  // Library + PDF pruning measured ~72.6% on the Larkspur house-template set; gate below that.
  { set: "small-business-templates", minSaving: 0.6 },
  {
    set: "mobile-apps",
    minSaving: 0,
    filter: (f) => path.basename(f).startsWith("de.markusfisch.android.binaryeye_"),
  },
  { set: "dickens-epub", minSaving: 0 },
];

for (const gate of GATES) {
  describeCorpus(gate.set, (set) => {
    let work: string;

    beforeAll(() => {
      work = fs.realpathSync(makeTempDir("neozip-mcp-corpus-"));
    });

    afterAll(() => {
      if (work) removeDir(work);
    });

    it(`prune_create + test, saving >= ${(gate.minSaving * 100).toFixed(0)}%`, async () => {
      const files = gate.filter ? set.files.filter(gate.filter) : set.files;
      assert.ok(files.length > 0, `no matching files in ${set.dir}`);
      const sandbox = new PathSandbox([set.dir, work]);
      const limiter = new ResourceLimiter(4 * 1024 * 1024 * 1024, 500_000, 3600);
      const config = testConfig<NeoZipMcpConfig>("mcp", { sandboxPaths: [set.dir, work] });
      const deps = { sandbox, resourceLimiter: limiter, config, auth: new AuthGuard(config) };

      const input = files.reduce((n, f) => n + fs.statSync(f).size, 0);
      const archive = path.join(work, `${gate.set}.nzip`);
      const created = JSON.parse(ok(await executePruneCreate({ input: files, output: archive }, deps)));

      const tested = ok(await executeTest({ input: archive }, sandbox, limiter, config));
      assert.match(tested, /No errors detected|OK/i);

      const info = JSON.parse(ok(await executePruneInfo({ input: archive }, deps)));
      const archiveBytes = created.archiveSize ?? fs.statSync(archive).size;
      const saving = 1 - archiveBytes / input;
      console.log(
        `${gate.set}: ${files.length} files, ${(input / 1024 / 1024).toFixed(2)} MB -> ` +
          `${(archiveBytes / 1024 / 1024).toFixed(2)} MB (saving ${(saving * 100).toFixed(1)}%, ` +
          `matchMode 0x${Number(info.matchMode ?? 0).toString(16).padStart(2, "0")})`
      );
      assert.ok(
        saving + 1e-9 >= gate.minSaving,
        `saving ${(saving * 100).toFixed(1)}% is below the ${(gate.minSaving * 100).toFixed(1)}% gate`
      );
    }, 3_600_000);
  });
}
