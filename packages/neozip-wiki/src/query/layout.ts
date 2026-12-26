/** Resolve a package's declared layout inside a query step. */
import type { WikiEntry } from "../core/entry.js";
import {
  DEFAULT_LAYOUT,
  findManifestEntry,
  layoutFromManifest,
  type PackageLayout,
} from "../core/layout.js";
import type { ReadStep } from "./drive.js";

/**
 * Read `META-INF/manifest.json` and return the layout it declares. A missing
 * or unreadable manifest gives the standard `wiki/` layout.
 */
export function* layoutSteps(entries: readonly WikiEntry[]): ReadStep<PackageLayout> {
  const manifest = findManifestEntry(entries);
  if (!manifest) return DEFAULT_LAYOUT;
  try {
    const text = yield { path: manifest.name };
    return text ? layoutFromManifest(JSON.parse(text)) : DEFAULT_LAYOUT;
  } catch {
    return DEFAULT_LAYOUT;
  }
}
