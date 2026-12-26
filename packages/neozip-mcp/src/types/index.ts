export interface ToolResult {
  content: Array<{ type: "text"; text: string }>;
}

export type ToolGroup = "zip" | "blockchain" | "readonly" | "account" | "wiki" | "prune";

export type ConfigValueSource = "mcp-profile" | "default" | null;

export interface ArchiveEntrySummary {
  path: string;
  uncompressedSize: number;
  compressedSize: number;
  compressionMethod: string;
  lastModified: string | null;
  encrypted: boolean;
  /** Present when encrypted: ZipCrypto, AES-256, NeoZip AES, etc. */
  encryptionScheme?: string;
  hasSha256: boolean;
  isDirectory: boolean;
  isTextSafe: boolean;
  contentType: string;
  recommendedTool: "read_entry" | "extract";
}

export interface ArchiveManifest {
  archive: string;
  entryCount: number;
  totalUncompressed: number;
  totalCompressed: number;
  compressionRatio: number;
  comment?: string;
  merkleRoot?: string | null;
  encryptedEntryCount?: number;
  compressionMethods?: string[];
  fileSize?: number;
  archiveKind?: string;
  recipientIdentities?: string[];
  recipientEncrypted?: boolean;
  blockchain?: {
    kind: string;
    metadataEntry?: string;
    status: string;
    verifiedOnChain: boolean;
    message: string;
    merkleRoot?: string;
    digest?: string;
    batchId?: string;
    tokenId?: string;
    transactionHash?: string;
    network?: string;
    blockNumber?: number;
  };
  /** Present when META-INF/PRUNE.NZIP identifies a neozip-prune archive. */
  prune?: PruneSummary;
  entries: ArchiveEntrySummary[];
}

export interface PruneSummary {
  version: number;
  matchMode?: number;
  prunedItems: number;
  prunedEntries: number;
  /** Sum of rebuilt file sizes. */
  totalSize: number;
  note: string;
}

export interface ReadEntryResult {
  file_path: string;
  total_characters: number;
  has_more: boolean;
  next_offset: number | null;
  content: string;
  translation?: {
    format: string;
    truncated?: boolean;
  };
}

export interface GrepMatch {
  path: string;
  line: number;
  column: number;
  snippet: string;
  contextBefore?: string[];
  contextAfter?: string[];
}

export interface GrepResult {
  archive: string;
  pattern: string;
  mode: "keyword" | "regex";
  filesScanned: number;
  filesSkipped: number;
  matchCount: number;
  truncated: boolean;
  matches: GrepMatch[];
}

export type CapabilitiesMode = "auto" | "explicit";

export interface NeoZipMcpConfig {
  capabilities: ToolGroup[];
  /** Whether capabilities were resolved from NEOZIP_MCP_CAPABILITIES=auto (or unset). */
  capabilitiesMode: CapabilitiesMode;
  sandboxPaths: string[];
  rateLimit: number;
  blockchainRateLimit: number;
  maxFileSize: number;
  maxEntries: number;
  timeoutSeconds: number;
  defaultMaxChars: number;
  maxReadChars: number;
  grepMaxMatches: number;
  grepMaxSnippetChars: number;
  grepMaxFileBytes: number;
  /** wiki_origin fetch: outbound download of omitted originals. Off by default. */
  wikiAllowOriginFetch: boolean;
  apiKey: string | null;
  walletKey: string | null;
  network: string;
  tokenServiceUrl: string | null;
  recipientEmail: string | null;
  /** Raw 32-byte X25519 private key (hex). MCP env only — never tool args. */
  identityPrivateKeyHex: string | null;
  /** Bearer token from Token Service email verify. MCP env only. */
  tokenServiceAccessToken: string | null;
  debug: boolean;
  walletKeySource: ConfigValueSource;
  networkSource: "env" | "default";
  recipientEmailSource: ConfigValueSource;
  mcpProfileActiveId: string | null;
}

export function successResult(text: string): ToolResult {
  return { content: [{ type: "text", text }] };
}

export function errorResult(text: string): ToolResult {
  return { content: [{ type: "text", text: `Error: ${text}` }] };
}
