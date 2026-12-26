/** Token matching, passage windows, and phrase search over stored text. */

export const PASSAGE_CHARS = 4_000;
/** Larger window when seeding a section/clause hit. */
export const DEEP_PASSAGE_CHARS = 8_000;
/** One `read` follow slice. */
export const FOLLOW_CHARS = 12_000;
export const PHRASE_HITS = 8;
const PHRASE_WINDOW = 240;

/** Lowercase alphanumeric tokens of length >= 2. */
export function tokenizeSearchQuery(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

/** `weight` for each token found anywhere in `text` (case-insensitive). */
export function scoreField(text: string | undefined, tokens: string[], weight: number): number {
  if (!text || tokens.length === 0) return 0;
  const hay = text.toLowerCase();
  let score = 0;
  for (const t of tokens) {
    if (hay.includes(t)) score += weight;
  }
  return score;
}

/** One-line snippet around the earliest token match. */
export function snippetAround(text: string, tokens: string[], maxChars: number): string {
  const lower = text.toLowerCase();
  let idx = -1;
  for (const t of tokens) {
    const i = lower.indexOf(t);
    if (i >= 0 && (idx < 0 || i < idx)) idx = i;
  }
  if (idx < 0) {
    return text.replace(/\s+/g, " ").trim().slice(0, maxChars);
  }
  const start = Math.max(0, idx - Math.floor(maxChars / 3));
  let slice = text.slice(start, start + maxChars).replace(/\s+/g, " ").trim();
  if (start > 0) slice = `…${slice}`;
  if (start + maxChars < text.length) slice = `${slice}…`;
  return slice;
}

/** Section / clause vocabulary — prefer these over branding terms that appear early. */
export const SECTION_HINT =
  /^(termination|dissolution|contraction|expansion|section|article|subsection|definitions|findings|intent|purpose|powers|boundaries|merger|repeal|amendment)$/i;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Case-insensitive match; tolerates PDF soft hyphens and hyphenated wraps. */
export function tokenMatchIndex(text: string, token: string): number {
  const needle = token.toLowerCase();
  if (needle.length < 2) return -1;
  const lower = text.toLowerCase();
  const direct = lower.indexOf(needle);
  if (direct >= 0) return direct;
  const flex = needle
    .split("")
    .map((ch) => (/[a-z0-9]/.test(ch) ? `${ch}[\\u00ad\\-]?\\s*` : escapeRegExp(ch)))
    .join("")
    .replace(/\\s\*$/, "");
  const match = new RegExp(flex, "i").exec(text);
  return match ? match.index : -1;
}

/** Last match — section headings often appear in a TOC before the real clause. */
export function tokenMatchLastIndex(text: string, token: string): number {
  let last = -1;
  let from = 0;
  while (from < text.length) {
    const slice = text.slice(from);
    const at = tokenMatchIndex(slice, token);
    if (at < 0) break;
    last = from + at;
    from = last + Math.max(1, token.length);
  }
  return last;
}

function countTokenMatches(text: string, token: string, cap = 40): number {
  let count = 0;
  let from = 0;
  while (count < cap) {
    const slice = text.slice(from);
    const at = tokenMatchIndex(slice, token);
    if (at < 0) break;
    count += 1;
    from += at + Math.max(1, token.length);
  }
  return count;
}

/**
 * Prefer rare / section-like tokens (e.g. termination) over frequent branding
 * terms (e.g. stewardship) that dominate the start of legislation.
 */
export function bestPassageOffset(text: string, tokens: string[]): number {
  const candidates = tokens.filter((token) => token.length >= 3);
  let bestAt = -1;
  let bestScore = -1;
  for (const token of candidates) {
    const section = SECTION_HINT.test(token);
    const at = section ? tokenMatchLastIndex(text, token) : tokenMatchIndex(text, token);
    if (at < 0) continue;
    const count = countTokenMatches(text, token);
    const sectionBonus = section ? 24 : 0;
    const rarityBonus = count === 1 ? 10 : count <= 3 ? 4 : count <= 8 ? 1 : 0;
    const score = sectionBonus + rarityBonus + token.length / Math.max(1, count);
    if (score > bestScore) {
      bestScore = score;
      bestAt = at;
    }
  }
  return bestAt;
}

export function sliceAroundOffset(
  text: string,
  idx: number,
  maxChars: number,
): { text: string; truncated: boolean } {
  const start = Math.max(0, idx - Math.floor(maxChars / 3));
  let slice = text.slice(start, start + maxChars);
  const truncated = start > 0 || start + maxChars < text.length;
  if (start > 0) slice = `…${slice}`;
  if (start + maxChars < text.length) slice = `${slice}…`;
  return { text: slice, truncated };
}

export function passageAround(
  text: string,
  tokens: string[],
  maxChars = PASSAGE_CHARS,
): { text: string; truncated: boolean } | null {
  const idx = bestPassageOffset(text, tokens);
  if (idx < 0) return null;
  return sliceAroundOffset(text, idx, maxChars);
}

/**
 * Exact phrase first; if missing, find a window that contains all significant
 * tokens (helps section headings buried deep in legislation).
 */
export function findPhraseOffset(text: string, phrase: string): number {
  const needle = phrase.trim().replace(/\s+/g, " ");
  if (needle.length < 2) return -1;
  const exact = tokenMatchIndex(text, needle);
  if (exact >= 0) return exact;
  const tokens = needle
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3);
  if (tokens.length === 0) return -1;
  if (tokens.length === 1) return tokenMatchIndex(text, tokens[0]!);
  const primary = [...tokens].sort((a, b) => b.length - a.length)[0]!;
  let from = 0;
  while (from < text.length) {
    const slice = text.slice(from);
    const at = tokenMatchIndex(slice, primary);
    if (at < 0) return -1;
    const abs = from + at;
    const windowStart = Math.max(0, abs - 400);
    const windowEnd = Math.min(text.length, abs + primary.length + 400);
    const window = text.slice(windowStart, windowEnd);
    if (tokens.every((token) => tokenMatchIndex(window, token) >= 0)) return abs;
    from = abs + Math.max(1, primary.length);
  }
  return -1;
}

/** Single-line window of about 240 characters around a phrase hit. */
export function phraseWindow(text: string, at: number, phraseLength: number): string {
  const start = Math.max(0, at - Math.floor((PHRASE_WINDOW - phraseLength) / 2));
  let slice = text.slice(start, start + PHRASE_WINDOW).replace(/\s+/g, " ").trim();
  if (start > 0) slice = `…${slice}`;
  if (start + PHRASE_WINDOW < text.length) slice = `${slice}…`;
  return slice;
}

export type FollowWindow = {
  text: string;
  offset: number;
  next: number;
  total: number;
};

/** One slice of a stored text file. `next` is the offset of the following slice. */
export function followWindow(text: string, offset = 0, maxChars = FOLLOW_CHARS): FollowWindow {
  const total = text.length;
  const start = Number.isFinite(offset) && offset > 0 ? Math.min(Math.floor(offset), total) : 0;
  const end = Math.min(total, start + maxChars);
  return { text: text.slice(start, end), offset: start, next: end, total };
}

/** Header the model uses to ask for the next slice. */
export function formatFollowWindow(window: FollowWindow): string {
  return `offset ${window.offset}\nnext ${window.next}\ntotal ${window.total}\n\n${window.text}`;
}
