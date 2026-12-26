/**
 * Ask sample questions of a .zipwiki package through the neozip-mcp wiki_*
 * tool handlers (same code path as MCP tool calls).
 *
 *   pnpm test:wiki:ask                          # sample questions, earnings-2025.zipwiki
 *   pnpm test:wiki:ask "Uber gross bookings"    # your own question(s)
 *   WIKI_PACKAGE=path/to/other.zipwiki pnpm test:wiki:ask "question"
 */
import path from "path";
import { PathSandbox } from "../../src/security/sandbox.js";
import { ResourceLimiter } from "../../src/security/resource-limiter.js";
import { fixture, testConfig } from "neozip-test-kit";
import type { NeoZipMcpConfig, ToolResult } from "../../src/types/index.js";
import { executeWikiOpen, executeWikiQuery } from "../../src/tools/wiki.js";
import { projectRoot } from "./paths.js";

const SAMPLE_QUESTIONS = [
  "What was Microsoft's total revenue?",
  "Apple iPhone net sales",
  "How much bitcoin does Coinbase hold?",
  "Palantir government revenue growth",
  "Alphabet Google Cloud operating income",
];

const pkg = path.resolve(
  process.env.WIKI_PACKAGE ?? fixture("zipwiki/earnings-2025.zipwiki")
);
const questions = process.argv.slice(2).length > 0 ? process.argv.slice(2) : SAMPLE_QUESTIONS;
const limit = Number(process.env.WIKI_LIMIT ?? 3);

const deps = {
  sandbox: new PathSandbox([projectRoot, path.dirname(pkg)]),
  resourceLimiter: new ResourceLimiter(500 * 1024 * 1024, 10_000, 120),
  config: testConfig<NeoZipMcpConfig>("mcp", { sandboxPaths: [projectRoot, path.dirname(pkg)] }),
};

function unwrap(result: ToolResult): any {
  const text = result.content[0].text;
  if (text.startsWith("Error:")) {
    console.error(text);
    process.exit(1);
  }
  return JSON.parse(text);
}

function oneLine(s: string, max: number): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

const opened = unwrap(await executeWikiOpen({ package: pkg }, deps));
console.log(`Package: ${path.relative(projectRoot, pkg)}`);
console.log(
  `  ${opened.primaryCount} documents, ${opened.okf?.conceptCount ?? 0} OKF concepts, ${opened.parsedCount ?? 0} parsed`
);
if (opened.digest) console.log(`  ${oneLine(opened.digest, 240)}`);

for (const question of questions) {
  console.log(`\nQ: ${question}`);
  const result = unwrap(
    await executeWikiQuery({ package: pkg, query: question, limit, readTopK: 0 }, deps)
  );
  if (result.hits.length === 0) {
    console.log("  (no hits)");
    continue;
  }
  result.hits.forEach((hit: any, i: number) => {
    console.log(`  ${i + 1}. [${hit.kind}] ${hit.title ?? hit.path}  (score ${hit.score})`);
    if (hit.snippet) console.log(`     ${oneLine(hit.snippet, 260)}`);
    const hint = hit.readHints?.okfStem
      ? `wiki_read okf="${hit.readHints.okfStem}"`
      : hit.readHints?.parsedName
        ? `wiki_read parsed="${hit.readHints.parsedName}"`
        : `wiki_read path="${hit.path}"`;
    console.log(`     next: ${hint}`);
  });
}
