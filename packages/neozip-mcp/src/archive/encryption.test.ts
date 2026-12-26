import assert from "node:assert/strict";
import {
  DEFAULT_PASSWORD_ENCRYPTION_METHOD,
  FIXTURE_TEST_PASSWORD,
  getEntryEncryptionLabel,
  resolveEncryptionOptions,
} from "./encryption.js";

describe("resolveEncryptionOptions", () => {
  it("returns empty when no password", () => {
    assert.deepEqual(resolveEncryptionOptions({}), {});
  });

  it("defaults to neo-aes256 when password only", () => {
    assert.deepEqual(resolveEncryptionOptions({ password: "secret" }), {
      password: "secret",
      encryptionMethod: "neo-aes256",
    });
  });

  it("prefers encryptionMethod over encryptionStrength", () => {
    assert.deepEqual(
      resolveEncryptionOptions({
        password: "secret",
        encryptionMethod: "aes256",
        encryptionStrength: 1,
      }),
      { password: "secret", encryptionMethod: "aes256" }
    );
  });

  it("maps encryptionStrength when method omitted", () => {
    assert.deepEqual(
      resolveEncryptionOptions({ password: "x", encryptionStrength: 1 }),
      { password: "x", encryptionMethod: "zipcrypto" }
    );
    assert.deepEqual(
      resolveEncryptionOptions({ password: "x", encryptionStrength: 2 }),
      { password: "x", encryptionMethod: "aes256" }
    );
    assert.deepEqual(
      resolveEncryptionOptions({ password: "x", encryptionStrength: 3 }),
      { password: "x", encryptionMethod: "neo-aes256" }
    );
  });

  it("throws when method without password", () => {
    assert.throws(
      () => resolveEncryptionOptions({ encryptionMethod: "aes256" }),
      /Password required/
    );
  });
});

describe("getEntryEncryptionLabel", () => {
  it("returns undefined for plaintext", () => {
    assert.equal(getEntryEncryptionLabel({ encrypted: false }), undefined);
  });

  it("detects NeoZip AES", () => {
    assert.equal(
      getEntryEncryptionLabel({ encrypted: true, neoCryptoAlgorithm: 1 }),
      "NeoZip AES"
    );
  });

  it("detects WinZip AES variants", () => {
    assert.equal(
      getEntryEncryptionLabel({ encrypted: true, aesVersion: 3 }),
      "AES-256"
    );
  });

  it("falls back to ZipCrypto", () => {
    assert.equal(getEntryEncryptionLabel({ encrypted: true }), "ZipCrypto");
  });
});

describe("DEFAULT_PASSWORD_ENCRYPTION_METHOD", () => {
  it("is neo-aes256", () => {
    assert.equal(DEFAULT_PASSWORD_ENCRYPTION_METHOD, "neo-aes256");
  });
});

describe("FIXTURE_TEST_PASSWORD", () => {
  it("is test-password", () => {
    assert.equal(FIXTURE_TEST_PASSWORD, "test-password");
  });
});
