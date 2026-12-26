/**
 * Home directory for verified extracts. The CLI points this at its config
 * home; the default is `$ZIPWIKI_HOME` or `~/.zipwiki`.
 */
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export type HomeDirProvider = () => string;

function defaultHomeDir(): string {
  const override = process.env.ZIPWIKI_HOME?.trim();
  if (override) return resolve(override);
  return join(homedir(), ".zipwiki");
}

let provider: HomeDirProvider = defaultHomeDir;

export function setHomeDirProvider(next: HomeDirProvider | undefined): void {
  provider = next ?? defaultHomeDir;
}

export function wikiHomeDir(): string {
  return provider();
}
