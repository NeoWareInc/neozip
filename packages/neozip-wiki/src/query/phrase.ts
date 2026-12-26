/** Exact phrase scan and paged follow reads over stored text. */
import type { WikiEntry } from "../core/entry.js";
import type { PackageLayout } from "../core/layout.js";
import type { ReadStep } from "./drive.js";
import { layoutSteps } from "./layout.js";
import { NO_EXTRACT_REASON, TEXT_PRIMARY_SCAN_BYTES, queryReadKind } from "./read-kind.js";
import {
  PHRASE_HITS,
  findPhraseOffset,
  followWindow,
  phraseWindow,
  type FollowWindow,
} from "./text.js";

export type PhraseHit = {
  path: string;
  text: string;
  kind: "parsed" | "okf" | "original";
  /** Character index of the phrase in the stored text. */
  offset: number;
};

function phraseKind(path: string, layout: PackageLayout): PhraseHit["kind"] {
  if (path.startsWith(layout.okfRoot)) return "okf";
  if (path.startsWith(layout.parsed)) return "parsed";
  return "original";
}

/**
 * Exact phrase scan of concept cards, parsed markdown, and stored text
 * primaries. Unparsed PDF, Office, and image bytes are not opened.
 */
export function* phraseSteps(entries: readonly WikiEntry[], phrase: string): ReadStep<PhraseHit[]> {
  const needle = phrase.trim().replace(/\s+/g, " ");
  if (needle.length < 2) return [];
  const layout = yield* layoutSteps(entries);
  const hits: PhraseHit[] = [];
  for (const entry of entries) {
    if (hits.length >= PHRASE_HITS) break;
    const name = entry.name.replace(/\\/g, "/");
    if (queryReadKind(name, layout) !== "text") continue;
    if (entry.uncompressedSize > TEXT_PRIMARY_SCAN_BYTES) continue;
    const text = yield { path: entry.name };
    if (!text) continue;
    const at = findPhraseOffset(text, needle);
    if (at < 0) continue;
    hits.push({
      path: name,
      kind: phraseKind(name, layout),
      offset: at,
      text: phraseWindow(text, at, needle.length),
    });
  }
  return hits;
}

export function formatPhraseHits(phrase: string, hits: PhraseHit[]): string {
  if (hits.length === 0) {
    return (
      `No stored text contains "${phrase}". ` +
      "Try a shorter exact phrase from the document (for example a section heading)."
    );
  }
  return hits
    .map((hit, index) => `${index + 1}. ${hit.path} (${hit.kind}) offset ${hit.offset}\n${hit.text}`)
    .join("\n\n");
}

/** Load one model-requested path, or refuse when pack stored no extract. */
export function* followSteps(
  entries: readonly WikiEntry[],
  requestPath: string,
  offset = 0,
  maxChars?: number,
): ReadStep<FollowWindow | { error: string }> {
  const name = requestPath.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  const kind = queryReadKind(name, yield* layoutSteps(entries));
  if (kind === "binary") return { error: NO_EXTRACT_REASON };
  if (kind !== "text") return { error: "That path cannot be read from this package." };
  if (!entries.some((entry) => entry.name === name)) return { error: `Not in this package: ${name}` };
  const text = yield { path: name };
  if (text == null) return { error: `Could not read ${name}` };
  return followWindow(text, offset, maxChars);
}
