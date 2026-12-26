import { conflictingSidecars } from 'neozip-blockchain/sidecars';
import type { Sidecar } from 'neozip-blockchain/sidecars';
import { appendStoredEntry, removeTrailingEntries } from './append';

export interface WriteProofSidecarsOptions {
  /** Sidecars to add. A member with the same name is replaced. */
  add?: readonly Sidecar[];
  /** More `META-INF/` names to drop. Names that are not present are ignored. */
  remove?: readonly string[];
}

/**
 * Add, replace and drop `META-INF/` proof sidecars in place, without recompressing
 * or rereading any other entry, so it works on archives of any size, including
 * pruned archives.
 *
 * Stale sidecars are dropped the same way neozip-blockchain does (APPNOTE 8.4 and
 * 8.6): a new `TS-SUBMIT.NZIP` removes `TIMESTAMP.NZIP` and `TOKEN.NZIP`, a new
 * `TIMESTAMP.NZIP` removes `TS-SUBMIT.NZIP`, and a new `TOKEN.NZIP` removes
 * `TS-SUBMIT.NZIP` and keeps `TIMESTAMP.NZIP`. Entries that are replaced or dropped
 * must sit at the end of the archive, where this function writes them.
 */
export function writeProofSidecars(archivePath: string, options: WriteProofSidecarsOptions): void {
  const add = options.add ?? [];
  const addNames = add.map((s) => s.name);
  const added = new Set(addNames.map((n) => n.toLowerCase()));
  const remove = [...new Set([...(options.remove ?? []), ...conflictingSidecars(addNames)])].filter(
    (n) => !added.has(n.toLowerCase())
  );
  if (add.length === 0) {
    removeTrailingEntries(archivePath, remove);
    return;
  }
  add.forEach((sidecar, i) =>
    appendStoredEntry(archivePath, sidecar.name, sidecar.bytes, i === 0 ? remove : [])
  );
}
