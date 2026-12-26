import * as fs from "fs";
import * as path from "path";
import { z } from "zod";
import {
  analyzeFiles,
  archiveInfo,
  createPrunedArchive,
  type AnalyzeReport,
  type ManifestEntry,
} from "neozip-prune";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { AuthGuard } from "../security/auth.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";
import { formatCaughtTokenServiceError } from "../connection/core.js";
import { expandPruneInputs } from "../prune/inputs.js";
import { formatPruneError } from "../prune/errors.js";
import { PRUNE_MERKLE_NOTE, readPruneManifest } from "../prune/detect.js";
import {
  preflightPrunedProof,
  pruneMerkleRoot,
  readPrunedSidecars,
  timestampPrunedArchive,
  tokenizePrunedArchive,
  verifyPrunedProofs,
  type PrunedProofResult,
} from "../prune/proofs.js";

const inputArg = z
  .union([z.string(), z.array(z.string()).min(1)])
  .describe(
    "File or directory path, or a list of them. Directories contribute every file below them."
  );

interface PruneDeps {
  sandbox: PathSandbox;
  resourceLimiter: ResourceLimiter;
  config: NeoZipMcpConfig;
  /** Wallet access for options.tokenize. */
  auth: AuthGuard;
}

async function runPrune(
  label: string,
  deps: PruneDeps,
  operation: () => Promise<unknown>
): Promise<ToolResult> {
  try {
    const value = await deps.resourceLimiter.withTimeout(operation, label);
    return successResult(JSON.stringify(value, null, 2));
  } catch (err) {
    return errorResult(formatPruneError(err));
  }
}

function toList(input: string | string[]): string[] {
  return Array.isArray(input) ? input : [input];
}

const TOP_PARTS = 20;

/** Library 1.0 defaults: PDF stream pruning and solid unpack (`matchMode` 0x04) are on. */
const PRUNE_DEFAULTS = { pdf: true, unpack: true } as const;

type PruneLibOptions = {
  pdf: boolean;
  unpack: boolean;
  threads?: number;
  maxMemberBytes?: number;
  maxInflatedBytes?: number;
};

function pruneLibOptions(opts: {
  pdf?: boolean;
  unpack?: boolean;
  threads?: number;
  maxMemberMb?: number;
  maxInflatedMb?: number;
} = {}): PruneLibOptions {
  return {
    pdf: opts.pdf ?? PRUNE_DEFAULTS.pdf,
    unpack: opts.unpack ?? PRUNE_DEFAULTS.unpack,
    ...(opts.threads !== undefined ? { threads: opts.threads } : {}),
    ...(opts.maxMemberMb !== undefined ? { maxMemberBytes: opts.maxMemberMb * 1024 * 1024 } : {}),
    ...(opts.maxInflatedMb !== undefined
      ? { maxInflatedBytes: opts.maxInflatedMb * 1024 * 1024 }
      : {}),
  };
}

function summarizeAnalysis(report: AnalyzeReport) {
  return {
    files: report.files,
    inputBytes: report.inputBytes,
    prunableBytes: report.prunableBytes,
    byType: report.byType,
    sharedParts: report.parts.filter((p) => p.duplicates > 0).slice(0, TOP_PARTS),
  };
}

// --- prune_analyze -----------------------------------------------------------

export const pruneAnalyzeParameters = z.object({
  input: inputArg,
});

export function executePruneAnalyze(
  args: z.infer<typeof pruneAnalyzeParameters>,
  deps: PruneDeps
): Promise<ToolResult> {
  return runPrune("prune_analyze", deps, async () => {
    const files = await expandPruneInputs(toList(args.input), deps.sandbox, deps.resourceLimiter);
    return summarizeAnalysis(analyzeFiles(files, pruneLibOptions()));
  });
}

// --- prune_create ------------------------------------------------------------

