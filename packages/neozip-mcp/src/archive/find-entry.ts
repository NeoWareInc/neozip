export function normalizeEntryPath(entryPath: string): string {
  const normalized = entryPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const segments = normalized.split("/").filter((s) => s.length > 0);

  for (const segment of segments) {
    if (segment === "..") {
      throw new Error("Entry path must not contain '..' segments.");
    }
  }

  return segments.join("/");
}

export function findEntryByPath(entries: any[], entryPath: string): any {
  const normalized = normalizeEntryPath(entryPath);

  const exact = entries.find((e) => (e.fileName || e.filename) === normalized);
  if (exact) return exact;

  const withSlash = entries.find(
    (e) => (e.fileName || e.filename) === `${normalized}/`
  );
  if (withSlash) return withSlash;

  throw new Error(`Entry not found: ${normalized}`);
}
