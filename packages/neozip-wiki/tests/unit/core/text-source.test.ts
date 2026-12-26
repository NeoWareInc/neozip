import assert from "node:assert/strict";
import {
  isTextDocumentSource,
  isTextMimeType,
  isTextPrimary,
  looksLikeText,
} from "../../../src/core/text-source.js";
import { queryReadKind } from "../../../src/query/read-kind.js";

const utf8 = (s: string) => new TextEncoder().encode(s);

describe("text primaries", () => {
  it("recognises text formats by name, never office or PDF", () => {
    for (const name of ["a.md", "b.TXT", "c.csv", "d.json", "e.yaml", "src/f.ts", "g.html", "README", "Makefile"]) {
      assert.equal(isTextDocumentSource(name), true, name);
    }
    for (const name of ["a.pdf", "b.docx", "c.rtf", "d.png", "e.bin", "f.zip", "noext"]) {
      assert.equal(isTextDocumentSource(name), false, name);
    }
  });

  it("classifies MIME types", () => {
    assert.equal(isTextMimeType("text/plain; charset=utf-8"), true);
    assert.equal(isTextMimeType("application/json"), true);
    assert.equal(isTextMimeType("application/pdf"), false);
    assert.equal(isTextMimeType(undefined), false);
  });

  it("sniffs UTF-8 bytes and rejects NULs and invalid sequences", () => {
    assert.equal(looksLikeText(utf8("plain words, naïve café\n")), true);
    assert.equal(looksLikeText(new Uint8Array([0x41, 0x00, 0x42])), false);
    assert.equal(looksLikeText(new Uint8Array([0xc3, 0x28])), false);
    assert.equal(looksLikeText(new Uint8Array()), false);
  });

  it("needs a known text name and UTF-8 bytes; unknown types are never text", () => {
    assert.equal(isTextPrimary("notes.md", utf8("hello\n")), true);
    assert.equal(isTextPrimary("notes.dat", utf8("hello\n")), false);
    assert.equal(isTextPrimary("CHANGES", utf8("hello\n")), false);
    assert.equal(isTextPrimary("clip.ts", new Uint8Array([0x47, 0x00, 0x11, 0x10])), false);
    assert.equal(isTextPrimary("scan.pdf", utf8("%PDF-1.4\n")), false);
    assert.equal(isTextPrimary("empty.md", new Uint8Array()), true);
    assert.equal(isTextPrimary("empty.bin", new Uint8Array()), false);
  });

  it("lets readers open text primaries by name only", () => {
    assert.equal(queryReadKind("notes.txt"), "text");
    assert.equal(queryReadKind("readings.dat"), "reject");
    assert.equal(queryReadKind("scan.pdf"), "binary");
    assert.equal(queryReadKind("photo.png"), "binary");
    assert.equal(queryReadKind("wiki/okf/x.json"), "reject");
  });
});
