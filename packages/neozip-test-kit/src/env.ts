import { join } from 'node:path';
import { makeTempDir, removeDir } from './tmp.js';

const ISOLATED_PREFIXES = ['NEOZIP_', 'TOKEN_SERVICE_', 'ZIPWIKI_'];

export interface IsolatedEnv {
  /** Temp directory holding the connection store and MCP profiles. */
  dir: string;
  /** Restore every isolated variable and remove `dir`. */
  restore(): void;
}

/**
 * Point NeoZip at a throwaway connection store and clear every `NEOZIP_*`,
 * `TOKEN_SERVICE_*` and `ZIPWIKI_*` variable, so tests never read or write the
 * developer's real `~/.neozip` state. `set` adds variables after clearing.
 */
export function isolateNeozipEnv(set: Record<string, string | undefined> = {}): IsolatedEnv {
  const saved = new Map<string, string | undefined>();
  const remember = (k: string) => {
    if (!saved.has(k)) saved.set(k, process.env[k]);
  };
  for (const k of Object.keys(process.env)) {
    if (ISOLATED_PREFIXES.some((p) => k.startsWith(p))) {
      remember(k);
      delete process.env[k];
    }
  }
  const dir = makeTempDir('neozip-env-');
  const defaults: Record<string, string | undefined> = {
    NEOZIP_CONNECTION_DIR: join(dir, 'connection'),
    NEOZIP_MCP_PROFILE_DIR: join(dir, 'mcp-profiles'),
    NEOZIP_UNLOCK_PASSPHRASE: 'test-only-passphrase',
    ZIPWIKI_HOME: join(dir, 'zipwiki'),
    ...set,
  };
  for (const [k, v] of Object.entries(defaults)) {
    remember(k);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return {
    dir,
    restore() {
      for (const k of Object.keys(process.env)) {
        if (ISOLATED_PREFIXES.some((p) => k.startsWith(p)) && !saved.has(k)) delete process.env[k];
      }
      for (const [k, v] of saved) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      removeDir(dir);
    },
  };
}
