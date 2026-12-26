import assert from "node:assert/strict";
import { grepTextLines, grepArchiveEntries } from "./grep-content.js";

const defaultLineOptions = {
  mode: "keyword" as const,
  caseSensitive: false,
  maxSnippetChars: 200,
  contextLines: 0,
};

describe("grepTextLines", () => {
  const sample = [
    "import fs from 'fs';",
    "export function handleError(err) {",
    "  console.error(err);",
    "}",
    "function other() {}",
  ].join("\n");

  it("matches keyword case-insensitively", () => {
    const matches = grepTextLines(sample, "handleerror", defaultLineOptions);
    assert.equal(matches.length, 1);
    assert.equal(matches[0].line, 2);
    assert.match(matches[0].snippet, /handleError/);
  });

  it("matches regex pattern", () => {
    const matches = grepTextLines(sample, "function\\s+\\w+", {
      ...defaultLineOptions,
      mode: "regex",
    });
    assert.equal(matches.length, 2);
    assert.equal(matches[0].line, 2);
    assert.equal(matches[1].line, 5);
  });

  it("throws on invalid regex", () => {
    assert.throws(
      () =>
        grepTextLines(sample, "[invalid", {
          ...defaultLineOptions,
          mode: "regex",
        }),
      /Invalid regex pattern/
    );
  });

  it("caps snippet length", () => {
    const longLine = "x".repeat(300);
    const matches = grepTextLines(longLine, "x", {
      ...defaultLineOptions,
      maxSnippetChars: 50,
    });
    assert.equal(matches.length, 1);
    assert.equal(matches[0].snippet.length, 51); // 50 chars + ellipsis
    assert.ok(matches[0].snippet.endsWith("…"));
  });

  it("includes context lines when requested", () => {
    const matches = grepTextLines(sample, "console.error", {
      ...defaultLineOptions,
      contextLines: 1,
    });
    assert.equal(matches.length, 1);
    assert.deepEqual(matches[0].contextBefore, [
      "export function handleError(err) {",
    ]);
    assert.deepEqual(matches[0].contextAfter, ["}"]);
  });
});

describe("grepArchiveEntries", () => {
  it("scans text-safe entries and skips directories", async () => {
    const entries = [
      { fileName: "src/app.ts", isDirectory: false, uncompressedSize: 100 },
      { fileName: "src/", isDirectory: true, uncompressedSize: 0 },
      { fileName: "bin/app.exe", isDirectory: false, uncompressedSize: 100 },
    ];

    const zip = {
      extractToBuffer: async (entry: any) => {
        if (entry.fileName === "src/app.ts") {
          return Buffer.from("export function hello() {}\n", "utf-8");
        }
        return Buffer.from([0, 1, 2, 3]);
      },
    };

    const result = await grepArchiveEntries("/tmp/test.nzip", zip, entries, {
      pattern: "function hello",
      mode: "keyword",
      caseSensitive: false,
      maxMatches: 100,
      maxSnippetChars: 200,
      maxFileBytes: 1048576,
      contextLines: 0,
    });

    assert.equal(result.filesScanned, 1);
    assert.ok(result.filesSkipped >= 2);
    assert.equal(result.matchCount, 1);
    assert.equal(result.matches[0].path, "src/app.ts");
    assert.equal(result.matches[0].line, 1);
  });

  it("respects maxMatches and sets truncated", async () => {
    const entries = [
      { fileName: "a.txt", isDirectory: false, uncompressedSize: 10 },
      { fileName: "b.txt", isDirectory: false, uncompressedSize: 10 },
    ];

    const zip = {
      extractToBuffer: async () => Buffer.from("match line\nmatch line\n", "utf-8"),
    };

    const result = await grepArchiveEntries("/tmp/test.nzip", zip, entries, {
      pattern: "match",
      mode: "keyword",
      caseSensitive: false,
      maxMatches: 2,
      maxSnippetChars: 200,
      maxFileBytes: 1048576,
      contextLines: 0,
    });

    assert.equal(result.matchCount, 2);
    assert.equal(result.truncated, true);
  });

  it("filters by pathFilter glob", async () => {
    const entries = [
      { fileName: "src/app.ts", isDirectory: false, uncompressedSize: 50 },
      { fileName: "lib/util.ts", isDirectory: false, uncompressedSize: 50 },
    ];

    const zip = {
      extractToBuffer: async () => Buffer.from("needle\n", "utf-8"),
    };

    const result = await grepArchiveEntries("/tmp/test.nzip", zip, entries, {
      pattern: "needle",
      mode: "keyword",
      caseSensitive: false,
      pathFilter: "src/**",
      maxMatches: 100,
      maxSnippetChars: 200,
      maxFileBytes: 1048576,
      contextLines: 0,
    });

    assert.equal(result.filesScanned, 1);
    assert.equal(result.matches[0].path, "src/app.ts");
  });
});
