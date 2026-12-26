import type { FastMCP } from "@prefecthq/fastmcp-ts/server";
import { registerZipResources, type ZipResourceDeps } from "../resources/zip-resource.js";
import type { CapabilityScope } from "../security/capabilities.js";

export interface RegisterResourcesDeps extends ZipResourceDeps {
  server: FastMCP;
  capabilities: CapabilityScope;
}

export function registerResources(deps: RegisterResourcesDeps): void {
  const hasZipAccess =
    deps.capabilities.isToolEnabled("list") ||
    deps.capabilities.isToolEnabled("read_entry") ||
    deps.capabilities.isToolEnabled("info");

  if (!hasZipAccess) return;

  registerZipResources(deps.server, {
    sandbox: deps.sandbox,
    resourceLimiter: deps.resourceLimiter,
    config: deps.config,
  });
}
