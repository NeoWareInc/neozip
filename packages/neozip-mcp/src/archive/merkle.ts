/**
 * Archive Merkle helpers (APPNOTE §6).
 *
 * New archives / stamp / mint: v1 via ZipkitNode.getMerkleRootAsync().
 * Pruned archives (method 208): v1 via neozip-prune/blockchain pruneMerkleRoot (rebuilt bytes).
 * Verify: matchMerkleRoot (v1 then v0). Do not use HashCalculator.merkleRoot()
 * for archive roots — that path is neither APPNOTE v0 nor v1.
 */

import {
  isMetaInfPath,
  matchMerkleRoot,
  type MerkleContentEntry,
} from "neozipkit";
import { pruneMerkleRoot } from "neozip-prune/blockchain";
import { getPruneContext } from "../prune/detect.js";

export type ZipMerkleHandle = {
  getMerkleRootAsync?: (options?: {
    algorithm?: "v0" | "v1";
    includeDirectoryEntries?: boolean;
  }) => Promise<string | null>;
  getMerkleRoot?: (options?: { algorithm?: "v0" | "v1" }) => string | null;
  getDirectory?: () => any[];
};

const prunedRoots = new WeakMap<object, Promise<string | null>>();

/**
 * v1 root of a pruned archive. neozipkit cannot read method 208 entries, so neozip-prune
 * rebuilds each one as a stream and hashes the rebuilt bytes (nothing is written to disk).
 * The root equals the root of a regular ZIP holding the same files. Cached per open handle
 * because info / verify ask for it more than once. Damaged content yields null.
 */
function prunedMerkleRoot(zip: object, archivePath: string): Promise<string | null> {
  let pending = prunedRoots.get(zip);
  if (!pending) {
    pending = pruneMerkleRoot(archivePath).then(
      (res) => res.root,
      () => null
    );
    prunedRoots.set(zip, pending);
  }
  return pending;
}

/** Preferred APPNOTE v1 content Merkle root for an open ZipkitNode archive. */
export async function computeMerkleRoot(
  zip: ZipMerkleHandle
): Promise<string | null> {
  const prune = getPruneContext(zip);
  if (prune) return prunedMerkleRoot(zip, prune.archivePath);
  try {
    if (typeof zip.getMerkleRootAsync === "function") {
      return (await zip.getMerkleRootAsync()) ?? null;
    }
    return zip.getMerkleRoot?.() ?? null;
  } catch {
    return null;
  }
}

function collectMatchEntries(zip: ZipMerkleHandle): MerkleContentEntry[] {
  const entries = zip.getDirectory?.() || [];
  const result: MerkleContentEntry[] = [];
  for (const entry of entries) {
    const path = entry.filename || entry.fileName || "";
    if (!path || entry.isDirectory || isMetaInfPath(path)) continue;
    if (entry.merkleLeafV1 || entry.sha256) {
      result.push({
        path,
        contentSha256: entry.sha256 || undefined,
        merkleLeafV1: entry.merkleLeafV1 || undefined,
      });
    }
  }
  return result;
}

export interface MerkleMatchResult {
  root: string;
  algorithm: "v0" | "v1";
  security: "high" | "legacy";
}

/** APPNOTE §6.4: match a declared root (TOKEN.NZIP / TIMESTAMP) — v1 then v0. */
export async function matchDeclaredMerkleRoot(
  zip: ZipMerkleHandle,
  declaredRoot: string
): Promise<MerkleMatchResult | null> {
  const expected = declaredRoot.toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{64}$/.test(expected)) return null;

  // Pruned archives only ever carry v1 roots (written by neozip-prune/blockchain).
  if (getPruneContext(zip)) {
    const root = await computeMerkleRoot(zip);
    return root && root.toLowerCase() === expected
      ? { root: expected, algorithm: "v1", security: "high" }
      : null;
  }

  try {
    const v1 = await zip.getMerkleRootAsync?.({ algorithm: "v1" });
    if (v1 && v1.toLowerCase() === expected) {
      return { root: v1.toLowerCase(), algorithm: "v1", security: "high" };
    }
  } catch {
    // continue
  }

  // Proofs written before directory entries were excluded from the leaf set (APPNOTE §7.2)
  try {
    const withDirectories = await zip.getMerkleRootAsync?.({
      algorithm: "v1",
      includeDirectoryEntries: true,
    });
    if (withDirectories && withDirectories.toLowerCase() === expected) {
      return { root: withDirectories.toLowerCase(), algorithm: "v1", security: "high" };
    }
  } catch {
    // continue
  }

  try {
    const v0 = zip.getMerkleRoot?.({ algorithm: "v0" });
    if (v0 && v0.toLowerCase() === expected) {
      return { root: v0.toLowerCase(), algorithm: "v0", security: "legacy" };
    }
  } catch {
    // continue
  }

  const entries = collectMatchEntries(zip);
  if (entries.length === 0) return null;
  const match = matchMerkleRoot(entries, declaredRoot);
  if (!match) return null;
  return { ...match, root: expected };
}
