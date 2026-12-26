import * as fs from "fs";
import { z } from "zod";
import { ethers } from "ethers";
import * as neoBlockchainNs from "neozip-blockchain";
const neoBlockchain = neoBlockchainNs as any;
import { mintArchiveToken } from "../archive/mint-archive.js";
import { readPruneManifest } from "../prune/detect.js";
import { mintPrunedZip, readPrunedSidecars } from "../prune/proofs.js";
import type { AuthGuard } from "../security/auth.js";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { requireWalletForBlockchain } from "../token-service/require-configured.js";
import { formatLowBalanceFundingHint, isLowWalletBalance } from "./fund-wallet.js";
import { checkNetworkForOrigin } from "../connection/core.js";
import { formatCaughtTokenServiceError } from "../connection/core.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

const { getNetworkByName } = neoBlockchain as {
  getNetworkByName: (name: string) => { rpcUrls?: string[] } | null;
};

/** Best-effort native-balance probe; returns true when the wallet looks underfunded. */
async function walletLooksUnderfunded(
  walletKey: string,
  network: string
): Promise<boolean> {
  try {
    const contractConfig = getNetworkByName(network);
    const rpc = contractConfig?.rpcUrls?.[0];
    if (!rpc) return false;
    const wallet = new ethers.Wallet(walletKey);
    const provider = new ethers.JsonRpcProvider(rpc);
    const balance = await provider.getBalance(wallet.address);
    return isLowWalletBalance(ethers.formatEther(balance));
  } catch {
    return false;
  }
}

export const mintParameters = z.object({
  merkleRoot: z
    .string()
    .optional()
    .describe("Archive Merkle root to mint (64 hex digits). Give this or input."),
  input: z
    .string()
    .optional()
    .describe(
      "Pruned archive with a confirmed timestamp (META-INF/TIMESTAMP.NZIP). Mints a TimestampProofNFT and writes a copy with META-INF/TOKEN.NZIP. Give this or merkleRoot."
    ),
  output: z
    .string()
    .optional()
    .describe("Output archive for input (default <name>-nft.nzip). The input is never modified."),
  options: z
    .object({
      network: z.string().optional(),
      overwrite: z.boolean().optional(),
    })
    .optional(),
});

function defaultNftPath(inputPath: string): string {
  return inputPath.replace(/(\.nzip|\.zip)$/i, "-nft$1");
}

export async function executeMint(
  args: z.infer<typeof mintParameters>,
  auth: AuthGuard,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig,
  defaultNetwork: string,
  sandbox?: PathSandbox
): Promise<ToolResult> {
  try {
    if (args.merkleRoot && args.input) {
      return errorResult("Pass either merkleRoot or input, not both.");
    }
    if (!args.merkleRoot && !args.input) {
      return errorResult("merkleRoot (or a pruned archive as input) is required.");
    }

    let inputPath: string | undefined;
    if (args.input) {
      if (!sandbox) return errorResult("mint with input is not available on this server.");
      inputPath = await sandbox.validatePath(args.input);
      await resourceLimiter.checkFileSize(inputPath);
      if (!readPruneManifest(inputPath)) {
        return errorResult(
          "mint with input supports pruned archives (META-INF/PRUNE.NZIP). For other archives, pass the Merkle root from info as merkleRoot."
        );
      }
      // Cheap sidecar checks first: they need no wallet or network.
      const sidecars = readPrunedSidecars(inputPath);
      if (!sidecars.timestamp && !sidecars.submit) {
        return errorResult(
          "No Token Service timestamp found in the archive. Timestamp it first (stamp, or prune_create options.timestamp), or tokenize it directly with prune_create options.tokenize; to mint a bare Merkle root, pass merkleRoot."
        );
      }
      if (!sidecars.timestamp) {
        return errorResult(
          "Archive must have a confirmed timestamp (META-INF/TIMESTAMP.NZIP). Run upgrade_timestamped first."
        );
      }
    }

    const preflight = requireWalletForBlockchain("mint", config, auth);
    if (preflight) return errorResult(preflight);

    const walletKey = auth.requireWalletKey();
    const network = args.options?.network || defaultNetwork;
    const networkCheck = checkNetworkForOrigin(network, config.tokenServiceUrl ?? undefined);
    if (!networkCheck.ok) {
      return errorResult(networkCheck.message);
    }

    let outputPath: string | undefined;
    if (inputPath) {
      outputPath = args.output
        ? await sandbox!.validatePath(args.output, true)
        : defaultNftPath(inputPath);
      if (fs.existsSync(outputPath) && !args.options?.overwrite) {
        return errorResult(
          `Output file ${outputPath} already exists. Set options.overwrite: true to overwrite.`
        );
      }
    }

    const underfunded = await walletLooksUnderfunded(walletKey, network);
    const mintFailure = (mintErr: unknown): ToolResult => {
      const msg = formatCaughtTokenServiceError(mintErr, config.tokenServiceUrl);
      const looksLikeGas =
        underfunded || /insufficient funds|insufficient balance|exceeds the balance/i.test(msg);
      return errorResult(looksLikeGas ? `${msg}\n\n${formatLowBalanceFundingHint()}` : msg);
    };

    if (inputPath && outputPath) {
      let minted: Awaited<ReturnType<typeof mintPrunedZip>>;
      try {
        minted = await resourceLimiter.withTimeout(
          () => mintPrunedZip(inputPath!, outputPath!, auth, config, { network }),
          "mint"
        );
      } catch (mintErr) {
        return mintFailure(mintErr);
      }
      const lines: string[] = [
        "NFT minting completed successfully (pruned archive).",
        `Output: ${minted.outputPath}`,
        "Archive type: tokenized (META-INF/TOKEN.NZIP embedded, META-INF/TIMESTAMP.NZIP kept)",
        `Token ID: ${minted.tokenId}`,
      ];
      if (minted.alreadyMinted) lines.push("Reused the token already minted for this Merkle root.");
      if (minted.transactionHash) lines.push(`Transaction: ${minted.transactionHash}`);
      if (minted.blockNumber != null) lines.push(`Block: ${minted.blockNumber}`);
      lines.push(`Network: ${minted.network}`);
      lines.push(`Contract: ${minted.contractAddress}`);
      lines.push(`Merkle root: ${minted.merkleRoot}`);
      return successResult(lines.join("\n"));
    }

    const merkleRoot = args.merkleRoot!;
    let result: Awaited<ReturnType<typeof mintArchiveToken>>;
    try {
      result = await resourceLimiter.withTimeout(async () => {
        return mintArchiveToken(merkleRoot, {
          walletPrivateKey: walletKey,
          network,
        });
      }, "mint");
    } catch (mintErr) {
      return mintFailure(mintErr);
    }

    const lines: string[] = [];
    lines.push("NFT minting completed successfully.");
    const mintResult = result.mintingResult;
    if (mintResult.tokenId) lines.push(`Token ID: ${mintResult.tokenId}`);
    if (mintResult.transactionHash)
      lines.push(`Transaction: ${mintResult.transactionHash}`);
    lines.push(`Network: ${network}`);
    lines.push(`Merkle root: ${merkleRoot}`);

    return successResult(lines.join("\n"));
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
