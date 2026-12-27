import { Client } from "@prefecthq/fastmcp-ts/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../config/index.js";
import { CapabilityScope } from "../security/capabilities.js";
import { createServer } from "../server.js";
import type { ToolGroup } from "../types/index.js";

const ALL_GROUPS: ToolGroup[] = ["zip", "blockchain", "account", "wiki", "prune", "readonly"];

describe("published tool schemas", () => {
  let client: Client;

  beforeEach(async () => {
    client = new Client(createServer({ ...loadConfig(), capabilities: ALL_GROUPS }));
    await client.connect();
  });

  afterEach(async () => {
    await client.close();
  });

  // When the server library cannot convert a schema it publishes a bare
  // { type: "object" }, so clients cannot see any parameter.
  it("describes the parameters of every tool", async () => {
    const tools = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      new CapabilityScope(ALL_GROUPS).getEnabledTools().sort()
    );
    const undescribed = tools.filter((t) => t.inputSchema.properties === undefined);
    expect(undescribed.map((t) => t.name)).toEqual([]);
  });

  it("marks required parameters, and not ones with a default", async () => {
    const tools = await client.listTools();
    const schemaOf = (name: string) => tools.find((t) => t.name === name)?.inputSchema;

    expect(schemaOf("read_entry")).toMatchObject({
      required: ["input", "entryPath"],
      properties: { input: { type: "string" }, offset: { type: "number", minimum: 0 } },
    });

    const compress = schemaOf("compress");
    expect(compress?.required).toEqual(["input", "output"]);
    expect(compress?.properties?.options).toMatchObject({
      properties: { method: { enum: ["deflate", "zstd", "store"], default: "zstd" } },
    });
    expect(compress?.properties?.options).not.toHaveProperty("required");
  });

  it("names the parameter in a validation error", async () => {
    const call = client.callTool("read_entry", { input: "a.zip" });
    await expect(call).rejects.toThrow(/entryPath/);
  });
});
