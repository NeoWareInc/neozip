/**
 * Local follow-up after an OKF hit: passages from cited parsed markdown or
 * text primaries, and an explicit gap when pack never stored any text.
 */
import { BUNDLE_PATHS } from "../core/constants.js";
import type { WikiEntry } from "../core/entry.js";
import { resolveOkfResource } from "../core/frontmatter.js";
import type { ReadStep } from "./drive.js";
import { originFromEntries } from "./origin.js";
import { NO_EXTRACT_REASON, queryReadKind } from "./read-kind.js";
import type { EvidenceGap, EvidencePassage, SearchHit } from "./search.js";
import { passageAround, tokenizeSearchQuery } from "./text.js";

export function gapFor(entries: readonly WikiEntry[], path: string): EvidenceGap {
  const origin = originFromEntries(entries, path);
  return {
    path,
    reason: NO_EXTRACT_REASON,
    ...(origin?.originUri ? { originUri: origin.originUri } : {}),
  };
}

export type EvidenceResult = {
  hits: SearchHit[];
  /**
   * Document text cited by the top cards (whether or not a passage was taken):
   * parsed markdown paths, and text primaries that have no parse.
   */
  citedParsePaths: string[];
};

/**
 * For the top OKF cards, follow at most two citations each and at most three
 * passages in total. A citation with no token hit stays a citation. A file
 * that was never extracted becomes a gap. Reads are lenient.
 */
export function* evidenceSteps(
  entries: readonly WikiEntry[],
  hits: SearchHit[],
  query: string,
): ReadStep<EvidenceResult> {
  const tokens = tokenizeSearchQuery(query);
  const cited: string[] = [];
  if (tokens.length === 0) return { hits, citedParsePaths: cited };
  const names = new Set(entries.map((entry) => entry.name));
  let passagesLeft = 3;
  let gapsLeft = 3;
  let cards = 0;
  const out: SearchHit[] = [];
  for (const hit of hits) {
    if (hit.kind !== "okf" || cards >= 3) {
      out.push(hit);
      continue;
    }
    cards += 1;
    const passages: EvidencePassage[] = [];
    const gaps: EvidenceGap[] = [];
    let followed = 0;
    for (const resource of hit.sources ?? []) {
      if (followed >= 2) break;
      const resolved = resolveOkfResource(BUNDLE_PATHS.okfRoot, resource);
      if (!resolved) continue;
      followed += 1;
      const parsePath =
        resolved.startsWith(BUNDLE_PATHS.parsed) && resolved.endsWith(".md")
          ? resolved
          : `${BUNDLE_PATHS.parsed}${resolved}.md`;
      if (names.has(parsePath)) {
        if (!cited.includes(parsePath)) cited.push(parsePath);
        if (passagesLeft <= 0) continue;
        // A card often cites the primary and its parse; both resolve here.
        if (passages.some((passage) => passage.path === parsePath)) continue;
        const markdown = yield { path: parsePath };
        const window = markdown ? passageAround(markdown, tokens) : null;
        if (!window) continue;
        passages.push({ path: parsePath, ...window });
        passagesLeft -= 1;
        continue;
      }
      if (names.has(resolved) && queryReadKind(resolved) === "text") {
        if (!cited.includes(resolved)) cited.push(resolved);
        if (passagesLeft <= 0) continue;
        if (passages.some((passage) => passage.path === resolved)) continue;
        const markdown = yield { path: resolved };
        const window = markdown ? passageAround(markdown, tokens) : null;
        if (!window) continue;
        passages.push({ path: resolved, ...window });
        passagesLeft -= 1;
        continue;
      }
      if (gapsLeft <= 0) continue;
      gaps.push(gapFor(entries, resolved));
      gapsLeft -= 1;
    }
    out.push({
      ...hit,
      ...(passages.length > 0 ? { passages } : {}),
      ...(gaps.length > 0 ? { gaps } : {}),
    });
  }
  return { hits: out, citedParsePaths: cited };
}
