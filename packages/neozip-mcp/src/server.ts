import { FastMCP } from "@prefecthq/fastmcp-ts/server";
import type { NeoZipMcpConfig } from "./types/index.js";
import { PathSandbox } from "./security/sandbox.js";
import { CapabilityScope } from "./security/capabilities.js";
import { RateLimiter } from "./security/rate-limiter.js";
import { ResourceLimiter } from "./security/resource-limiter.js";
import { AuthGuard } from "./security/auth.js";
import { registerTools } from "./register/tools.js";
import { registerResources } from "./register/resources.js";

export function createServer(config: NeoZipMcpConfig): FastMCP {
  const server = new FastMCP({
    name: "NeoZip MCP Server",
    version: "1.99.0",
  });

  const sandbox = new PathSandbox(config.sandboxPaths);
  const capabilities = new CapabilityScope(config.capabilities);
  const rateLimiter = new RateLimiter(config.rateLimit, config.blockchainRateLimit);
  const resourceLimiter = new ResourceLimiter(
    config.maxFileSize,
    config.maxEntries,
    config.timeoutSeconds
  );
  const auth = new AuthGuard(config);

  const deps = {
    server,
    config,
    capabilities,
    rateLimiter,
    sandbox,
    resourceLimiter,
    auth,
  };

  registerTools(deps);
  registerResources(deps);

  return server;
}
