/**
 * Live blockchain fixture: tokenize the sample corpus through executeCompress
 * (same path as the MCP compress tool), then check info and on-chain verify.
 * Uses the developer's neozip-connect setup (~/.neozip/connection); mints on
 * the configured network. Run with `pnpm test:network`.
 */
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { fixture, makeTempDir, removeDir } from "neozip-test-kit";
import { loadConfig } from "../../src/config/index.js";
import { AuthGuard } from "../../src/security/auth.js";
import { ResourceLimiter } from "../../src/security/resource-limiter.js";
import { PathSandbox } from "../../src/security/sandbox.js";
import { executeCompress } from "../../src/tools/compress.js";
import { executeInfo } from "../../src/tools/info.js";
import { executeTest } from "../../src/tools/test.js";
import type { NeoZipMcpConfig, ToolResult } from "../../src/types/index.js";

const sampleRoot = fixture("sample");

function ok(result: ToolResult): string {
  const text = result.content[0]?.text ?? "";
  assert.ok(!text.startsWith("Error:"), text);
  return text;
}

describe("tokenized sample archive (live network)", () => {
  const savedEnv = { ...process.env };
  let work: string;
  let tokenized: string;
  let config: NeoZipMcpConfig;
  let sandbox: PathSandbox;
  let limiter: ResourceLimiter;

  beforeAll(async () => {
    work = fs.realpathSync(makeTempDir("neozip-mcp-network-"));
    process.env.NEOZIP_MCP_SANDBOX_PATHS = [work, sampleRoot].join(",");
    process.env.NEOZIP_MCP_CAPABILITIES = "zip,blockchain,readonly";
    config = loadConfig();
    const auth = new AuthGuard(config);
    if (!auth.hasWalletKey()) {
      throw new Error(
        "The network tier needs a configured NeoZip connection with a wallet. " +
          "Run `neozip-connect` (register, verify, finish) in a terminal, then re-run `pnpm test:network`."
      );
    }
    sandbox = new PathSandbox(config.sandboxPaths);
    limiter = new ResourceLimiter(config.maxFileSize, config.maxEntries, config.timeoutSeconds);
    tokenized = path.join(work, "sample-tokenized.nzip");
    ok(
      await executeCompress(
        { input: sampleRoot, output: tokenized, options: { method: "zstd", tokenize: true, overwrite: true } },
        sandbox,
        limiter,
        config,
        auth
      )
    );
  }, 300_000);

  afterAll(() => {
    for (const k of Object.keys(process.env)) if (!(k in savedEnv)) delete process.env[k];
    Object.assign(process.env, savedEnv);
    if (work) removeDir(work);
  });

  it("info (json) reports a tokenized archive", async () => {
    const data = JSON.parse(
      ok(await executeInfo({ input: tokenized, options: { format: "json" } }, sandbox, limiter, config))
    );
    assert.ok(data.merkleRoot);
    assert.equal(data.archiveKind, "tokenized");
    assert.ok(data.blockchain?.metadataEntry);
  });

  it("test verifies the token on-chain", async () => {
    const text = ok(await executeTest({ input: tokenized }, sandbox, limiter, config));
    assert.match(text, /Archive integrity check: PASSED/);
    assert.match(text, /Blockchain verification check: VERIFIED/);
  }, 120_000);
});
