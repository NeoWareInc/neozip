/**
 * Build sample fixture archives (plain zstd + SHA-256, and password-encrypted)
 * in a temp dir, then smoke-test them through the same tool executors as the
 * MCP server, with sandbox and capabilities pinned like a headless MCP start.
 */
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { fixture, isolateNeozipEnv, makeTempDir, removeDir, type IsolatedEnv } from "neozip-test-kit";
import { FIXTURE_TEST_PASSWORD, resolveEncryptionOptions } from "../../src/archive/encryption.js";
import { loadConfig } from "../../src/config/index.js";
import { ZipkitNode } from "../../src/neozipkit-node.js";
import { ResourceLimiter } from "../../src/security/resource-limiter.js";
import { PathSandbox } from "../../src/security/sandbox.js";
import { executeGrepEntries } from "../../src/tools/grep-entries.js";
import { executeInfo } from "../../src/tools/info.js";
import { executeList } from "../../src/tools/list.js";
import { executeReadEntry } from "../../src/tools/read-entry.js";
import { executeSearchEntries } from "../../src/tools/search-entries.js";
import { executeTest } from "../../src/tools/test.js";
import type { NeoZipMcpConfig, ToolResult } from "../../src/types/index.js";

const sampleRoot = fixture("sample");

function ok(result: ToolResult): string {
  const text = result.content[0]?.text ?? "";
  assert.ok(!text.startsWith("Error:"), text);
  return text;
}

async function buildSampleArchive(
  output: string,
  sandbox: PathSandbox,
  limiter: ResourceLimiter,
  password?: string
): Promise<number> {
  await sandbox.validatePath(output, true);
  await sandbox.validatePath(sampleRoot);
  const files = fs
    .readdirSync(sampleRoot, { withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.startsWith("."))
    .map((e) => ({ filePath: path.join(sampleRoot, e.name), entryName: e.name }));
  for (const { filePath } of files) await limiter.checkFileSize(filePath);

  const enc = password ? resolveEncryptionOptions({ password }) : {};
  const zip = new ZipkitNode();
  const writer = await zip.initializeZipFile(output);
  const options = {
    level: 6,
    useZstd: !enc.password,
    useSHA256: true,
    ...(enc.password ? { password: enc.password, encryptionMethod: enc.encryptionMethod } : {}),
  };
  try {
    for (const { filePath, entryName } of files) {
      const entry = await zip.prepareEntryFromFile(filePath, entryName);
      await zip.writeZipEntry(writer, entry, filePath, options);
    }
    const entries = zip.getDirectory();
    const centralDirOffset = writer.currentPosition;
    const centralDirSize = await zip.writeCentralDirectory(writer, entries);
    await zip.writeEndOfCentralDirectory(writer, entries.length, centralDirSize, centralDirOffset);
  } finally {
    await zip.finalizeZipFile(writer);
  }
  return files.length;
}

describe("Sample fixture archive (offline e2e)", () => {
  let env: IsolatedEnv;
  let work: string;
  let sample: string;
  let encrypted: string;
  let config: NeoZipMcpConfig;
  let sandbox: PathSandbox;
  let limiter: ResourceLimiter;

  beforeAll(async () => {
    work = fs.realpathSync(makeTempDir("neozip-mcp-e2e-"));
    env = isolateNeozipEnv({
      NEOZIP_MCP_SANDBOX_PATHS: [work, sampleRoot].join(","),
      NEOZIP_MCP_CAPABILITIES: "zip,readonly",
    });
    config = loadConfig();
    sandbox = new PathSandbox(config.sandboxPaths);
    limiter = new ResourceLimiter(config.maxFileSize, config.maxEntries, config.timeoutSeconds);
    sample = path.join(work, "sample.nzip");
    encrypted = path.join(work, "sample-encrypted.nzip");
    assert.equal(await buildSampleArchive(sample, sandbox, limiter), 7);
    await buildSampleArchive(encrypted, sandbox, limiter, FIXTURE_TEST_PASSWORD);
  });

  afterAll(() => {
    env?.restore();
    if (work) removeDir(work);
  });

  it("loadConfig pins the sandbox to the temp dir and the corpus", () => {
    assert.deepEqual(config.capabilities, ["zip", "readonly"]);
    assert.deepEqual(config.sandboxPaths, [work, sampleRoot]);
  });

  it("list (json)", async () => {
    const data = JSON.parse(ok(await executeList({ input: sample, options: { format: "json" } }, sandbox, limiter, config)));
    assert.equal(data.entries.length, 7);
  });

  it("info (json) reports a merkle root", async () => {
    const data = JSON.parse(
      ok(await executeInfo({ input: sample, options: { format: "json" } }, sandbox, limiter, config))
    );
    assert.match(data.merkleRoot, /^[0-9a-f]{64}$/i);
  });

  it("search_entries (report)", async () => {
    const data = JSON.parse(
      ok(await executeSearchEntries({ input: sample, query: "report", options: { mode: "keyword" } }, sandbox, limiter, config))
    );
    assert.ok(data.matchCount >= 1);
  });

  it("grep_entries (%A in references.txt)", async () => {
    const data = JSON.parse(
      ok(
        await executeGrepEntries(
          { input: sample, pattern: "%A", options: { mode: "keyword", pathFilter: "references.txt" } },
          sandbox,
          limiter,
          config
        )
      )
    );
    assert.ok(data.matchCount >= 1);
  });

  it("read_entry (references.txt)", async () => {
    const data = JSON.parse(
      ok(
        await executeReadEntry(
          { input: sample, entryPath: "references.txt", maxChars: 500, translate: false },
          sandbox,
          limiter,
          config
        )
      )
    );
    assert.match(data.content, /%A/);
  });

  it("test (integrity)", async () => {
    assert.match(ok(await executeTest({ input: sample }, sandbox, limiter, config)), /PASSED/);
  });

  it("test encrypted (verifyPassword)", async () => {
    const text = ok(
      await executeTest(
        {
          input: encrypted,
          options: { password: FIXTURE_TEST_PASSWORD, verifyPassword: true, skipBlockchainCheck: true },
        },
        sandbox,
        limiter,
        config
      )
    );
    assert.match(text, /Password decrypt verification: PASSED/);
  });

  it("read_entry encrypted (references.txt)", async () => {
    const data = JSON.parse(
      ok(
        await executeReadEntry(
          {
            input: encrypted,
            entryPath: "references.txt",
            options: { password: FIXTURE_TEST_PASSWORD },
            maxChars: 500,
            translate: false,
          },
          sandbox,
          limiter,
          config
        )
      )
    );
    assert.match(data.content, /%A/);
  });
});
