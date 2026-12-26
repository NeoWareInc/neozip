import path from "path";
import { fileURLToPath } from "url";

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));

/** Package root (packages/neozip-mcp/) */
export const projectRoot = path.resolve(scriptsDir, "../..");

/** Scratch output for developer scripts (git-ignored). */
export const outputDir = path.join(projectRoot, "test/output");
