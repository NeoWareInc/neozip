import assert from "node:assert/strict";
import { findAccessMetadataEntry, hasRecipientAccessMetadata } from "./recipient-access.js";

describe("findAccessMetadataEntry", () => {
  it("matches the reserved name without regard to ASCII case (APPNOTE §1.3)", () => {
    const entry = { filename: "meta-inf/access.nzip" };
    assert.equal(findAccessMetadataEntry([{ filename: "a.txt" }, entry]), entry);
    assert.equal(hasRecipientAccessMetadata([{ filename: "a.txt" }]), false);
  });

  it("rejects two entries that match", () => {
    assert.throws(() =>
      findAccessMetadataEntry([
        { filename: "META-INF/ACCESS.NZIP" },
        { filename: "META-INF/access.nzip" },
      ])
    );
  });
});
