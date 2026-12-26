import type { FastMCP } from "@prefecthq/fastmcp-ts/server";
import { closeArchive, openArchive } from "../archive/open-archive.js";
import { readEntryContent } from "../archive/read-entry-content.js";
import { buildArchiveManifest } from "../archive/manifest.js";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { parseZipResourceUri } from "./zip-uri.js";

export interface ZipResourceDeps {
  sandbox: PathSandbox;
  resourceLimiter: ResourceLimiter;
  config: NeoZipMcpConfig;
}

export function registerZipResources(
  server: FastMCP,
  deps: ZipResourceDeps
): void {
  server.resource(
    {
      name: "zip-entry",
      uri: "zip://{path*}{?password}",
      description:
        "Read a file inside a ZIP archive without full extraction. URI format: zip://{archivePath}/{internalEntryPath}",
      mimeType: "text/plain",
      complete: {
        path: async () => [],
        password: async () => [],
      },
    },
    async (params) => {
      const path = params?.path ?? "";
      const password = params?.password;
      const { archivePath, entryPath } = parseZipResourceUri(`zip://${path}`);

      const opened = await openArchive(
        archivePath,
        deps.sandbox,
        deps.resourceLimiter,
        deps.config,
        { password }
      );
      try {
        const { zip, entries } = opened;

        if (!entryPath) {
          const manifest = buildArchiveManifest(archivePath, entries);
          return JSON.stringify(manifest, null, 2);
        }

        const readResult = await readEntryContent(zip, entries, deps.config, {
          entryPath,
          translate: true,
        });

        return readResult.content;
      } finally {
        await closeArchive(opened.zip);
      }
    }
  );
}
