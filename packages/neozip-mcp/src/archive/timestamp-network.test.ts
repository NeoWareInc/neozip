import assert from "node:assert/strict";
import {
  enrichTimestampMetadata,
  inferNetworkFromBatchId,
} from "./timestamp-network.js";

describe("inferNetworkFromBatchId", () => {
  it("maps base-sep batch IDs to base-sepolia", () => {
    assert.equal(
      inferNetworkFromBatchId("base-sep-v0.90-n58"),
      "base-sepolia"
    );
  });

  it("maps base batch IDs to base", () => {
    assert.equal(inferNetworkFromBatchId("base-v1.0-n1"), "base");
  });
});

describe("enrichTimestampMetadata", () => {
  it("fills chainId and network when metadata has unknown network", () => {
    const enriched = enrichTimestampMetadata(
      {
        digest: "abc",
        chainId: 0,
        network: "unknown",
        batchId: "base-sep-v0.90-n58",
      },
      "base-sepolia"
    );

    assert.equal(enriched.chainId, 84532);
    assert.equal(enriched.network, "Base Sepolia");
  });
});
