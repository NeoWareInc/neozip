import assert from "node:assert/strict";
import { Wallet } from "ethers";
import { isolateNeozipEnv, makeTempDir, removeDir, type IsolatedEnv } from "neozip-test-kit";
import {
  connectRegister,
  connectVerify,
  connectFinish,
  connectWalletCreate,
  connectWalletImportMnemonic,
} from "./onboarding.js";
import { getActiveConnection, readActiveConnectionSecrets } from "./store.js";

const originalFetch = globalThis.fetch;
let env: IsolatedEnv;

beforeAll(() => {
  env = isolateNeozipEnv({
    NEOZIP_UNLOCK_PASSPHRASE: "onboarding-wallet-passphrase",
    TOKEN_SERVICE_URL: "https://testnet.token-service.neozip.io",
  });
  globalThis.fetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/crypto/coordinator-config")) {
      return new Response(
        JSON.stringify({
          cryptoRequirePhoneVerified: false,
          walletGatedIdentityKey: true,
          walletEncryptedIdentityKey: {
            wrapFormatVersion: 1,
            wrapKdfInfo: "NeoZip/WalletEncIK/v1",
            wrapAead: "AES-256-GCM",
            wrapKdfSaltLen: 32,
            wrapIvLen: 12,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (url.endsWith("/auth/register") && init?.method === "POST") {
      return new Response(JSON.stringify({ success: true, message: "sent" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.endsWith("/auth/verify-email-code") && init?.method === "POST") {
      return new Response(
        JSON.stringify({
          success: true,
          accessToken: "mock-bearer-token",
          email: "user@example.com",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = originalFetch;
  env.restore();
});

describe("connection/onboarding wallet", () => {
  it("finish requires explicit wallet setup", async () => {
    await connectRegister({ email: "user@example.com" });
    await connectVerify({ email: "user@example.com", code: "123456" });

    const blocked = await connectFinish();
    assert.equal(blocked.phase, "no_wallet");
    assert.equal(blocked.success, false);
    assert.match(blocked.message ?? "", /wallet create/i);
  });

  it("wallet create requires --ack-backup", async () => {
    const missingAck = await connectWalletCreate({ ackBackup: false });
    assert.equal(missingAck.success, false);
    assert.equal(missingAck.phase, "no_wallet");
  });

  it("wallet create stores a local Data Wallet", async () => {
    const created = await connectWalletCreate({ ackBackup: true });
    assert.equal(created.success, true);
    assert.equal(created.phase, "wallet_unlinked");

    const meta = getActiveConnection()!;
    assert.match(meta.evmAddress ?? "", /^0x[0-9a-fA-F]{40}$/);
    const secrets = readActiveConnectionSecrets()!;
    assert.ok(secrets.evmPrivateKeyHex);
  });

  it("wallet import-mnemonic restores a wallet", async () => {
    const importDir = makeTempDir("neozip-wallet-import-");
    const previousDir = process.env.NEOZIP_CONNECTION_DIR;
    process.env.NEOZIP_CONNECTION_DIR = importDir;
    try {
      await connectRegister({ email: "import@example.com" });
      await connectVerify({ email: "import@example.com", code: "123456" });

      const wallet = Wallet.createRandom();
      const imported = await connectWalletImportMnemonic({
        mnemonic: wallet.mnemonic!.phrase,
        force: true,
      });
      assert.equal(imported.success, true);
      assert.equal(getActiveConnection()?.evmAddress, wallet.address);
    } finally {
      removeDir(importDir);
      process.env.NEOZIP_CONNECTION_DIR = previousDir;
    }
  });
});
