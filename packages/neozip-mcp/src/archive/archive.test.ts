import assert from "node:assert/strict";
import { normalizeEntryPath, findEntryByPath } from "../archive/find-entry.js";
import { buildZipResourceUri, parseZipResourceUri } from "../resources/zip-uri.js";
import { translateJson, translateCsv } from "../translators/index.js";
import { buildEntrySummary } from "../archive/manifest.js";
import { paginateText } from "../archive/read-entry-content.js";
import {
  formatBlockchainVerification,
  formatBlockchainVerificationSummary,
} from "../archive/blockchain-status.js";
import { maskEmail } from "../connection/core.js";

describe("normalizeEntryPath", () => {
  it("rejects path traversal", () => {
    assert.throws(
      () => normalizeEntryPath("../etc/passwd"),
      /must not contain '\.\.'/
    );
  });

  it("normalizes backslashes and leading slashes", () => {
    assert.equal(normalizeEntryPath("\\src\\app.ts"), "src/app.ts");
    assert.equal(normalizeEntryPath("/src/app.ts"), "src/app.ts");
  });
});

describe("findEntryByPath", () => {
  const entries = [
    { fileName: "src/app.ts", isDirectory: false },
    { fileName: "README.md", isDirectory: false },
  ];

  it("finds exact entry", () => {
    const entry = findEntryByPath(entries, "src/app.ts");
    assert.equal(entry.fileName, "src/app.ts");
  });

  it("throws when entry missing", () => {
    assert.throws(() => findEntryByPath(entries, "missing.txt"), /Entry not found/);
  });
});

describe("zip resource URI", () => {
  it("round-trips archive and entry paths", () => {
    const uri = buildZipResourceUri("/tmp/archive.nzip", "src/index.js");
    const parsed = parseZipResourceUri(uri);
    assert.equal(parsed.archivePath, "/tmp/archive.nzip");
    assert.equal(parsed.entryPath, "src/index.js");
  });

  it("parses archive-only URI for manifest", () => {
    const uri = buildZipResourceUri("/tmp/archive.zip");
    const parsed = parseZipResourceUri(uri);
    assert.equal(parsed.archivePath, "/tmp/archive.zip");
    assert.equal(parsed.entryPath, "");
  });
});

describe("translators", () => {
  it("pretty-prints JSON", () => {
    const result = translateJson('{"a":1}');
    assert.match(result.content, /"a": 1/);
    assert.equal(result.format, "json");
  });

  it("truncates large JSON", () => {
    const big = JSON.stringify({ items: Array.from({ length: 1000 }, (_, i) => i) });
    const result = translateJson(big, { maxChars: 200 });
    assert.equal(result.truncated, true);
  });

  it("converts CSV to markdown table", () => {
    const result = translateCsv("name,age\nAlice,30\nBob,25");
    assert.match(result.content, /\| name \| age \|/);
    assert.match(result.content, /\| Alice \| 30 \|/);
    assert.equal(result.format, "csv-markdown");
  });
});

describe("paginateText", () => {
  it("returns pagination metadata", () => {
    const text = "abcdefghijklmnopqrstuvwxyz";
    const page1 = paginateText(text, 0, 10);
    assert.equal(page1.content, "abcdefghij");
    assert.equal(page1.has_more, true);
    assert.equal(page1.next_offset, 10);
    assert.equal(page1.total_characters, 26);

    const page2 = paginateText(text, 10, 10);
    assert.equal(page2.content, "klmnopqrst");
    assert.equal(page2.has_more, true);

    const page3 = paginateText(text, 20, 10);
    assert.equal(page3.content, "uvwxyz");
    assert.equal(page3.has_more, false);
    assert.equal(page3.next_offset, null);
  });
});

describe("buildEntrySummary", () => {
  it("flags text files as text-safe", () => {
    const summary = buildEntrySummary({
      fileName: "src/index.ts",
      uncompressedSize: 100,
      compressedSize: 50,
      cmpMethod: 8,
      isDirectory: false,
    });
    assert.equal(summary.isTextSafe, true);
    assert.equal(summary.recommendedTool, "read_entry");
  });

  it("flags directories as not text-safe", () => {
    const summary = buildEntrySummary({
      fileName: "src/",
      isDirectory: true,
      uncompressedSize: 0,
      compressedSize: 0,
      cmpMethod: 0,
    });
    assert.equal(summary.isTextSafe, false);
  });
});

describe("blockchain verification formatting", () => {
  it("warns when timestamped archive is not upgraded", () => {
    const verification = {
      kind: "timestamped-pending" as const,
      metadataEntry: "META-INF/TS-SUBMIT.NZIP",
      status: "verified" as const,
      verifiedOnChain: true,
      message: "Timestamp verified on blockchain.",
      merkleRoot: "abc123",
      transactionHash: "0xdeadbeef",
      network: "Base Sepolia",
    };

    const lines = formatBlockchainVerification(verification);
    assert.match(lines.join("\n"), /WARNING: Archive has not been upgraded/);
    assert.match(lines.join("\n"), /cannot be verified independently/);

    assert.equal(
      formatBlockchainVerificationSummary(verification),
      "Blockchain verification check: VERIFIED (via Token Service only — not independently verifiable)"
    );
  });

  it("does not warn for confirmed timestamped archives", () => {
    const verification = {
      kind: "timestamped-confirmed" as const,
      metadataEntry: "META-INF/TIMESTAMP.NZIP",
      status: "verified" as const,
      verifiedOnChain: true,
      message: "Timestamp verified on blockchain.",
    };

    const lines = formatBlockchainVerification(verification);
    assert.doesNotMatch(lines.join("\n"), /WARNING:/);
    assert.equal(
      formatBlockchainVerificationSummary(verification),
      "Blockchain verification check: VERIFIED"
    );
  });

  it("warns when timestamp is queued at Token Service", () => {
    const verification = {
      kind: "timestamped-pending" as const,
      metadataEntry: "META-INF/TS-SUBMIT.NZIP",
      status: "pending" as const,
      verifiedOnChain: false,
      message: "The digest has been submitted to NeoZip Token Service and is queued.",
      merkleRoot: "abc123",
    };

    const lines = formatBlockchainVerification(verification);
    assert.match(lines.join("\n"), /submitted to NeoZip Token Service and is queued/);
    assert.match(
      lines.join("\n"),
      /until then the timestamp stays pending/
    );
    assert.doesNotMatch(lines.join("\n"), /WARNING: Archive has not been upgraded/);

    assert.equal(
      formatBlockchainVerificationSummary(verification),
      "Blockchain verification check: PENDING"
    );
  });
});

describe("maskEmail", () => {
  it("masks local part of email addresses", () => {
    assert.equal(maskEmail("user@example.com"), "us***@example.com");
    assert.equal(maskEmail("a@b.co"), "a***@b.co");
    assert.equal(maskEmail("invalid"), "***");
  });
});
