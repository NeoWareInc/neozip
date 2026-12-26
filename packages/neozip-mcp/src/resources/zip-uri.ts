export function parseZipResourceUri(uri: string): {
  archivePath: string;
  entryPath: string;
} {
  if (!uri.startsWith("zip://")) {
    throw new Error(`Invalid zip resource URI: ${uri}`);
  }

  const rest = decodeURIComponent(uri.slice("zip://".length));
  const archiveMatch = rest.match(/^(.+?\.(?:zip|nzip))(?:\/(.*))?$/i);

  if (!archiveMatch) {
    throw new Error(`Cannot parse archive path from URI: ${uri}`);
  }

  return {
    archivePath: archiveMatch[1],
    entryPath: archiveMatch[2] ?? "",
  };
}

export function buildZipResourceUri(
  archivePath: string,
  entryPath?: string
): string {
  const encodedArchive = encodeURIComponent(archivePath.replace(/\\/g, "/"));
  if (!entryPath) {
    return `zip://${encodedArchive}`;
  }
  const normalizedEntry = entryPath.replace(/\\/g, "/").replace(/^\/+/, "");
  return `zip://${encodedArchive}/${normalizedEntry}`;
}
