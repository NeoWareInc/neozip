import assert from "node:assert/strict";
import { buildZipBufferSync } from "neozipkit/node";
import {
  applyManifestOrigin,
  dosDateTimeToUnixSeconds,
  openPackage,
  readEntryBytes,
} from "../../src/browser/index.js";

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function manifestArchive(
  ai: Record<string, unknown>,
  extra: Array<{ name: string; data: string }> = [],
): ArrayBuffer {
  const manifest = JSON.stringify({ format: "neozip", specVersion: "0.2", ai });
  return toArrayBuffer(
    buildZipBufferSync([
      { name: "META-INF/manifest.json", data: Buffer.from(manifest), method: 8 },
      ...extra.map((e) => ({ name: e.name, data: Buffer.from(e.data), method: 8 as const })),
    ]),
  );
}

describe("dosDateTimeToUnixSeconds", () => {
  it("decodes a known MS-DOS date/time", () => {
    // 2026-01-15 12:00:00 local → DOS date/time words.
    const date = ((2026 - 1980) << 9) | (1 << 5) | 15;
    const time = (12 << 11) | (0 << 5) | 0;
    const expected = Math.floor(new Date(2026, 0, 15, 12, 0, 0).getTime() / 1000);
    assert.equal(dosDateTimeToUnixSeconds(time, date), expected);
  });

  it("returns 0 for an invalid month", () => {
    const date = ((2026 - 1980) << 9) | (13 << 5) | 1;
    assert.equal(dosDateTimeToUnixSeconds(0, date), 0);
  });
});

describe("applyManifestOrigin", () => {
  it("uses manifest origin size ahead of the extra field", () => {
    const primary = applyManifestOrigin(
      {
        path: "report.pdf",
        origin: { uri: "https://example.org/files/report.pdf", size: 490321, mtime: 1_700_000_000 },
      },
      { originSize: 12, originCrc32: "4a6420c0" },
    );
    assert.equal(primary.originSize, 490321);
    assert.equal(primary.originUri, "https://example.org/files/report.pdf");
    assert.equal(primary.originMtime, 1_700_000_000);
    assert.equal(primary.originCrc32, "4a6420c0");
  });
});

describe("openPackage", () => {
  it("keeps a trimmed package digest", async () => {
    const opened = await openPackage(
      manifestArchive({ root: "wiki", digest: "  Two tiny text files.  ", primaries: [] }),
      { filename: "sample.zipwiki" },
    );
    assert.equal(opened.digest, "Two tiny text files.");
    assert.equal(opened.filename, "sample.zipwiki");
  });

  it("keeps a trimmed package notice", async () => {
    const opened = await openPackage(
      manifestArchive({ root: "wiki", notice: "  Sample data only.  ", primaries: [] }),
      { filename: "sample.zipwiki" },
    );
    assert.equal(opened.notice, "Sample data only.");
  });

  it("omits a blank digest", async () => {
    const opened = await openPackage(manifestArchive({ root: "wiki", digest: "   ", primaries: [] }), {
      filename: "sample.zipwiki",
    });
    assert.equal(opened.digest, undefined);
  });

  it("exposes the shared reader and entry bytes", async () => {
    const opened = await openPackage(manifestArchive({ root: "wiki", primaries: [] }), {
      filename: "sample.zipwiki",
    });
    assert.equal(opened.entryCount, 1);
    const bytes = await opened.reader.readEntry("META-INF/manifest.json");
    assert.ok(bytes.byteLength > 0);
    const viaHelper = await readEntryBytes(opened, opened.entries[0]!);
    assert.deepEqual(viaHelper, bytes);
  });

  it("accepts a Blob and takes its name from a File", async () => {
    const buf = manifestArchive({ root: "wiki", digest: "Blob digest", primaries: [] });
    const file = new File([buf], "from-file.zipwiki");
    const opened = await openPackage(file);
    assert.equal(opened.filename, "from-file.zipwiki");
    assert.equal(opened.digest, "Blob digest");
  });
});
