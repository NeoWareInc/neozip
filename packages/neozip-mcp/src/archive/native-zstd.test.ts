import assert from "node:assert/strict";
import {
  archiveHasZstdEntries,
  assertNativeZstdAvailable,
  entryUsesZstd,
  nodeSupportsNativeZstd,
  parseNodeVersion,
} from "./native-zstd.js";

describe("native-zstd", () => {
  it("parseNodeVersion reads major.minor", () => {
    assert.deepEqual(parseNodeVersion("v22.15.0"), {
      major: 22,
      minor: 15,
      patch: 0,
    });
  });

  it("nodeSupportsNativeZstd accepts 22.15+", () => {
    assert.equal(nodeSupportsNativeZstd("v22.15.0"), true);
    assert.equal(nodeSupportsNativeZstd("v23.0.0"), true);
    // Current process (CI/dev) must expose native zlib zstd APIs.
    assert.equal(nodeSupportsNativeZstd(), true);
  });

  it("entryUsesZstd detects method 93 and AES-wrapped zstd", () => {
    assert.equal(entryUsesZstd({ cmpMethod: 93 }), true);
    assert.equal(entryUsesZstd({ cmpMethod: 8 }), false);
    assert.equal(entryUsesZstd({ cmpMethod: 99, realCmpMethod: 93 }), true);
  });

  it("archiveHasZstdEntries scans directory", () => {
    assert.equal(
      archiveHasZstdEntries([{ cmpMethod: 8 }, { cmpMethod: 93 }]),
      true
    );
    assert.equal(archiveHasZstdEntries([{ cmpMethod: 8 }]), false);
  });

  it("assertNativeZstdAvailable succeeds on current runtime", () => {
    assert.doesNotThrow(() => assertNativeZstdAvailable("test"));
  });
});
