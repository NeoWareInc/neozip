/**
 * End-to-end neozip-prune sample through the neozip-mcp tool handlers
 * (same code path as MCP tool calls): build three .docx-style files that share
 * styles, a font and a theme, then prune_analyze → prune_create → prune_info →
 * test → extract and compare bytes.
 *
 *   pnpm test:prune:sample
 *   pnpm test:prune:sample path/to/a.docx path/to/b.docx   # your own files
 *
 * It also shows the archive Merkle root and an offline proof check. With
 * PRUNE_SAMPLE_PROOF=timestamp|token it adds a LIVE prune_create timestamp/tokenize
 * of the same files, then verify and test (needs `neozip-connect`; a timestamp
 * can be upgraded later with upgrade_timestamped):
 *
 *   pnpm test:prune:sample:timestamp
 *   pnpm test:prune:sample:token
 */
import * as fs from "fs";
import * as path from "path";
import "../../src/load-env.js";
import { loadConfig } from "../../src/config/index.js";
import { writeProofSidecars } from "neozip-prune/blockchain";
import { buildTokenSidecar } from "neozip-blockchain/sidecars";
import { AuthGuard } from "../../src/security/auth.js";
import { PathSandbox } from "../../src/security/sandbox.js";
import { ResourceLimiter } from "../../src/security/resource-limiter.js";
import { testConfig, writeSampleDocs } from "neozip-test-kit";
import type { NeoZipMcpConfig, ToolResult } from "../../src/types/index.js";
import { executePruneAnalyze, executePruneCreate, executePruneInfo } from "../../src/tools/prune.js";
import { executeTest } from "../../src/tools/test.js";
import { executeExtract } from "../../src/tools/extract.js";
import { executeInfo } from "../../src/tools/info.js";
import { executeVerify } from "../../src/tools/verify.js";
import { outputDir, projectRoot } from "./paths.js";

const work = path.join(outputDir, "prune-sample");
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });

const userFiles = process.argv.slice(2).map((f) => path.resolve(f));
const inputs = userFiles.length > 0 ? userFiles : writeSampleDocs(path.join(work, "docs"), 3);
const roots = [projectRoot, work, ...userFiles.map((f) => path.dirname(f))];

const sandbox = new PathSandbox(roots);
const limiter = new ResourceLimiter(1024 * 1024 * 1024, 100_000, 300);
const liveProof = process.env.PRUNE_SAMPLE_PROOF as "timestamp" | "token" | undefined;
if (liveProof && liveProof !== "timestamp" && liveProof !== "token") {
  console.error('PRUNE_SAMPLE_PROOF must be "timestamp" or "token"');
  process.exit(1);
}
// The live proof uses your neozip-connect setup; everything else runs on an inert test config.
const config = liveProof ? { ...loadConfig(), sandboxPaths: roots } : testConfig<NeoZipMcpConfig>("mcp", { sandboxPaths: roots });
const deps = { sandbox, resourceLimiter: limiter, config, auth: new AuthGuard(config) };

function unwrap(result: ToolResult): string {
  const text = result.content[0].text;
  if (text.startsWith("Error:")) {
    console.error(text);
    process.exit(1);
  }
  return text;
}

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;

const analysis = JSON.parse(unwrap(await executePruneAnalyze({ input: inputs }, deps)));
console.log(`prune_analyze: ${analysis.files.length} files, ${kb(analysis.inputBytes)}, prunable ${kb(analysis.prunableBytes)}`);
for (const p of analysis.sharedParts.slice(0, 5)) {
  console.log(`  shared ${p.name} ×${p.count} (${kb(p.duplicateBytes)} duplicated)`);
}

const archive = path.join(work, "sample.nzip");
const created = JSON.parse(unwrap(await executePruneCreate({ input: inputs, output: archive }, deps)));
console.log(
  `\nprune_create: ${kb(created.inputBytes)} → ${kb(created.archiveSize)} (${created.savedPercent}% smaller), ${created.prunedItems} shared parts, verified=${created.verified}`
);

const info = JSON.parse(unwrap(await executePruneInfo({ input: archive }, deps)));
console.log(`\nprune_info: format v${info.formatVersion}, ${info.entries.length} entries, ${info.prunedItems} shared parts`);

console.log(`\ntest:\n${unwrap(await executeTest({ input: archive }, sandbox, limiter, config))}`);

const dest = path.join(work, "restored");
console.log(`\nextract: ${unwrap(await executeExtract({ input: archive, output: dest }, sandbox, limiter, config))}`);

let identical = 0;
for (const f of inputs) {
  const restored = path.join(dest, path.basename(f));
  if (fs.existsSync(restored) && fs.readFileSync(restored).equals(fs.readFileSync(f))) identical++;
}
console.log(`\nByte-identical: ${identical}/${inputs.length}`);
if (identical !== inputs.length) process.exit(1);

// The Merkle root is the standard v1 root over the rebuilt files (equal to a regular ZIP of the same files).
const manifest = JSON.parse(unwrap(await executeInfo({ input: archive, options: { format: "json" } }, sandbox, limiter, config)));
console.log(`\nMerkle root (rebuilt files): ${manifest.merkleRoot}`);

// Offline proof demo: bind a token sidecar to the root in place, then to another archive's content (mismatch).
const proofDemo = path.join(work, "sample-proof-demo.nzip");
fs.copyFileSync(archive, proofDemo);
writeProofSidecars(proofDemo, {
  add: [buildTokenSidecar({ tokenId: "1", merkleRoot: "ab".repeat(32), network: "base-sepolia" })],
});
const demo = JSON.parse(unwrap(await executePruneInfo({ input: proofDemo }, deps)));
console.log(`Sidecar for other content -> proof.status=${demo.proof.status} (merkleMatch=${demo.proof.merkleMatch})`);

if (liveProof) {
  const proofArchive = path.join(work, `sample-${liveProof}.nzip`);
  const options = liveProof === "token" ? { tokenize: true } : { timestamp: true };
  const live = JSON.parse(
    unwrap(await executePruneCreate({ input: inputs, output: proofArchive, options: { ...options, overwrite: true } }, deps))
  );
  console.log(`\nprune_create (${liveProof}): ${JSON.stringify(live.proof, null, 2)}`);
  console.log(`\nverify:\n${unwrap(await executeVerify({ input: proofArchive }, sandbox, limiter, config))}`);
  console.log(`\ntest:\n${unwrap(await executeTest({ input: proofArchive }, sandbox, limiter, config))}`);
  if (liveProof === "timestamp") {
    console.log("\nNext: once the Token Service batch is confirmed, run upgrade_timestamped on this archive.");
  }
}
