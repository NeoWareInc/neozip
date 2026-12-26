/** Archive test in the browser: inflate every file and check its digests. */
import { crc32 } from "neozipkit/browser";
import { BUNDLE_PATHS } from "../core/constants.js";
import { decodeUtf8 } from "../core/entry.js";
import { browserZipSource, type PackageLike } from "./source.js";

export type IntegrityLine = {
  name: string;
  ok: boolean;
  /** `OK`, or `Failed`. */
  status: string;
  /** Short reason when the check failed. */
  reason?: string;
};

export function payloadCrcMatches(data: Uint8Array, expected: number): boolean {
  return (crc32(data as Parameters<typeof crc32>[0]) >>> 0) === (expected >>> 0);
}

async function sha256Hex(data: Uint8Array): Promise<string> {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** `content[].sha256` digests recorded in the manifest, keyed by path. */
async function manifestSha256ByPath(pkg: PackageLike): Promise<Map<string, string>> {
  const source = browserZipSource(pkg);
  const found = new Map<string, string>();
  if (!source.entries().some((e) => e.name === BUNDLE_PATHS.manifest)) return found;
  try {
    const parsed = JSON.parse(decodeUtf8(await source.readBytes(BUNDLE_PATHS.manifest))) as {
      content?: Array<{ path?: string; sha256?: string }>;
    };
    for (const item of parsed.content ?? []) {
      const hex = item.sha256?.trim().toLowerCase();
      if (item.path && hex && /^[0-9a-f]{64}$/.test(hex)) found.set(item.path, hex);
    }
  } catch {
    return found;
  }
  return found;
}

/**
 * Check every file. The kit reader checks size, then the Extra Field 0x014E
 * SHA-256 or else CRC-32; manifest `content[].sha256` is checked here. Yields to the
 * event loop between files so a progress list can render.
 */
export async function testArchiveIntegrity(
  pkg: PackageLike,
  onLine?: (line: IntegrityLine) => void,
): Promise<IntegrityLine[]> {
  const source = browserZipSource(pkg);
  const files = source.entries().filter((entry) => !entry.name.endsWith("/"));
  const shaByPath = await manifestSha256ByPath(pkg);
  const lines: IntegrityLine[] = [];
  for (const entry of files) {
    let line: IntegrityLine;
    try {
      const data = await source.readBytes(entry.name);
      const expectedSha = shaByPath.get(entry.name);
      if (expectedSha && (await sha256Hex(data)) !== expectedSha) {
        line = { name: entry.name, ok: false, status: "Failed", reason: "manifest SHA-256 mismatch" };
      } else {
        line = { name: entry.name, ok: true, status: "OK" };
      }
    } catch (err) {
      line = {
        name: entry.name,
        ok: false,
        status: "Failed",
        reason: err instanceof Error ? err.message : String(err),
      };
    }
    lines.push(line);
    onLine?.(line);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return lines;
}

export function integritySummary(lines: IntegrityLine[]): string {
  const failed = lines.filter((line) => !line.ok).length;
  if (lines.length === 0) return "No files to test.";
  if (failed === 0) {
    return `No errors detected in ${lines.length} file${lines.length === 1 ? "" : "s"}.`;
  }
  return `${failed} of ${lines.length} file${lines.length === 1 ? "" : "s"} failed.`;
}
