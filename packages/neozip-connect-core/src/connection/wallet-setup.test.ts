import assert from "node:assert/strict";
import { Wallet } from "ethers";
import { validateWalletImportAgainstServer } from "./wallet-setup.js";

const originalFetch = globalThis.fetch;
const serverWallet = Wallet.createRandom();

beforeAll(() => {
  globalThis.fetch = vi.fn(async (input: string | URL) => {
    const url = String(input);
    if (url.endsWith("/crypto/self")) {
      return new Response(
        JSON.stringify({
          success: true,
          userId: 1,
          email: "user@example.com",
          crypto: {
            walletId: 1,
            identityKeyId: null,
            evmAddress: serverWallet.address,
            x25519PublicKey: "MCowBQYDK2VuAyEAtest==",
            recipientSuites: [],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

describe("connection/wallet-setup", () => {
  it("allows import when address matches server-linked wallet", async () => {
    await assert.doesNotReject(() =>
      validateWalletImportAgainstServer({
        origin: "https://testnet.token-service.neozip.io",
        accessToken: "token",
        derivedAddress: serverWallet.address,
      })
    );
  });

  it("rejects import when address differs from server-linked wallet", async () => {
    const other = Wallet.createRandom();
    await assert.rejects(
      () =>
        validateWalletImportAgainstServer({
          origin: "https://testnet.token-service.neozip.io",
          accessToken: "token",
          derivedAddress: other.address,
        }),
      /differs from the wallet linked on Token Service/
    );
  });

  it("allows overwrite when force is true", async () => {
    const other = Wallet.createRandom();
    await assert.doesNotReject(() =>
      validateWalletImportAgainstServer({
        origin: "https://testnet.token-service.neozip.io",
        accessToken: "token",
        derivedAddress: other.address,
        force: true,
      })
    );
  });
});