export const pruneCreateParameters = z.object({
  input: inputArg,
  output: z.string().describe("Output archive path; must end in .nzip."),
  options: z
    .object({
      level: z.number().int().min(1).max(22).optional().describe("zstd level for plain entries (default 7)."),
      verify: z.boolean().optional().describe("Rebuild and check every file after writing (default true)."),
      overwrite: z.boolean().optional().describe("Replace an existing output file (default false)."),
      dryRun: z.boolean().optional().describe("Analyze only; write nothing."),
      pdf: z
        .boolean()
        .optional()
        .describe("Part-prune PDF stream bodies (default true). Set false to store each PDF whole."),
      unpack: z
        .boolean()
        .optional()
        .describe(
          "Unpack Deflate/Flate members into the solid pack, matchMode 0x04 / manifest v3 (default true). Set false for PART_CRC32 sharing only (manifest v1)."
        ),
      threads: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe("Worker threads for preflate unpack (library default: min(8, cpus-1))."),
      maxMemberMb: z
        .number()
        .positive()
        .optional()
        .describe("Max compressed member size considered for unpack, in MiB (default 64)."),
      maxInflatedMb: z
        .number()
        .positive()
        .optional()
        .describe("Max inflated size per member, in MiB (default 256)."),
      timestamp: z
        .boolean()
        .optional()
        .describe(
          "Submit the archive Merkle root to the NeoZip Token Service and append META-INF/TS-SUBMIT.NZIP (needs a verified email from neozip-connect). Run upgrade_timestamped once the batch is confirmed. Exclusive with tokenize."
        ),
      tokenize: z
        .boolean()
        .optional()
        .describe(
          "Mint a token for the archive Merkle root from the connected wallet and append META-INF/TOKEN.NZIP (needs a wallet from neozip-connect). Exclusive with timestamp."
        ),
      tokenMode: z
        .enum(["default", "mint"])
        .optional()
        .describe(
          "With tokenize, when a token already exists for the Merkle root: default reuses one the wallet owns (else mints); mint always mints a new token."
        ),
      recipientEmail: z.string().optional().describe("Token Service email for timestamp (default: the neozip-connect profile)."),
      serverUrl: z.string().optional().describe("Token Service URL override for timestamp."),
      network: z.string().optional().describe("Network for timestamp / tokenize (default: the configured network)."),
    })
    .optional(),
});

function proofSummary(proof: PrunedProofResult) {
  return {
    ...proof,
    note:
      proof.kind === "timestamp"
        ? "Timestamp submitted. Run upgrade_timestamped on this archive once the Token Service batch is confirmed on-chain."
        : proof.reusedToken
          ? "Attached a token the wallet already owned for this Merkle root."
          : "Token minted and recorded in the archive.",
  };
}

function entrySummary(e: ManifestEntry) {
  return {
    name: e.name,
    size: e.size,
    mode: e.mode,
    storedSize: e.storedSize,
    restoredParts: e.restoredParts?.length ?? 0,
    ...(e.reason ? { reason: e.reason } : {}),
  };
}

