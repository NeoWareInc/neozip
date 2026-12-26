import {
  FastMCP,
  ToolResult as McpToolResult,
} from "@prefecthq/fastmcp-ts/server";
import type { NeoZipMcpConfig } from "../types/index.js";
import { errorResult } from "../types/index.js";
import type { CapabilityScope } from "../security/capabilities.js";
import type { RateLimiter } from "../security/rate-limiter.js";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { AuthGuard } from "../security/auth.js";

import { compressParameters, executeCompress } from "../tools/compress.js";
import { extractParameters, executeExtract } from "../tools/extract.js";
import { listParameters, executeList } from "../tools/list.js";
import { infoParameters, executeInfo } from "../tools/info.js";
import { testParameters, executeTest } from "../tools/test.js";
import { readEntryParameters, executeReadEntry } from "../tools/read-entry.js";
import { searchEntriesParameters, executeSearchEntries } from "../tools/search-entries.js";
import { grepEntriesParameters, executeGrepEntries } from "../tools/grep-entries.js";
import {
  wikiOpenParameters,
  executeWikiOpen,
  wikiSearchParameters,
  executeWikiSearch,
  wikiQueryParameters,
  executeWikiQuery,
  wikiReadParameters,
  executeWikiRead,
  wikiExtractParameters,
  executeWikiExtract,
  wikiOriginParameters,
  executeWikiOrigin,
  wikiVerifyParameters,
  executeWikiVerify,
} from "../tools/wiki.js";
import {
  pruneAnalyzeParameters,
  executePruneAnalyze,
  pruneCreateParameters,
  executePruneCreate,
  pruneInfoParameters,
  executePruneInfo,
} from "../tools/prune.js";
import { mintParameters, executeMint } from "../tools/mint.js";
import { verifyParameters, executeVerify } from "../tools/verify.js";
import { stampParameters, executeStamp } from "../tools/stamp.js";
import { upgradeTimestampedParameters, executeUpgradeTimestamped } from "../tools/upgrade.js";
import {
  tokenServiceStatusParameters,
  executeTokenServiceStatus,
  tokenServiceRegisterParameters,
  executeTokenServiceRegister,
  tokenServiceVerifyParameters,
  executeTokenServiceVerify,
} from "../tools/token-service-account.js";
import { walletInfoParameters, executeWalletInfo } from "../tools/wallet-info.js";
import { fundWalletParameters, executeFundWallet } from "../tools/fund-wallet.js";
import {
  walletConfigStatusParameters,
  executeWalletConfigStatus,
} from "../tools/wallet-config-status.js";
import {
  connectStatusParameters,
  executeConnectStatus,
} from "../tools/connect-status.js";
import {
  identityStatusParameters,
  executeIdentityStatus,
} from "../tools/identity-status.js";
import {
  lookupRecipientParameters,
  executeLookupRecipient,
} from "../tools/lookup-recipient.js";
import {
  accountStatusParameters,
  executeAccountStatus,
  accountListParameters,
  executeAccountList,
  accountCreateParameters,
  executeAccountCreate,
  accountSelectParameters,
  executeAccountSelect,
  accountRegisterEmailParameters,
  executeAccountRegisterEmail,
  accountVerifyEmailParameters,
  executeAccountVerifyEmail,
  accountRequestPhoneOtpParameters,
  executeAccountRequestPhoneOtp,
  accountVerifyPhoneParameters,
  executeAccountVerifyPhone,
  accountCreateWalletParameters,
  executeAccountCreateWallet,
  accountImportWalletParameters,
  executeAccountImportWallet,
  accountLinkWalletParameters,
  executeAccountLinkWallet,
  accountProvisionIdentityParameters,
  executeAccountProvisionIdentity,
  accountRemoveParameters,
  executeAccountRemove,
  accountLogoutParameters,
  executeAccountLogout,
  accountInitializeParameters,
  executeAccountInitialize,
} from "../tools/account.js";

export interface RegisterToolsDeps {
  server: FastMCP;
  config: NeoZipMcpConfig;
  capabilities: CapabilityScope;
  rateLimiter: RateLimiter;
  sandbox: PathSandbox;
  resourceLimiter: ResourceLimiter;
  auth: AuthGuard;
}

