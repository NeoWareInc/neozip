import assert from "node:assert/strict";
import { formatTokenServiceFetchError } from "./token-service-fetch.js";

describe("util/token-service-fetch", () => {
  it("formatTokenServiceFetchError explains unreachable local service", () => {
    const err = Object.assign(new TypeError("fetch failed"), {
      cause: { code: "ECONNREFUSED" },
    });
    const message = formatTokenServiceFetchError("http://localhost:14789", err);
    assert.match(message, /unreachable at http:\/\/localhost:14789/);
    assert.match(message, /Is it running/);
  });

  it("formatTokenServiceFetchError preserves other errors", () => {
    const message = formatTokenServiceFetchError(
      "https://testnet.token-service.neozip.io",
      new Error("timeout")
    );
    assert.match(message, /request failed/);
    assert.match(message, /timeout/);
  });
});
