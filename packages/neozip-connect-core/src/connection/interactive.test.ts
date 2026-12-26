import assert from "node:assert/strict";
import type { ConnectPrompter } from "./interactive.js";
import {
  promptWalletChoice,
  promptTokenServiceUrl,
  promptRecoveryPhraseBackup,
  promptReadyAccountAction,
  promptIncompleteAccountAction,
  promptBrokenStoreReset,
  parseVerificationCodeInput,
} from "./interactive.js";
import { machineUnlockPassphrase, usesCustomUnlockPassphrase } from "./crypto.js";

function mockPrompter(answers: string[]): ConnectPrompter {
  let i = 0;
  return {
    question: async (_prompt, defaultValue) => {
      const answer = answers[i++];
      if (answer === undefined) return defaultValue ?? "";
      if (answer === "" && defaultValue !== undefined) return defaultValue;
      return answer;
    },
  };
}

describe("connection/interactive", () => {
  it("promptTokenServiceUrl returns testnet for choice 1", async () => {
    const url = await promptTokenServiceUrl(mockPrompter(["1"]));
    assert.equal(url, "https://testnet.token-service.neozip.io");
  });

  it("promptTokenServiceUrl returns custom URL for choice 4", async () => {
    const url = await promptTokenServiceUrl(mockPrompter(["4", "https://custom.example.com/"]));
    assert.equal(url, "https://custom.example.com");
  });

  it("promptTokenServiceUrl skips menu when URL option is set", async () => {
    const url = await promptTokenServiceUrl(mockPrompter([]), {
      tokenServiceUrl: "https://token-service.neozip.io",
    });
    assert.equal(url, "https://token-service.neozip.io");
  });

  it("promptWalletChoice creates a new wallet for choice 1", async () => {
    const evm = await promptWalletChoice(mockPrompter(["1", "yes"]));
    assert.match(evm.address, /^0x[0-9a-fA-F]{40}$/);
    assert.match(evm.privateKey, /^0x[0-9a-fA-F]{64}$/);
  });

  it("uses machine unlock fallback by default", () => {
    const previous = process.env.NEOZIP_UNLOCK_PASSPHRASE;
    delete process.env.NEOZIP_UNLOCK_PASSPHRASE;
    try {
      assert.equal(usesCustomUnlockPassphrase(), false);
      assert.match(machineUnlockPassphrase(), /:neozip-connection$/);
    } finally {
      if (previous === undefined) delete process.env.NEOZIP_UNLOCK_PASSPHRASE;
      else process.env.NEOZIP_UNLOCK_PASSPHRASE = previous;
    }
  });

  it("usesCustomUnlockPassphrase is true when env is set", () => {
    const previous = process.env.NEOZIP_UNLOCK_PASSPHRASE;
    process.env.NEOZIP_UNLOCK_PASSPHRASE = "custom-pass";
    try {
      assert.equal(usesCustomUnlockPassphrase(), true);
    } finally {
      if (previous === undefined) delete process.env.NEOZIP_UNLOCK_PASSPHRASE;
      else process.env.NEOZIP_UNLOCK_PASSPHRASE = previous;
    }
  });

  it("promptRecoveryPhraseBackup requires yes before continuing", async () => {
    let calls = 0;
    const prompter: ConnectPrompter = {
      question: async () => {
        calls++;
        return calls === 1 ? "no" : "yes";
      },
    };
    await promptRecoveryPhraseBackup(prompter, {
      mnemonic: "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
      address: "0x0000000000000000000000000000000000000001",
    });
    assert.equal(calls, 2);
  });

  it("promptWalletChoice imports from hex private key for choice 3", async () => {
    const key = "0x" + "ab".repeat(32);
    const evm = await promptWalletChoice(mockPrompter(["3", key]));
    assert.match(evm.address, /^0x/);
    assert.equal(evm.privateKey.toLowerCase(), key.toLowerCase());
  });

  it("promptReadyAccountAction returns done for choice 1", async () => {
    const action = await promptReadyAccountAction(mockPrompter(["1"]), {
      id: "conn-1",
      label: "testnet",
      tokenServiceOrigin: "https://testnet.token-service.neozip.io",
      email: "user@example.com",
      emailVerified: true,
      emailVerifiedAt: null,
      evmAddress: "0x1",
      walletId: 1,
      linkId: 1,
      identityKeyId: 1,
      x25519PublicKeySpkiB64: null,
      x25519Fingerprint: null,
      onboardingCompleteAt: null,
      createdAt: "",
      updatedAt: "",
    });
    assert.equal(action, "done");
  });

  it("promptReadyAccountAction returns add_other for choice 3", async () => {
    const action = await promptReadyAccountAction(mockPrompter(["3"]), {
      id: "conn-1",
      label: "testnet",
      tokenServiceOrigin: "https://testnet.token-service.neozip.io",
      email: "user@example.com",
      emailVerified: true,
      emailVerifiedAt: null,
      evmAddress: "0x1",
      walletId: 1,
      linkId: 1,
      identityKeyId: 1,
      x25519PublicKeySpkiB64: null,
      x25519Fingerprint: null,
      onboardingCompleteAt: null,
      createdAt: "",
      updatedAt: "",
    });
    assert.equal(action, "add_other");
  });

  it("promptReadyAccountAction returns summary for summary choice", async () => {
    const action = await promptReadyAccountAction(mockPrompter(["summary"]), {
      id: "conn-1",
      label: "testnet",
      tokenServiceOrigin: "https://testnet.token-service.neozip.io",
      email: "user@example.com",
      emailVerified: true,
      emailVerifiedAt: null,
      evmAddress: "0x1",
      walletId: 1,
      linkId: 1,
      identityKeyId: 1,
      x25519PublicKeySpkiB64: null,
      x25519Fingerprint: null,
      onboardingCompleteAt: null,
      createdAt: "",
      updatedAt: "",
    });
    assert.equal(action, "summary");
  });

  it("promptIncompleteAccountAction returns summary for choice 4", async () => {
    const action = await promptIncompleteAccountAction(mockPrompter(["4"]), {
      id: "conn-local",
      label: "Local Development",
      tokenServiceOrigin: "http://localhost:14789",
      email: null,
      emailVerified: false,
      emailVerifiedAt: null,
      evmAddress: null,
      walletId: null,
      linkId: null,
      identityKeyId: null,
      x25519PublicKeySpkiB64: null,
      x25519Fingerprint: null,
      onboardingCompleteAt: null,
      createdAt: "",
      updatedAt: "",
    });
    assert.equal(action, "summary");
  });

  it("promptIncompleteAccountAction defaults to switch_ready", async () => {
    const action = await promptIncompleteAccountAction(mockPrompter([""]), {
      id: "conn-local",
      label: "Local Development",
      tokenServiceOrigin: "http://localhost:14789",
      email: null,
      emailVerified: false,
      emailVerifiedAt: null,
      evmAddress: null,
      walletId: null,
      linkId: null,
      identityKeyId: null,
      x25519PublicKeySpkiB64: null,
      x25519Fingerprint: null,
      onboardingCompleteAt: null,
      createdAt: "",
      updatedAt: "",
    });
    assert.equal(action, "switch_ready");
  });

  it("promptBrokenStoreReset defaults to reset", async () => {
    const action = await promptBrokenStoreReset(
      mockPrompter([""]),
      "Found broken connection data."
    );
    assert.equal(action, "reset");
  });

  it("parseVerificationCodeInput accepts code, r, c, and a", () => {
    assert.deepEqual(parseVerificationCodeInput("123456"), {
      kind: "code",
      code: "123456",
    });
    assert.deepEqual(parseVerificationCodeInput("r"), { kind: "resend" });
    assert.deepEqual(parseVerificationCodeInput("c"), { kind: "change_email" });
    assert.deepEqual(parseVerificationCodeInput("a"), { kind: "abort" });
    assert.equal(parseVerificationCodeInput(""), null);
  });
});