function toMcpToolResult(result: { content: Array<{ type: "text"; text: string }> }): McpToolResult {
  // Fresh object so the shape matches CallToolResult's index signature.
  return new McpToolResult({ content: result.content });
}

function registerTool(
  deps: RegisterToolsDeps,
  toolName: string,
  description: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  parameters: any,
  execute: (args: any) => Promise<any>
): void {
  if (!deps.capabilities.isToolEnabled(toolName)) return;

  deps.server.tool(
    {
      name: toolName,
      description,
      input: parameters,
    },
    async (args: any) => {
      const check = deps.rateLimiter.check(toolName);
      if (!check.allowed) {
        return toMcpToolResult(
          errorResult(
            `Rate limit exceeded. Retry after ${Math.ceil((check.retryAfterMs || 0) / 1000)}s.`
          )
        );
      }
      return toMcpToolResult(await execute(args));
    }
  );
}

export function registerTools(deps: RegisterToolsDeps): void {
  const { sandbox, resourceLimiter, config, auth } = deps;

  registerTool(
    deps,
    "compress",
    "Create a ZIP archive from files or directories. Defaults to Zstandard compression. Blockchain options require neozip-connect: options.timestamp (verified email), options.tokenize (wallet; supersedes timestamp), options.recipientEmails (full profile). timestamp and tokenize are mutually exclusive. Call connect_status before compress to see readiness and the next neozip-connect command. Set options.password for password ZIPs. recipientEmails is not combinable with timestamp or tokenize.",
    compressParameters,
    (args) => executeCompress(args, sandbox, resourceLimiter, config, auth)
  );

  registerTool(
    deps,
    "extract",
    "Extract a ZIP archive to a directory. Pass options.password for ZipCrypto, WinZip AES-256, or NeoZip AES-256 encrypted entries. Supports overwrite control and timestamp preservation.",
    extractParameters,
    (args) => executeExtract(args, sandbox, resourceLimiter, config)
  );

  registerTool(
    deps,
    "list",
    "List the contents of a ZIP archive. Pass options.password for encrypted archives. JSON format includes per-entry encryptionScheme, archiveKind, and blockchain verification for timestamped/tokenized archives.",
    listParameters,
    (args) => executeList(args, sandbox, resourceLimiter, config)
  );

  registerTool(
    deps,
    "info",
    "Get detailed metadata about a ZIP archive including file count, sizes, compression ratio, methods, encryption status, comment, merkle root, and blockchain timestamp/token verification when metadata is present. Use options.format=json for AI-friendly structured output.",
    infoParameters,
    (args) => executeInfo(args, sandbox, resourceLimiter, config)
  );

  registerTool(
    deps,
    "test",
    "Test ZIP integrity (per-entry checksums). Pass options.password for encrypted archives; set options.verifyPassword true to decrypt and verify the password. For timestamped or tokenized archives, also verifies blockchain status via Token Service / on-chain checks.",
    testParameters,
    (args) => executeTest(args, sandbox, resourceLimiter, config)
  );

  registerTool(
    deps,
    "read_entry",
    "Read the text contents of a specific file inside a ZIP archive without extracting the entire package. Pass options.password for encrypted entries. Supports chunking to fit LLM context limits.",
    readEntryParameters,
    (args) => executeReadEntry(args, sandbox, resourceLimiter, config)
  );

  registerTool(
    deps,
    "search_entries",
    "Perform a keyword or regex search across file names inside a ZIP archive. Pass options.password when the archive is encrypted.",
    searchEntriesParameters,
    (args) => executeSearchEntries(args, sandbox, resourceLimiter, config)
  );

  registerTool(
    deps,
    "grep_entries",
    "Search for text strings or regex matches inside file bodies within a ZIP archive without extracting them. Pass options.password for encrypted archives.",
    grepEntriesParameters,
    (args) => executeGrepEntries(args, sandbox, resourceLimiter, config)
  );

  const wikiDeps = { sandbox, resourceLimiter, config };

  registerTool(
    deps,
    "wiki_open",
    "Open a ZipWiki (.zipwiki) knowledge package: catalog of OKF concept cards, parsed documents, and origins, plus the recommended read sequence. Start here, then wiki_search / wiki_query. Defaults to wiki.zipwiki in a sandbox root.",
    wikiOpenParameters,
    (args) => executeWikiOpen(args, wikiDeps)
  );

  registerTool(
    deps,
    "wiki_search",
    "Ranked search in a .zipwiki package: OKF concept cards first, parsed markdown as evidence fallback. Returns snippets and readHints for wiki_read.",
    wikiSearchParameters,
    (args) => executeWikiSearch(args, wikiDeps)
  );

  registerTool(
    deps,
    "wiki_query",
    "Search a .zipwiki package and return cited passages from the top hits (and gaps where no text extract was stored). Use to answer questions with evidence.",
    wikiQueryParameters,
    (args) => executeWikiQuery(args, wikiDeps)
  );

  registerTool(
    deps,
    "wiki_read",
    "Stream-read one item from a .zipwiki package without extracting: manifest, an OKF card (okf stem), a parsed document (parsed name), or any entry (path). Integrity-checked (SHA-256 when present, otherwise CRC-32). Supports offset/maxBytes paging.",
    wikiReadParameters,
    (args) => executeWikiRead(args, wikiDeps)
  );

  registerTool(
    deps,
    "wiki_extract",
    "Extract entries from a .zipwiki package to a sandboxed directory with integrity checks. Prefer wiki_read unless a filesystem path is required.",
    wikiExtractParameters,
    (args) => executeWikiExtract(args, wikiDeps)
  );

  registerTool(
    deps,
    "wiki_origin",
    "Resolve the original document for a parsed entry (Extra Field 0x014F origin). With fetch: true, download and verify CRC-32 (requires NEOZIP_MCP_WIKI_ALLOW_ORIGIN_FETCH=true); optional dest writes the verified file inside the sandbox.",
    wikiOriginParameters,
    (args) => executeWikiOrigin(args, wikiDeps)
  );

  registerTool(
    deps,
    "wiki_verify",
    "Verify every entry of a .zipwiki package (SHA-256 when present, otherwise CRC-32) and flag paths that do not belong in a ZipWiki package.",
    wikiVerifyParameters,
    (args) => executeWikiVerify(args, wikiDeps)
  );

  const pruneDeps = { sandbox, resourceLimiter, config, auth };

  registerTool(
    deps,
    "prune_analyze",
    "Dry run of neozip-prune: list the parts of Office documents (.docx/.xlsx/.pptx and other ZIP containers) and PDFs and report the shared parts (fonts, styles, themes, images, PDF streams) and bytes a pruned archive would save. Read-only.",
    pruneAnalyzeParameters,
    (args) => executePruneAnalyze(args, pruneDeps)
  );

  registerTool(
    deps,
    "prune_create",
    "Create a pruned .nzip from files/directories: parts shared across documents (and PDF stream bodies by default) are stored once under META-INF/PRUNE/ITEMS/ and each file is rebuilt byte-for-byte on extract (verified by default). Defaults match neozip-prune 1.0: options.pdf true, options.unpack true (manifest v3 / matchMode 0x04). Set options.pdf false to store PDFs whole; options.unpack false for PART_CRC32 sharing only. Method 208 entries need neozip tools to extract. options.dryRun analyzes only. Blockchain options (need neozip-connect; call connect_status first): options.timestamp submits the archive Merkle root to the Token Service (META-INF/TS-SUBMIT.NZIP; upgrade_timestamped later), options.tokenize mints a token from the wallet (META-INF/TOKEN.NZIP; options.tokenMode default|mint). timestamp and tokenize are mutually exclusive; setup problems fail before the archive is written.",
    pruneCreateParameters,
    (args) => executePruneCreate(args, pruneDeps)
  );

  registerTool(
    deps,
    "prune_info",
    "Describe a pruned archive (META-INF/PRUNE.NZIP): format version, matchMode, shared parts, and per-entry mode/sizes. Includes the timestamp/token proof the archive carries (offline check). Returns pruned: false for regular archives. extract/test/read_entry/grep_entries/info/list/stamp/verify/upgrade_timestamped already handle pruned archives.",
    pruneInfoParameters,
    (args) => executePruneInfo(args, pruneDeps)
  );

  registerTool(
    deps,
    "mint",
    "Mint a ZIP file's merkle root as an NFT on the blockchain (Base network). Requires wallet configuration. Pass merkleRoot, or input for a pruned archive with a confirmed timestamp (META-INF/TIMESTAMP.NZIP): mints a TimestampProofNFT and writes a copy (default <name>-nft.nzip) with META-INF/TOKEN.NZIP.",
    mintParameters,
    (args) => executeMint(args, auth, resourceLimiter, config, config.network, sandbox)
  );

  registerTool(
    deps,
    "verify",
    "Verify a tokenized ZIP file's authenticity by checking its TOKEN.NZIP metadata against the blockchain. Pass options.password if payload entries are encrypted. Pruned archives are rebuilt to bind the Merkle root and also accept timestamp proofs (TS-SUBMIT / TIMESTAMP).",
    verifyParameters,
    (args) => executeVerify(args, sandbox, resourceLimiter, config)
  );

  registerTool(
    deps,
    "stamp",
    "Submit a ZIP file's merkle root to the NeoZip Token Service for blockchain timestamping. Works on pruned archives too (the sidecar is appended in place).",
    stampParameters,
    (args) => executeStamp(args, sandbox, resourceLimiter, config)
  );

  registerTool(
    deps,
    "upgrade_timestamped",
    "Upgrade Timestamped archive: replace META-INF/TS-SUBMIT.NZIP with META-INF/TIMESTAMP.NZIP once the Token Service batch is confirmed on-chain. Enables independent blockchain verification without live Token Service calls. Works on pruned archives (writes a new file; the input is unchanged).",
    upgradeTimestampedParameters,
    (args) => executeUpgradeTimestamped(args, sandbox, resourceLimiter, config)
  );

  registerTool(
    deps,
    "token_service_status",
    "Check NeoZip Token Service email verification status for timestamping. Reports connect profile email and Token Service URL when configured.",
    tokenServiceStatusParameters,
    (args) => executeTokenServiceStatus(args, resourceLimiter, config)
  );

  registerTool(
    deps,
    "token_service_register",
    "Register an email with the NeoZip Token Service and send a 6-digit verification code. Use token_service_verify after the user receives the code.",
    tokenServiceRegisterParameters,
    (args) => executeTokenServiceRegister(args, resourceLimiter, config)
  );

  registerTool(
    deps,
    "token_service_verify",
    "Verify a NeoZip Token Service email with the 6-digit code from the registration email. Required before timestamping via compress or stamp.",
    tokenServiceVerifyParameters,
    (args) => executeTokenServiceVerify(args, resourceLimiter, config)
  );

  registerTool(
    deps,
    "lookup_recipient",
    "Look up a recipient's Token Service X25519 public key by verified email (GET /crypto/public). Use before compress with options.recipientEmails. Does not return private keys.",
    lookupRecipientParameters,
    (args) => executeLookupRecipient(args, resourceLimiter, config)
  );

  registerTool(
    deps,
    "wallet_info",
    "Display wallet and network status including masked key, address, balance, and supported networks.",
    walletInfoParameters,
    (args) => executeWalletInfo(args, auth, resourceLimiter, config.network)
  );

  registerTool(
    deps,
    "fund_wallet",
    "Request a small native-gas grant for the Data Wallet from the NeoZip Token Service. action: policy | status | request (default status). policy/status are read-only. request spends testnet gas and is gated: requires NEOZIP_MCP_ALLOW_FUNDING=1, confirm: true, and a testnet chain (or NEOZIP_MCP_ALLOW_MAINNET_FUNDING=1). The recipient is the account's own primary Data Wallet (server-chosen; not redirectable).",
    fundWalletParameters,
    (args) => executeFundWallet(args, resourceLimiter, config)
  );

  registerTool(
    deps,
    "wallet_config_status",
    "Report how wallet, Token Service, and identity credentials are configured (sources and readiness flags; no secret values).",
    walletConfigStatusParameters,
    (args) => executeWalletConfigStatus(args, config, auth)
  );

  registerTool(
    deps,
    "connect_status",
    "Fast neozip-connect readiness check: phase, store health, compress/blockchain tool readiness, interactive and scriptable next commands. Call before compress with timestamp/tokenize/recipientEmails. No network calls.",
    connectStatusParameters,
    (args) => executeConnectStatus(args, config, auth)
  );

  registerTool(
    deps,
    "identity_status",
    "Query Token Service GET /crypto/self for provisioned X25519 identity (requires NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN in MCP env).",
    identityStatusParameters,
    (args) => executeIdentityStatus(args, resourceLimiter, config)
  );

  registerTool(
    deps,
    "account_status",
    "NeoZip account setup phase, masked profile metadata, and nextSteps (no secrets). Use first when onboarding.",
    accountStatusParameters,
    (args) => executeAccountStatus(args)
  );

  registerTool(
    deps,
    "account_list",
    "List local NeoZip MCP profiles on this machine (no secrets).",
    accountListParameters,
    (args) => executeAccountList(args)
  );

  registerTool(
    deps,
    "account_create",
    "Create a new local profile shell and set it active (~/.neozip/mcp/).",
    accountCreateParameters,
    (args) => executeAccountCreate(args)
  );

  registerTool(
    deps,
    "account_select",
    "Set the active profile for subsequent account_* tools and config merge.",
    accountSelectParameters,
    (args) => executeAccountSelect(args)
  );

  registerTool(
    deps,
    "account_register_email",
    "Register email with Token Service (app OTP delivery for MCP). Requires active profile.",
    accountRegisterEmailParameters,
    (args) => executeAccountRegisterEmail(args, resourceLimiter)
  );

  registerTool(
    deps,
    "account_verify_email",
    "Verify email OTP; persist Bearer token to encrypted profile store (never returned in output).",
    accountVerifyEmailParameters,
    (args) => executeAccountVerifyEmail(args, resourceLimiter)
  );

  registerTool(
    deps,
    "account_request_phone_otp",
    "Request SMS OTP for phone verification when Token Service requires it (requires verified email).",
    accountRequestPhoneOtpParameters,
    (args) => executeAccountRequestPhoneOtp(args, resourceLimiter)
  );

  registerTool(
    deps,
    "account_verify_phone",
    "Verify phone SMS OTP and persist phoneE164/phoneVerifiedAt to encrypted profile store.",
    accountVerifyPhoneParameters,
    (args) => executeAccountVerifyPhone(args, resourceLimiter)
  );

  registerTool(
    deps,
    "account_create_wallet",
    "Generate a local EOA Data Wallet; store encrypted private key (never returned).",
    accountCreateWalletParameters,
    (args) => executeAccountCreateWallet(args)
  );

  registerTool(
    deps,
    "account_import_wallet",
    "Import mnemonic or hex private key into encrypted profile (prefer account_create_wallet in agents).",
    accountImportWalletParameters,
    (args) => executeAccountImportWallet(args)
  );

  registerTool(
    deps,
    "account_link_wallet",
    "Ensure and attach Data Wallet on Token Service (signed challenges in-process).",
    accountLinkWalletParameters,
    (args) => executeAccountLinkWallet(args, resourceLimiter)
  );

  registerTool(
    deps,
    "account_provision_identity",
    "Provision X25519 identity key on Token Service for recipient encryption.",
    accountProvisionIdentityParameters,
    (args) => executeAccountProvisionIdentity(args, resourceLimiter)
  );

  registerTool(
    deps,
    "account_remove",
    "Delete a profile and its encrypted secrets (requires confirm: true).",
    accountRemoveParameters,
    (args) => executeAccountRemove(args)
  );

  registerTool(
    deps,
    "account_logout",
    "Log out of NeoZip: clear stored credentials for the active profile (~/.neozip/mcp/), deselect profile, and end the session (like Vercel MCP logout). Reload MCP after logout. Does not delete the profile shell.",
    accountLogoutParameters,
    (args) => executeAccountLogout(args)
  );

  registerTool(
    deps,
    "account_initialize",
    "Guided account setup orchestrator (auto runs next safe step; returns account_status JSON).",
    accountInitializeParameters,
    (args) => executeAccountInitialize(args, resourceLimiter)
  );
}
