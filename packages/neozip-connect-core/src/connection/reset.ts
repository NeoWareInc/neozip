import * as fs from "node:fs";
import { LEGACY_MCP_PROFILE_DIR } from "./legacy-profile-reader.js";
import { getConnectionDir } from "./store.js";

export interface ResetConnectionStoreResult {
  connectionDir: string;
  legacyMcpDir: string;
  removedConnection: boolean;
  removedLegacy: boolean;
}

function removeDirIfExists(dir: string): boolean {
  if (!fs.existsSync(dir)) return false;
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

/** Delete connection file store and legacy MCP profiles so setup can run again. */
export function resetConnectionStore(): ResetConnectionStoreResult {
  const connectionDir = getConnectionDir();
  return {
    connectionDir,
    legacyMcpDir: LEGACY_MCP_PROFILE_DIR,
    removedConnection: removeDirIfExists(connectionDir),
    removedLegacy: removeDirIfExists(LEGACY_MCP_PROFILE_DIR),
  };
}
