import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { decryptJson } from "../account/profile-crypto.js";
import type { ActiveFile, ProfilePublicMeta, ProfileSecrets, ProfilesFile } from "../account/types.js";

export const LEGACY_MCP_PROFILE_DIR =
  process.env.NEOZIP_MCP_PROFILE_DIR?.trim() ||
  path.join(os.homedir(), ".neozip", "mcp");

const PROFILES_PATH = () => path.join(LEGACY_MCP_PROFILE_DIR, "profiles.json");
const ACTIVE_PATH = () => path.join(LEGACY_MCP_PROFILE_DIR, "active.json");
const SECRETS_DIR = () => path.join(LEGACY_MCP_PROFILE_DIR, "secrets");

function readProfilesFile(): ProfilesFile {
  if (!fs.existsSync(PROFILES_PATH())) {
    return { version: 1, profiles: [] };
  }
  return JSON.parse(fs.readFileSync(PROFILES_PATH(), "utf8")) as ProfilesFile;
}

export function listLegacyProfiles(): ProfilePublicMeta[] {
  return readProfilesFile().profiles;
}

export function getLegacyActiveProfileId(): string | null {
  if (!fs.existsSync(ACTIVE_PATH())) return null;
  const active = JSON.parse(fs.readFileSync(ACTIVE_PATH(), "utf8")) as ActiveFile;
  return active.profileId;
}

export function readLegacySecrets(profileId: string): ProfileSecrets | null {
  const sp = path.join(SECRETS_DIR(), `${profileId}.json.enc`);
  if (!fs.existsSync(sp)) return null;
  try {
    return decryptJson<ProfileSecrets>(fs.readFileSync(sp, "utf8"));
  } catch {
    return null;
  }
}

export function hasLegacyMcpProfiles(): boolean {
  if (!fs.existsSync(PROFILES_PATH())) return false;
  try {
    const data = readProfilesFile();
    return data.profiles.length > 0;
  } catch {
    return false;
  }
}
