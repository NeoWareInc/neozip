import "./load-env.js";
import { loadConfig } from "./config/index.js";
import { createServer } from "./server.js";
import { logStartupSummary } from "./startup-summary.js";
import { assertAccountReadyForStartup } from "./startup-account-gate.js";

// MCP over stdio: only JSON-RPC must go to stdout.
const rawStdoutWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = function (
  chunk: string | Uint8Array,
  encodingOrCb?: BufferEncoding | ((err?: Error | null) => void),
  cb?: (err?: Error | null) => void
): boolean {
  const buf = typeof chunk === "string" ? chunk : chunk.toString();
  const isJsonRpc =
    buf.trimStart().startsWith("{") && buf.includes('"jsonrpc"');
  if (isJsonRpc) {
    return (rawStdoutWrite as typeof process.stdout.write)(
      chunk,
      encodingOrCb as BufferEncoding,
      cb
    );
  }
  const done =
    typeof encodingOrCb === "function"
      ? encodingOrCb
      : typeof cb === "function"
        ? cb
        : undefined;
  const ok = process.stderr.write(
    chunk,
    typeof encodingOrCb === "function"
      ? undefined
      : (encodingOrCb as BufferEncoding),
    done
  );
  if (!ok && done)
    process.nextTick(() => (done as (err?: Error | null) => void)());
  return ok;
};

const config = loadConfig();

if (config.capabilitiesMode === "auto") {
  console.error(
    `[neozip-mcp] Capabilities (auto): ${config.capabilities.join(", ")}`
  );
}

if (config.debug) {
  console.error(`[neozip-mcp] Config: capabilities=${config.capabilities.join(",")}`);
  console.error(`[neozip-mcp] Sandbox paths: ${config.sandboxPaths.join(", ")}`);
  console.error(`[neozip-mcp] Rate limits: zip=${config.rateLimit}/min, blockchain=${config.blockchainRateLimit}/min`);
}

async function main() {
  await assertAccountReadyForStartup(config);
  await logStartupSummary(config);

  const server = createServer(config);
  await server.run({ transport: "stdio" });
  console.error("[neozip-mcp] Server ready (stdio)");
}

main().catch((err) => {
  console.error(
    `[neozip-mcp] Fatal: ${err instanceof Error ? err.message : String(err)}`
  );
  process.exit(1);
});
