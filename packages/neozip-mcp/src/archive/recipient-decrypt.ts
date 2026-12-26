import { decryptAsRecipient } from "neozip-blockchain/encryption";
import { resolveIdentityPrivateKeyHex } from "../connection/core.js";
import { hasRecipientAccessMetadata } from "./recipient-access.js";
import type { NeoZipMcpConfig } from "../types/index.js";

export interface RecipientDecryptOptions {
  password?: string;
  allowRecipientMetadataOnly?: boolean;
}

export async function applyRecipientDecryptIfNeeded(
  zip: any,
  archivePath: string,
  entries: any[],
  config: NeoZipMcpConfig,
  options?: RecipientDecryptOptions
): Promise<{ decrypted: boolean; recipientIdentities?: string[] }> {
  if (!hasRecipientAccessMetadata(entries)) {
    return { decrypted: false };
  }

  if (options?.password?.trim()) {
    return { decrypted: false };
  }

  const privateKeyHex = await resolveIdentityPrivateKeyHex(config);
  if (!privateKeyHex) {
    if (options?.allowRecipientMetadataOnly) {
      return { decrypted: false };
    }
    throw new Error(
      "Recipient-encrypted archive (META-INF/ACCESS.NZIP). Configure NEOZIP_IDENTITY_PRIVATE_KEY_HEX or NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN + NEOZIP_WALLET_PASSKEY in MCP env (not in tool arguments)."
    );
  }

  await decryptAsRecipient(zip, archivePath, privateKeyHex);
  return { decrypted: true };
}
