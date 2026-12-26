import assert from "node:assert/strict";
import { isolateNeozipEnv, makeTempDir, removeDir, type IsolatedEnv } from "neozip-test-kit";
import { createConnection, saveAccessToken } from "./store.js";
import { buildConnectionDump, formatConnectionDump, formatConnectionsSummaryText } from "./dump.js";

let env: IsolatedEnv;

beforeAll(() => {
  env = isolateNeozipEnv({ NEOZIP_UNLOCK_PASSPHRASE: "dump-test-passphrase" });
});

afterAll(() => {
  env.restore();
});

describe("connection/dump", () => {
  it("buildConnectionDump returns manifest and public.json without secrets", () => {
    const conn = createConnection({
      label: "dump-test",
      tokenServiceUrl: "https://testnet.token-service.neozip.io",
    });
    saveAccessToken(conn.id, "secret-bearer-token", "dump@example.com");

    const snapshot = buildConnectionDump();
    const text = formatConnectionDump(snapshot);

    assert.equal(snapshot.connections.length, 1);
    assert.equal(snapshot.connections[0]!.active, true);
    assert.equal(snapshot.connections[0]!.hasSecretsEnc, true);
    assert.equal(snapshot.connections[0]!.public.email, "dump@example.com");
    assert.ok(!text.includes("secret-bearer-token"));
    assert.ok(text.includes("manifest"));
    assert.ok(text.includes("dump-test"));
  });

  it("buildConnectionDump filters by connection id", () => {
    const first = createConnection({ label: "first" });
    createConnection({ label: "second" });

    const snapshot = buildConnectionDump({ connectionId: first.id });
    assert.equal(snapshot.connections.length, 1);
    assert.equal(snapshot.connections[0]!.id, first.id);
  });

  it("formatConnectionsSummaryText lists accounts without secrets", () => {
    const summaryDir = makeTempDir("neozip-summary-");
    const previousDir = process.env.NEOZIP_CONNECTION_DIR;
    process.env.NEOZIP_CONNECTION_DIR = summaryDir;
    try {
      createConnection({
        label: "summary-test",
        tokenServiceUrl: "https://testnet.token-service.neozip.io",
      });

      const summary = formatConnectionsSummaryText();
      assert.match(summary, /Saved accounts \(1\):/);
      assert.match(summary, /summary-test \[active\]/);
      assert.match(summary, /Phase:/);
    } finally {
      removeDir(summaryDir);
      process.env.NEOZIP_CONNECTION_DIR = previousDir;
    }
  });
});