export function executePruneCreate(
  args: z.infer<typeof pruneCreateParameters>,
  deps: PruneDeps
): Promise<ToolResult> {
  return runPrune("prune_create", deps, async () => {
    if (path.extname(args.output).toLowerCase() !== ".nzip") {
      throw new Error("prune_create output must end in .nzip");
    }
    const outputPath = await deps.sandbox.validatePath(args.output, true);
    const opts = args.options ?? {};
    if (opts.timestamp && opts.tokenize) {
      throw new Error(
        "timestamp and tokenize are mutually exclusive. Use tokenize for an on-chain token (META-INF/TOKEN.NZIP); to tokenize a timestamped archive later, use upgrade_timestamped then mint with input."
      );
    }
    if (opts.tokenMode && !opts.tokenize) {
      throw new Error("options.tokenMode applies only with options.tokenize.");
    }
    const proofKind = opts.tokenize ? "token" : opts.timestamp ? "timestamp" : null;
    const files = await expandPruneInputs(
      toList(args.input),
      deps.sandbox,
      deps.resourceLimiter,
      outputPath
    );

    if (opts.dryRun) {
      return {
        dryRun: true,
        output: outputPath,
        ...(proofKind ? { proof: `${proofKind} skipped (dry run)` } : {}),
        ...summarizeAnalysis(analyzeFiles(files, pruneLibOptions(opts))),
      };
    }

    if (fs.existsSync(outputPath) && !opts.overwrite) {
      throw new Error(`Output already exists: ${outputPath} (set options.overwrite to replace it)`);
    }
    if (proofKind) {
      // Fail before anything is written when the network or neozip-connect setup cannot support the proof.
      const notReady = preflightPrunedProof(proofKind, deps.config, deps.auth, opts);
      if (notReady) throw new Error(notReady);
    }
    await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });

    // A proof binds the archive Merkle root, which needs every file's SHA-256 (always stored here).
    const result = await createPrunedArchive(outputPath, files, {
      ...pruneLibOptions(opts),
      level: opts.level ?? 7,
      verify: opts.verify ?? true,
      sha256: true,
    });

    let proof: PrunedProofResult | undefined;
    if (proofKind) {
      try {
        const { root } = await pruneMerkleRoot(outputPath);
        if (!root) throw new Error("The archive has no content entries to bind a proof to.");
        const proofOptions = {
          network: opts.network,
          recipientEmail: opts.recipientEmail,
          serverUrl: opts.serverUrl,
          tokenMode: opts.tokenMode,
          merkleRoot: root,
        };
        proof = await deps.resourceLimiter.withTimeout(
          () =>
            proofKind === "token"
              ? tokenizePrunedArchive(outputPath, deps.auth, deps.config, proofOptions)
              : timestampPrunedArchive(outputPath, deps.config, proofOptions),
          "prune_create"
        );
      } catch (err) {
        throw new Error(
          `${outputPath} was written, but the ${proofKind} failed: ${formatCaughtTokenServiceError(err, deps.config.tokenServiceUrl)}`
        );
      }
    }

    return {
      output: result.path,
      archiveSize: result.archiveSize,
      inputBytes: result.inputBytes,
      savedPercent:
        result.inputBytes > 0
          ? Number(((1 - result.archiveSize / result.inputBytes) * 100).toFixed(1))
          : 0,
      prunedItems: result.prunedItems,
      prunedItemBytes: result.prunedItemBytes,
      skeletonBytes: result.skeletonBytes,
      plainBytes: result.plainBytes,
      formatVersion: result.manifest.version,
      matchMode: result.manifest.matchMode,
      ...(result.manifest.flatePack
        ? {
            flatePack: {
              chunks: result.manifest.flatePack.chunks,
              compressedSize: result.manifest.flatePack.compressedSize,
              uncompressedSize: result.manifest.flatePack.uncompressedSize,
            },
          }
        : {}),
      verified: opts.verify ?? true,
      entries: result.manifest.entries.map(entrySummary),
      ...(proof ? { proof: proofSummary(proof) } : {}),
      note: "Method 208 entries need neozip-prune (neozip-mcp, neozip CLI) to extract; other unzip tools cannot read them.",
    };
  });
}

// --- prune_info --------------------------------------------------------------

/**
 * Which Token Service proof the archive carries and whether it is bound to the current
 * content. Offline: the Token Service and chain are not asked (use verify for that).
 * Archives without a proof are not rebuilt.
 */
async function offlineProof(archivePath: string) {
  const sidecars = readPrunedSidecars(archivePath);
  if (!sidecars.submit && !sidecars.timestamp && !sidecars.token) return null;
  const res = await verifyPrunedProofs(archivePath, { online: false });
  return {
    kind: res.kind,
    status: res.status,
    merkleMatch: res.merkle.match,
    merkleRoot: res.merkle.root ?? null,
    note: "Offline check of the sidecar against the rebuilt files. Use verify to ask the Token Service / chain.",
  };
}

export const pruneInfoParameters = z.object({
  input: z.string().describe("Path to an archive (.nzip / .zip)."),
});

export function executePruneInfo(
  args: z.infer<typeof pruneInfoParameters>,
  deps: PruneDeps
): Promise<ToolResult> {
  return runPrune("prune_info", deps, async () => {
    const archivePath = await deps.sandbox.validatePath(args.input);
    await deps.resourceLimiter.checkFileSize(archivePath);
    const info = readPruneManifest(archivePath) ? archiveInfo(archivePath) : null;
    if (!info?.manifest) {
      return {
        pruned: false,
        path: archivePath,
        message: "No META-INF/PRUNE.NZIP manifest: this is a regular archive. Use info / list instead.",
      };
    }
    return {
      pruned: true,
      path: archivePath,
      archiveSize: info.archiveSize,
      totalSize: info.totalSize,
      formatVersion: info.manifest.version,
      matchMode: info.manifest.matchMode,
      createdAt: info.manifest.createdAt,
      tool: info.manifest.tool,
      prunedItems: info.prunedItems,
      prunedItemBytes: info.prunedItemBytes,
      ...(info.manifest.flatePack
        ? {
            flatePack: {
              chunks: info.manifest.flatePack.chunks,
              compressedSize: info.manifest.flatePack.compressedSize,
              uncompressedSize: info.manifest.flatePack.uncompressedSize,
            },
          }
        : {}),
      entries: info.entries,
      proof: await offlineProof(archivePath),
      note: PRUNE_MERKLE_NOTE,
    };
  });
}
