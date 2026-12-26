import { ZipkitMinter } from "neozip-blockchain";

export interface MintArchiveOptions {
  walletPrivateKey: string;
  network: string;
  debug?: boolean;
  /** Suppress neozip-blockchain progress dots on stdout (default true). */
  suppressProgress?: boolean;
}

export interface MintArchiveResult {
  mintingResult: {
    success: boolean;
    message: string;
    tokenId?: string;
    transactionHash?: string;
    blockNumber?: number;
  };
  tokenMetadata?: Record<string, unknown>;
}

export function suppressMinterStdoutProgress(): () => void {
  const rawStdoutWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = function (
    chunk: string | Uint8Array,
    encodingOrCb?: BufferEncoding | ((err?: Error | null) => void),
    cb?: (err?: Error | null) => void
  ): boolean {
    const text =
      typeof chunk === "string" ? chunk : Buffer.from(chunk).toString();
    if (
      text.includes("Waiting for confirmation") ||
      text.includes("⏳") ||
      text === "."
    ) {
      const done =
        typeof encodingOrCb === "function"
          ? encodingOrCb
          : typeof cb === "function"
            ? cb
            : undefined;
      if (done) process.nextTick(() => done());
      return true;
    }
    return (rawStdoutWrite as typeof process.stdout.write)(
      chunk,
      encodingOrCb as BufferEncoding,
      cb
    );
  };
  return () => {
    process.stdout.write = rawStdoutWrite;
  };
}

async function forceCloseProvider(minter: ZipkitMinter): Promise<void> {
  try {
    minter.destroy();
  } catch {
    // ignore cleanup errors
  }

  const provider = (minter as unknown as { provider?: { destroy?: () => unknown } })
    .provider;
  if (provider?.destroy) {
    await Promise.resolve(provider.destroy());
  }
}

export async function mintArchiveToken(
  merkleRoot: string,
  options: MintArchiveOptions
): Promise<MintArchiveResult> {
  const minter = new ZipkitMinter(merkleRoot, {
    walletPrivateKey: options.walletPrivateKey,
    network: options.network,
    debug: options.debug ?? false,
  });

  const restoreStdout =
    options.suppressProgress !== false
      ? suppressMinterStdoutProgress()
      : undefined;

  try {
    if (!options.debug) {
      console.error("Minting on-chain (submitting transaction)...");
    }
    const result = await minter.completeMinting();
    return {
      mintingResult: result.mintingResult,
      tokenMetadata: result.tokenMetadata as Record<string, unknown> | undefined,
    };
  } finally {
    restoreStdout?.();
    await forceCloseProvider(minter);
  }
}
