import * as neoBlockchainNs from "neozip-blockchain";
const neoBlockchain = neoBlockchainNs as any;
const { getChainIdByName, getNetworkByName, getContractConfig } = neoBlockchain;

export interface TimestampMetadataLike {
  digest?: string;
  chainId?: number;
  network?: string;
  contractAddress?: string;
  batchId?: string;
  [key: string]: unknown;
}

/** Infer network slug from Token Service batch IDs like `base-sep-v0.90-n58`. */
export function inferNetworkFromBatchId(batchId?: string): string | null {
  if (!batchId) return null;
  const slug = batchId.split("-")[0]?.toLowerCase();
  if (slug === "base" && batchId.toLowerCase().includes("sep")) {
    return "base-sepolia";
  }
  if (slug === "base") return "base";
  if (slug === "eth" && batchId.toLowerCase().includes("sep")) {
    return "sepolia";
  }
  if (slug === "eth") return "mainnet";
  return slug || null;
}

export function resolveTimestampNetwork(
  metadata: TimestampMetadataLike,
  configNetwork: string,
  networkOverride?: string
): string {
  if (networkOverride) return networkOverride;
  if (metadata.network && metadata.network !== "unknown") {
    const byDisplay = getNetworkByName(metadata.network);
    if (byDisplay?.nameAliases?.length) {
      return configNetwork || byDisplay.nameAliases[0];
    }
    return metadata.network;
  }
  return inferNetworkFromBatchId(metadata.batchId) || configNetwork;
}

export function enrichTimestampMetadata<T extends TimestampMetadataLike>(
  metadata: T,
  configNetwork: string,
  networkOverride?: string
): T {
  const networkSlug = resolveTimestampNetwork(
    metadata,
    configNetwork,
    networkOverride
  );
  const chainId = getChainIdByName(networkSlug);
  const networkConfig = getNetworkByName(networkSlug);
  const contractConfig = chainId ? getContractConfig(chainId) : null;

  const enriched = { ...metadata };

  if (chainId && (!enriched.chainId || enriched.chainId === 0)) {
    enriched.chainId = chainId;
  }

  if (
    networkConfig?.network &&
    (!enriched.network || enriched.network === "unknown")
  ) {
    enriched.network = networkConfig.network;
  }

  if (!enriched.contractAddress && contractConfig?.address) {
    enriched.contractAddress = contractConfig.address;
  } else if (
    !enriched.contractAddress &&
    networkConfig?.registryAddress
  ) {
    enriched.contractAddress = networkConfig.registryAddress;
  }

  return enriched;
}
