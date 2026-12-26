import type { ToolGroup } from "../types/index.js";

const WIKI_READ_TOOLS = ["wiki_open", "wiki_search", "wiki_query", "wiki_read", "wiki_verify"];
const WIKI_TOOLS = [...WIKI_READ_TOOLS, "wiki_extract", "wiki_origin"];
const PRUNE_READ_TOOLS = ["prune_analyze", "prune_info"];
const PRUNE_TOOLS = [...PRUNE_READ_TOOLS, "prune_create"];

const TOOL_GROUPS: Record<ToolGroup, string[]> = {
  wiki: WIKI_TOOLS,
  prune: PRUNE_TOOLS,
  zip: [
    ...WIKI_TOOLS,
    ...PRUNE_TOOLS,
    "compress",
    "extract",
    "list",
    "info",
    "test",
    "read_entry",
    "search_entries",
    "grep_entries",
    "upgrade_timestamped",
    "token_service_status",
    "lookup_recipient",
    "wallet_config_status",
    "identity_status",
    "connect_status",
  ],
  blockchain: [
    "mint",
    "verify",
    "stamp",
    "upgrade_timestamped",
    "wallet_info",
    "fund_wallet",
    "wallet_config_status",
    "identity_status",
    "token_service_status",
    "token_service_register",
    "token_service_verify",
    "connect_status",
  ],
  account: [
    "account_status",
    "account_list",
    "account_create",
    "account_select",
    "account_register_email",
    "account_verify_email",
    "account_create_wallet",
    "account_import_wallet",
    "account_link_wallet",
    "account_provision_identity",
    "account_remove",
    "account_logout",
    "account_initialize",
    "fund_wallet",
    "wallet_config_status",
    "identity_status",
    "connect_status",
  ],
  readonly: [
    ...WIKI_READ_TOOLS,
    ...PRUNE_READ_TOOLS,
    "list",
    "info",
    "test",
    "verify",
    "wallet_info",
    "wallet_config_status",
    "identity_status",
    "read_entry",
    "search_entries",
    "grep_entries",
    "upgrade_timestamped",
    "token_service_status",
    "lookup_recipient",
    "connect_status",
  ],
};

export class CapabilityScope {
  private enabledTools: Set<string>;

  constructor(capabilities: ToolGroup[]) {
    this.enabledTools = new Set<string>();
    for (const group of capabilities) {
      const tools = TOOL_GROUPS[group];
      if (tools) {
        for (const tool of tools) {
          this.enabledTools.add(tool);
        }
      }
    }
  }

  isToolEnabled(toolName: string): boolean {
    return this.enabledTools.has(toolName);
  }

  getEnabledTools(): string[] {
    return [...this.enabledTools];
  }
}
