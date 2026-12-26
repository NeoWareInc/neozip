import assert from "node:assert/strict";
import * as fs from "fs";
import * as path from "path";
import { makeTempDir, removeDir, testConfig } from "neozip-test-kit";
import { getContractConfig } from "neozip-blockchain";
import { readSidecarsFromPath } from "neozip-blockchain/archive";
import {
  buildSubmitSidecar,
  buildTimestampSidecar,
  writeSidecars,
} from "neozip-blockchain/sidecars";
import { submitDigest, verifyDigest } from "neozip-blockchain/token-service";
import { ZipkitNode } from "../neozipkit-node.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { embedTimestampMetadata, upgradeTimestampArchive } from "./embed-metadata.js";
import { computeMerkleRoot } from "./merkle.js";

vi.mock("neozip-blockchain/token-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("neozip-blockchain/token-service")>()),
  submitDigest: vi.fn(),
  verifyDigest: vi.fn(),
}));

const REGISTRY = getContractConfig(84532).registryAddress;

describe("timestamp sidecars", () => {
  const dir = fs.realpathSync(makeTempDir("neozip-mcp-sidecars-"));
  const config = testConfig<NeoZipMcpConfig>("mcp", {
    network: "base-sepolia",
    recipientEmail: "a@example.com",
    tokenServiceUrl: "https://token.example",
  });
  let archive: string;
  let root: string;

  beforeEach(async () => {
    const input = path.join(dir, "a.txt");
    fs.writeFileSync(input, "timestamped content\n");
    archive = path.join(dir, "a.nzip");
    fs.rmSync(archive, { force: true });
    await new ZipkitNode().createZipFromFiles([input], archive, { useSHA256: true });
    const zip = new ZipkitNode();
    await zip.loadZipFile(archive);
    root = (await computeMerkleRoot(zip))!;
    await zip.closeFile();

    vi.mocked(submitDigest).mockReset().mockImplementation(
      async (digest) =>
        ({
          success: true,
          digest,
          status: "pending",
          chainId: 84532,
          network: "Base Sepolia",
          batchId: "base-sep-v0.90-n1",
        }) as never
    );
    vi.mocked(verifyDigest).mockReset().mockImplementation(
      async (digest) =>
        ({
          success: true,
          verified: true,
          status: "confirmed",
          digest,
          transactionHash: "0xabc",
          chainId: 84532,
          network: "Base Sepolia",
        }) as never
    );
  });

  afterAll(() => removeDir(dir));

  it("submits with the timestamp registry address, then upgrades in a new file", async () => {
    await embedTimestampMetadata(archive, config);
    const submitted = readSidecarsFromPath(archive);
    assert.equal(submitted.submit?.digest, root);
    assert.equal(submitted.submit?.contractAddress, REGISTRY);

    const upgraded = path.join(dir, "upgraded.nzip");
    await upgradeTimestampArchive(archive, upgraded, config, { wait: false });
    const after = readSidecarsFromPath(upgraded);
    assert.equal(after.timestamp?.transactionHash, "0xabc");
    assert.equal(after.submit, undefined);
    assert.ok(readSidecarsFromPath(archive).submit, "the input archive is unchanged");
    assert.deepEqual(
      fs.readdirSync(dir).filter((name) => name.startsWith(".neozip-mcp-meta-")),
      []
    );
  });

  it("replaces a proof for other content", async () => {
    await writeSidecars(archive, {
      add: [buildTimestampSidecar({ digest: "ef".repeat(32), chainId: 84532 })],
    });
    await embedTimestampMetadata(archive, config);
    const { submit, timestamp } = readSidecarsFromPath(archive);
    assert.equal(submit?.digest, root);
    assert.equal(timestamp, undefined);
  });

  it("does not replace a confirmed proof of the same content", async () => {
    await writeSidecars(archive, {
      add: [buildTimestampSidecar({ digest: root, chainId: 84532 })],
    });
    await assert.rejects(embedTimestampMetadata(archive, config), /already has a timestamp or token/);
    assert.equal(vi.mocked(submitDigest).mock.calls.length, 0);
    assert.equal(readSidecarsFromPath(archive).timestamp?.digest, root);
  });

  it("allows a pending submission to be repeated", async () => {
    await writeSidecars(archive, { add: [buildSubmitSidecar({ digest: root })] });
    await embedTimestampMetadata(archive, config);
    assert.equal(readSidecarsFromPath(archive).submit?.batchId, "base-sep-v0.90-n1");
  });
});
