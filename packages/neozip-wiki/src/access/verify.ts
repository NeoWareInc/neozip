/** Inflate every member and check size, then SHA-256 when recorded or CRC-32 otherwise. */
import { readZipEntryVerified } from "../archive/integrity.js";
import { listZipEntries, useZipHandle } from "../archive/zip-list.js";
import { isForbiddenPackagePath } from "../core/constants.js";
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
  ok: boolean;
  checked: number;
  failed: number;
  entries: VerifyEntryResult[];
  /** Entries a ZipWiki package must not carry (`wiki/search.json`, …). */
  forbidden: string[];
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
    const forbidden = listed.map((e) => e.name).filter(isForbiddenPackagePath);
    return {
      package: path,
      ok: failed === 0,
      checked: entries.length,
      failed,
      entries,
      forbidden,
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
  lines.push(
    result.failed === 0
      ? `No errors detected in compressed data of ${result.checked} files`
      : `At least ${result.failed} error(s) detected in compressed data of ${result.checked} files`,
  );
  return `${lines.join("\n")}\n`;
}
