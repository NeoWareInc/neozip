import assert from "node:assert/strict";
import * as fs from "fs";
import * as path from "path";
import { ZipkitNode } from "../neozipkit-node.js";
import {
  FIXTURE_TEST_PASSWORD,
  isEntryEncrypted,
  verifyEncryptedArchivePassword,
} from "./encryption.js";
import { openArchive } from "./open-archive.js";
import { PathSandbox } from "../security/sandbox.js";
import { ResourceLimiter } from "../security/resource-limiter.js";
import { makeTempDir, removeDir, testConfig } from "neozip-test-kit";
import type { NeoZipMcpConfig } from "../types/index.js";

const TEST_PASSWORD = FIXTURE_TEST_PASSWORD;

describe("encrypted archive round-trip", () => {
  const tmpDir = fs.realpathSync(makeTempDir("neozip-mcp-encrypt-"));
  let archivePath: string;
  let sourceFile: string;
  const sandbox = new PathSandbox([tmpDir]);
  const config: NeoZipMcpConfig = testConfig<NeoZipMcpConfig>("mcp", {
    sandboxPaths: [tmpDir],
  });
  const resourceLimiter = new ResourceLimiter(
    50 * 1024 * 1024,
    10_000,
    120
  );

  beforeAll(async () => {
    sourceFile = path.join(tmpDir, "hello.txt");
    await fs.promises.writeFile(sourceFile, "encrypted fixture content\n");
    archivePath = path.join(tmpDir, "encrypted.nzip");

    const zip = new ZipkitNode();
    await zip.createZipFromFiles([sourceFile], archivePath, {
      level: 6,
      useZstd: false,
      useSHA256: false,
      password: TEST_PASSWORD,
      encryptionMethod: "neo-aes256",
    });
  });

  afterAll(() => {
    removeDir(tmpDir);
  });

  it("lists entries as encrypted", async () => {
    const { entries } = await openArchive(
      archivePath,
      sandbox,
      resourceLimiter,
      config,
      { password: TEST_PASSWORD }
    );
    const payload = entries.filter((e: { isDirectory?: boolean }) => !e.isDirectory);
    assert.ok(payload.length >= 1);
    assert.ok(payload.some((e) => isEntryEncrypted(e)));
  });

  it("extract without password does not yield plaintext", async () => {
    const { zip, entries } = await openArchive(
      archivePath,
      sandbox,
      resourceLimiter,
      config
    );
    const entry = entries.find((e: { isDirectory?: boolean }) => !e.isDirectory);
    assert.ok(entry);
    const badPath = path.join(tmpDir, "out-no-password.txt");
    const result = await zip.extractEntryToPath(entry, badPath, { skipHashCheck: true });
    assert.equal(result.success, false);
    assert.match(String(result.error), /password/);
    assert.equal(fs.existsSync(badPath), false);
  });

  it("verifyEncryptedArchivePassword accepts correct password", async () => {
    const { zip, entries } = await openArchive(
      archivePath,
      sandbox,
      resourceLimiter,
      config,
      { password: TEST_PASSWORD }
    );
    const result = await verifyEncryptedArchivePassword(
      archivePath,
      zip,
      entries,
      TEST_PASSWORD
    );
    assert.equal(result.encryptedEntryCount, 1);
    assert.equal(result.verified, 1);
    assert.equal(result.failed.length, 0);
    assert.equal(result.wrongPasswordRejected, true);
  });

  it("extracts with password", async () => {
    const { zip, entries } = await openArchive(
      archivePath,
      sandbox,
      resourceLimiter,
      config,
      { password: TEST_PASSWORD }
    );
    const entry = entries.find((e: { isDirectory?: boolean }) => !e.isDirectory);
    assert.ok(entry);
    const outPath = path.join(tmpDir, "out", "hello.txt");
    await fs.promises.mkdir(path.dirname(outPath), { recursive: true });
    await zip.extractEntryToPath(entry, outPath, { skipHashCheck: true });
    const text = await fs.promises.readFile(outPath, "utf8");
    assert.match(text, /encrypted fixture content/);
  });
});
