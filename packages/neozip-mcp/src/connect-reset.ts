#!/usr/bin/env node
import * as fs from "node:fs";
import "./load-env.js";
import { resetConnectionStore } from "./connection/core.js";

function main() {
  const force = process.argv.includes("--force") || process.argv.includes("-f");
  if (!force && process.stdin.isTTY) {
    console.error(
      "This removes all NeoZip connection data on this machine (credentials and onboarding state)."
    );
    console.error("Re-run with --force to confirm.\n");
    console.error("  neozip-connect");
    console.error("  # or: pnpm connect:reset --force / neozip-connect reset --force");
    process.exit(1);
  }

  const result = resetConnectionStore();
  const lines: string[] = ["NeoZip connection data removed:"];

  lines.push(
    result.removedConnection
      ? `  ${result.connectionDir}`
      : `  (not found) ${result.connectionDir}`
  );
  lines.push(
    result.removedLegacy
      ? `  ${result.legacyMcpDir} (legacy)`
      : `  (not found) ${result.legacyMcpDir}`
  );

  if (!result.removedConnection && !result.removedLegacy) {
    lines.push("\nNothing to remove. Run neozip-connect to set up.");
  } else {
    lines.push("\nRun neozip-connect (or pnpm connect) to set up again.");
    lines.push("Reload MCP in Cursor Settings after setup completes.");
  }

  console.error(lines.join("\n"));
}

main();
