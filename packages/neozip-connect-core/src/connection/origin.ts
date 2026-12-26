/** Default token service when none is configured. */
export const NEOZIP_TOKEN_SERVICE_DEFAULT_URL =
  "https://testnet.token-service.neozip.io";

/** Local token service URL for development. */
export const NEOZIP_TOKEN_SERVICE_LOCALHOST = "http://localhost:14789";

/** Production token service URL. */
export const NEOZIP_TOKEN_SERVICE_PRODUCTION_URL =
  "https://token-service.neozip.io";

/** Base Sepolia — default chain for testnet / local / unknown origins. */
export const DEFAULT_TOKEN_SERVICE_CHAIN_ID = 84532;

/** Base Mainnet — production Token Service chain. */
export const PRODUCTION_TOKEN_SERVICE_CHAIN_ID = 8453;

export const NETWORK_NAME_BY_CHAIN_ID: Record<number, string> = {
  [DEFAULT_TOKEN_SERVICE_CHAIN_ID]: "base-sepolia",
  [PRODUCTION_TOKEN_SERVICE_CHAIN_ID]: "base-mainnet",
};

export interface TokenServicePreset {
  name: string;
  url: string;
  description: string;
}

/** Interactive menu order for Token Service deployment picker. */
export const KNOWN_TOKEN_SERVICE_PRESETS: TokenServicePreset[] = [
  {
    name: "NeoZip Testnet",
    url: NEOZIP_TOKEN_SERVICE_DEFAULT_URL,
    description: "NeoZip Token Service (testnet)",
  },
  {
    name: "NeoZip Production",
    url: NEOZIP_TOKEN_SERVICE_PRODUCTION_URL,
    description: "NeoZip Token Service (production)",
  },
  {
    name: "Local Development",
    url: NEOZIP_TOKEN_SERVICE_LOCALHOST,
    description: "Local NeoZip Token Service",
  },
];

export function defaultTokenServiceMenuChoice(serverUrl?: string): string {
  const raw = serverUrl?.trim();
  if (!raw) return "1";
  const normalized = normalizeTokenServiceOrigin(raw);
  const presetIdx = KNOWN_TOKEN_SERVICE_PRESETS.findIndex((p) =>
    sameTokenServiceOrigin(p.url, normalized)
  );
  if (presetIdx >= 0) return String(presetIdx + 1);
  return "4";
}

export function connectionLabelForOrigin(origin: string): string {
  const normalized = normalizeTokenServiceOrigin(origin);
  const preset = KNOWN_TOKEN_SERVICE_PRESETS.find((p) =>
    sameTokenServiceOrigin(p.url, normalized)
  );
  return preset?.name ?? normalized;
}

export function normalizeTokenServiceOrigin(url: string): string {
  const trimmed = (url || "").trim();
  if (!trimmed) return "";
  const noSlash = trimmed.replace(/\/+$/, "");
  try {
    const u = new URL(noSlash);
    const host = u.hostname.toLowerCase();
    return `${u.protocol}//${host}${u.port ? `:${u.port}` : ""}${u.pathname.replace(/\/+$/, "") || ""}`;
  } catch {
    return noSlash;
  }
}

export function sameTokenServiceOrigin(a: string, b: string): boolean {
  return normalizeTokenServiceOrigin(a) === normalizeTokenServiceOrigin(b);
}

export function resolveTokenServiceOrigin(serverUrl?: string): string {
  const raw = serverUrl?.trim() || NEOZIP_TOKEN_SERVICE_DEFAULT_URL;
  return normalizeTokenServiceOrigin(raw);
}

/** True for loopback Token Service hosts (`localhost` / `127.0.0.1`). */
export function isLocalTokenServiceOrigin(serverUrl?: string): boolean {
  const origin = normalizeTokenServiceOrigin(serverUrl || "");
  if (!origin) return false;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return sameTokenServiceOrigin(origin, NEOZIP_TOKEN_SERVICE_LOCALHOST);
  }
}

export function isProductionTokenServiceOrigin(serverUrl?: string): boolean {
  const origin = normalizeTokenServiceOrigin(serverUrl || "");
  if (!origin) return false;
  return sameTokenServiceOrigin(origin, NEOZIP_TOKEN_SERVICE_PRODUCTION_URL);
}

/**
 * Default chain for a Token Service origin.
 * Production → 8453; testnet / local / unknown → 84532.
 */
export function defaultChainIdForTokenServiceOrigin(serverUrl?: string): number {
  const origin = normalizeTokenServiceOrigin(
    serverUrl || resolveTokenServiceOrigin(serverUrl)
  );
  if (!origin) return DEFAULT_TOKEN_SERVICE_CHAIN_ID;
  if (isProductionTokenServiceOrigin(origin)) {
    return PRODUCTION_TOKEN_SERVICE_CHAIN_ID;
  }
  return DEFAULT_TOKEN_SERVICE_CHAIN_ID;
}

/**
 * Chains this Token Service deployment is expected to support.
 * Local → mainnet + Sepolia; production → mainnet only; else Sepolia only.
 */
export function supportedChainIdsForTokenServiceOrigin(
  serverUrl?: string
): number[] {
  const origin = normalizeTokenServiceOrigin(
    serverUrl || resolveTokenServiceOrigin(serverUrl)
  );
  if (!origin) return [DEFAULT_TOKEN_SERVICE_CHAIN_ID];
  if (isLocalTokenServiceOrigin(origin)) {
    return [PRODUCTION_TOKEN_SERVICE_CHAIN_ID, DEFAULT_TOKEN_SERVICE_CHAIN_ID];
  }
  if (isProductionTokenServiceOrigin(origin)) {
    return [PRODUCTION_TOKEN_SERVICE_CHAIN_ID];
  }
  return [DEFAULT_TOKEN_SERVICE_CHAIN_ID];
}

export function defaultNetworkNameForTokenServiceOrigin(
  serverUrl?: string
): string {
  const chainId = defaultChainIdForTokenServiceOrigin(serverUrl);
  return NETWORK_NAME_BY_CHAIN_ID[chainId] ?? "base-sepolia";
}

export function networkNameForChainId(chainId: number): string | undefined {
  return NETWORK_NAME_BY_CHAIN_ID[chainId];
}

export function supportedNetworkNamesForTokenServiceOrigin(
  serverUrl?: string
): string[] {
  return supportedChainIdsForTokenServiceOrigin(serverUrl)
    .map((id) => NETWORK_NAME_BY_CHAIN_ID[id])
    .filter((name): name is string => Boolean(name));
}
