import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import * as fs from "fs";
import * as path from "path";
import {
  encryptForRecipients,
  publicKeyFromPrivateX25519,
} from "neozip-blockchain/encryption";
import type { ResolvedIdentity } from "neozip-blockchain/identity";
import { ZipkitNode } from "../neozipkit-node.js";
import { openArchive } from "./open-archive.js";
import { PathSandbox } from "../security/sandbox.js";
import { ResourceLimiter } from "../security/resource-limiter.js";
import { makeTempDir, removeDir, testConfig } from "neozip-test-kit";
import type { NeoZipMcpConfig } from "../types/index.js";
import { TOKEN_SERVICE_RECIPIENT_IDENTITY_TYPE } from "../connection/core.js";


describe("recipient-encrypted archive round-trip", () => {
  const tmpDir = fs.realpathSync(makeTempDir("neozip-mcp-recipient-"));
  let archivePath: string;
  let privateKeyHex: string;
  let recipient: ResolvedIdentity;

  const sandbox = new PathSandbox([tmpDir]);
  const resourceLimiter = new ResourceLimiter(
    50 * 1024 * 1024,
    10_000,
    120
  );

  beforeAll(async () => {
    const { privateKey } = crypto.generateKeyPairSync("x25519");
    const pkcs8 = privateKey.export({ format: "der", type: "pkcs8" }) as Buffer;
    privateKeyHex = pkcs8.subarray(pkcs8.length - 32).toString("hex");
    const publicKeyHex = publicKeyFromPrivateX25519(privateKeyHex);

    recipient = {
      identity: "test-recipient@example.com",
      identityType: TOKEN_SERVICE_RECIPIENT_IDENTITY_TYPE,
      address: "0x0000000000000000000000000000000000000001",
      publicKeyHex,
      keyFormat: "x25519",
    };

    const sourceFile = path.join(tmpDir, "secret.txt");
    await fs.promises.writeFile(sourceFile, "recipient-only plaintext\n");
    archivePath = path.join(tmpDir, "recipient.nzip");

    const zip = new ZipkitNode();
    await encryptForRecipients(
      zip as any,
      [sourceFile],
      archivePath,
      [recipient],
      { level: 6, useSHA256: false, useZstd: false, zipEncryptionMethod: "neo-aes256" }
    );
  });

  afterAll(() => {
    removeDir(tmpDir);
  });

  it("decrypts via openArchive when identity key is in config", async () => {
    const config: NeoZipMcpConfig = testConfig<NeoZipMcpConfig>("mcp", {
      sandboxPaths: [tmpDir],
      identityPrivateKeyHex: privateKeyHex,
    });

    const { zip, entries, recipientDecrypted } = await openArchive(
      archivePath,
      sandbox,
      resourceLimiter,
      config
    );
    assert.equal(recipientDecrypted, true);

    const entry = entries.find((e: { isDirectory?: boolean }) => !e.isDirectory);
    assert.ok(entry);
    const outPath = path.join(tmpDir, "out-secret.txt");
    await zip.extractEntryToPath(entry, outPath, { skipHashCheck: true });
    const text = await fs.promises.readFile(outPath, "utf8");
    assert.match(text, /recipient-only plaintext/);
  });
});
