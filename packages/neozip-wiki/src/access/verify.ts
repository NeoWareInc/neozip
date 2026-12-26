/**
 * Inflate every member and check size, then SHA-256 when recorded or CRC-32
 * otherwise. A package with a manifest also has its layout checked (APPNOTE
 * §1.2, §3.2): one AI root, and a document for every parse and asset.
 */
import { readZipEntryVerified } from "../archive/integrity.js";
import { listZipEntries, useZipHandle } from "../archive/zip-list.js";
import { loadPackageInventory } from "../archive/inventory.js";
import { findOrphanParses } from "../archive/nzip.js";
import { isForbiddenPackagePath } from "../core/constants.js";
import { layoutFromManifest, mixedAiRootEntries } from "../core/layout.js";
import { resolvePackagePath } from "./resolve.js";

export type VerifyEntryResult = {
  path: string;
  ok: boolean;
  /** True when Extra Field 0x014E or the manifest SHA-256 was checked. */
  sha256?: boolean;
  error?: string;
};

export type VerifyResult = {
  package: string;
  /** Every entry passed, and there are no orphans and no second AI root. */
  ok: boolean;
  checked: number;
  failed: number;
  entries: VerifyEntryResult[];
  /** Entries a ZipWiki package must not carry (`wiki/search.json`, …). */
  forbidden: string[];
  /** Parse or asset entries whose document is neither stored nor declared as omitted. */
  orphans: string[];
  /** Entries under a second AI root. A package may have only one. */
  mixedRoots: string[];
};

export function verifyPackage(packagePath?: string): VerifyResult {
  const path = resolvePackagePath(packagePath);
  return useZipHandle(path, () => {
    const listed = listZipEntries(path).filter((e) => !e.name.endsWith("/"));
    const entries: VerifyEntryResult[] = [];
    for (const e of listed) {
      try {
        const { data, integrity } = readZipEntryVerified(path, e.name);
        if (data.length !== e.uncompressedSize) {
          throw new Error(`size mismatch: got ${data.length} expected ${e.uncompressedSize}`);
        }
        entries.push({
          path: e.name,
          ok: true,
          ...(integrity.sha256Ok === true ? { sha256: true } : {}),
        });
      } catch (err) {
        entries.push({
          path: e.name,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    const failed = entries.filter((e) => !e.ok).length;
    const names = listed.map((e) => e.name);
    const inventory = loadPackageInventory(path);
    const { aiRoot, parsedDir, manifest } = inventory;
    const forbidden = names.filter((name) => isForbiddenPackagePath(name, aiRoot));
    const declared = manifest?.ai?.primaries ?? [];
    const omitted = declared.filter((p) => p.sourceIncluded === false).map((p) => p.path);
    const orphans = manifest?.ai
      ? findOrphanParses(names, aiRoot, parsedDir, new Set(omitted))
      : [];
    const mixedRoots = manifest?.ai
      ? mixedAiRootEntries(
          names,
          layoutFromManifest(manifest),
          new Set(declared.map((p) => p.path)),
        )
      : [];
    return {
      package: path,
      ok: failed === 0 && orphans.length === 0 && mixedRoots.length === 0,
      checked: entries.length,
      failed,
      entries,
      forbidden,
      orphans,
      mixedRoots,
    };
  });
}

/** Info-ZIP `unzip -t` style lines. */
export function formatVerifyText(result: VerifyResult): string {
  const lines = [`Archive: ${result.package}`];
  for (const e of result.entries) {
    lines.push(
      e.ok
        ? `testing: ${e.path} ...OK${e.sha256 ? " SHA-256" : ""}`
        : `testing: ${e.path} ...FAILED ${e.error ?? ""}`.trimEnd(),
    );
  }
  for (const name of result.forbidden) {
    lines.push(`warning: ${name} should not be in a ZipWiki package (the next update removes it)`);
  }
  for (const name of result.orphans) {
    lines.push(`error: ${name} belongs to a document that is not in this package`);
  }
  for (const name of result.mixedRoots) {
    lines.push(`error: ${name} is under a second AI root (a package has only one)`);
  }
  lines.push(
    result.failed === 0
      ? `No errors detected in compressed data of ${result.checked} files`
      : `At least ${result.failed} error(s) detected in compressed data of ${result.checked} files`,
  );
  return `${lines.join("\n")}\n`;
}
