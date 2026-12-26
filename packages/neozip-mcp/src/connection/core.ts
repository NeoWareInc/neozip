import { configureConnectCore } from "neozip-connect-core";

configureConnectCore({
  product: "mcp",
  commandName: "neozip-connect",
  allowTokenServiceUrlEnv: true,
});

export * from "neozip-connect-core";
