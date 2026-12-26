import { IntegrityError } from "neozip-prune";

/** Error text for prune paths, labelled like the wiki_* tools. */
export function formatPruneError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (err instanceof IntegrityError) {
    return `Integrity check failed [integrity_failed]: ${message}`;
  }
  return message;
}