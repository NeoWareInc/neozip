import assert from "node:assert/strict";
import { nextConnectCommand } from "./phase.js";

describe("connection/phase nextConnectCommand", () => {
  it("returns verify command when email is known", () => {
    assert.equal(
      nextConnectCommand("email_unverified", { email: "user@example.com" }),
      "neozip-connect verify --email user@example.com --code 123456"
    );
  });

  it("returns phone verify when phone is known", () => {
    assert.equal(
      nextConnectCommand("phone_required", { phoneE164: "+14155551234" }),
      "neozip-connect phone verify --phone +14155551234 --code 123456"
    );
  });

  it("returns finish for wallet_unlinked", () => {
    assert.equal(nextConnectCommand("wallet_unlinked"), "neozip-connect finish");
  });

  it("returns undefined when ready", () => {
    assert.equal(nextConnectCommand("ready"), undefined);
  });
});
