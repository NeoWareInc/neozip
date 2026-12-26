/**
 * Pruned-archive detection (neozip-prune). An archive is pruned when it carries a
 * META-INF/PRUNE.NZIP manifest that neozip-prune accepts. Method 0xD0 / 0xD1 entries
 * without such a manifest are an error; every other ZIP / NZIP keeps the regular
 * neozipkit path.
 */

import {
  MANIFEST_NAME,
  PRUNE_METHOD as LIB_PRUNE_METHOD,
  PRUNE_ITEM_METHOD as LIB_PRUNE_ITEM_METHOD,
  openPrunedArchive,
  scanZipCentralDirectoryFromFile,
  type PruneManifest,
} from "neozip-prune";
import type { PruneSummary } from "../types/index.js";

export const PRUNE_METHOD: number = LIB_PRUNE_METHOD;
/** Shared parts under META-INF/PRUNE/ITEMS/ (splice sources, not user files). */
export const PRUNE_ITEM_METHOD: number = LIB_PRUNE_ITEM_METHOD;

export interface PruneContext {
  archivePath: string;
  manifest: PruneManifest;
}

const contexts = new WeakMap<object, PruneContext>();

function entryName(entry: any): string {
  return String(entry?.filename ?? entry?.fileName ?? "");
}

/** Cheap check on an already-loaded directory: is a PRUNE.NZIP entry present? */
export function findPruneManifest(entries: any[]): any | undefined {
  const wanted = MANIFEST_NAME.toUpperCase();
  return entries.find((e) => entryName(e).toUpperCase() === wanted);
}

function hasPruneEntries(archivePath: string): boolean {
  try {
    return scanZipCentralDirectoryFromFile(archivePath).members.some(
      (m) => m.method === PRUNE_METHOD || m.method === PRUNE_ITEM_METHOD
    );
  } catch {
    return false;
  }
}

/**
 * The validated prune manifest, or `null` for an archive that is not pruned. Throws when an
 * archive has method 0xD0 / 0xD1 entries but its manifest is missing or invalid.
 */
export function readPruneManifest(archivePath: string): PruneManifest | null {
  try {
    const opened = openPrunedArchive(archivePath);
    try {
      return opened.manifest;
    } finally {
      opened.close();
    }
  } catch (err) {
    if (hasPruneEntries(archivePath)) throw err;
    return null;
  }
}

/** Detect a pruned archive and remember it for this zip handle. */
export function registerPruneContext(
  zip: object,
  archivePath: string,
  entries: any[]
): PruneContext | null {
  const pruned = entries.some(
    (e) => e?.cmpMethod === PRUNE_METHOD || e?.cmpMethod === PRUNE_ITEM_METHOD
  );
  if (!pruned && !findPruneManifest(entries)) return null;
  const manifest = readPruneManifest(archivePath);
  if (!manifest) return null;
  const ctx = { archivePath, manifest };
  contexts.set(zip, ctx);
  return ctx;
}

export function getPruneContext(zip: unknown): PruneContext | undefined {
  return zip && typeof zip === "object" ? contexts.get(zip) : undefined;
}

export const PRUNE_MERKLE_NOTE =
  "Merkle root is the v1 root over each file's rebuilt bytes, so it equals the root of a regular ZIP of the same files; timestamp/tokenize proofs are appended as META-INF sidecars.";

export function summarizePrune(ctx: PruneContext): PruneSummary {
  const m = ctx.manifest;
  return {
    version: m.version,
    matchMode: m.matchMode,
    prunedItems: m.prunedItems.length,
    prunedEntries: m.entries.filter((e) => e.mode !== "plain").length,
    totalSize: m.entries.reduce((n, e) => n + e.size, 0),
    note: PRUNE_MERKLE_NOTE,
  };
}

export function isPrunedEntry(entry: any): boolean {
  return entry?.cmpMethod === PRUNE_METHOD;
}

/** META-INF/PRUNE.NZIP and META-INF/PRUNE/** (shared parts); not user files. */
export function isPruneSidecar(name: string): boolean {
  const upper = name.toUpperCase();
  return upper === MANIFEST_NAME.toUpperCase() || upper.startsWith("META-INF/PRUNE/");
}
