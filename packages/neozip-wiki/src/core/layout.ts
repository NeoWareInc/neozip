/**
 * Where a package keeps its AI material, as its own manifest declares it
 * (NEOZIP_APPNOTE §3.1, §4.3, §4.4). Readers resolve paths from here and never
 * assume `wiki/`.
 */
import { BUNDLE_PATHS } from "./constants.js";

/** AI roots a writer may emit (§1.2). */
export const AI_ROOTS = ["wiki", "ai", "context"] as const;

/** Pre-0.2 prototype root. Readers accept it; writers must not emit it. */
export const RETIRED_AI_ROOT = "codex" as const;

export type PackageLayout = {
  /** AI root without a trailing slash, e.g. `wiki`. */
  aiRoot: string;
  /** Parse directory under the root, e.g. `parsed`. */
  parsedDir: string;
  /** AI root prefix, e.g. `wiki/`. */
  rootPrefix: string;
  /** Parse prefix, e.g. `wiki/parsed/`. */
  parsed: string;
  /** OKF prefix, e.g. `wiki/okf/`. */
  okfRoot: string;
  /** OKF index entry, e.g. `wiki/okf/index.md`. */
  okfIndex: string;
  /** Legacy search index entry, e.g. `wiki/search.json`. */
  searchIndex: string;
  /** `ai.primaries[].mimeType` by primary path. */
  mimeTypes: ReadonlyMap<string, string>;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** A declared archive path, without leading or trailing slashes. Undefined when unusable. */
function cleanPath(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const path = value.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  if (!path || path.split("/").some((seg) => seg === "" || seg === "." || seg === "..")) {
    return undefined;
  }
  return path;
}

/** Layout declared by a parsed manifest. Missing or unusable fields use the defaults. */
export function layoutFromManifest(manifest: unknown): PackageLayout {
  const ai = asRecord(asRecord(manifest)?.ai);
  const okf = asRecord(ai?.okf);
  const aiRoot = cleanPath(ai?.root) ?? BUNDLE_PATHS.aiRoot;
  const parsedDir = cleanPath(ai?.parsedDir) ?? BUNDLE_PATHS.parsedDir;
  const okfRoot = `${cleanPath(okf?.root) ?? `${aiRoot}/okf`}/`;
  const mimeTypes = new Map<string, string>();
  for (const item of Array.isArray(ai?.primaries) ? ai.primaries : []) {
    const primary = asRecord(item);
    if (typeof primary?.path === "string" && typeof primary.mimeType === "string") {
      mimeTypes.set(primary.path, primary.mimeType);
    }
  }
  return {
    aiRoot,
    parsedDir,
    rootPrefix: `${aiRoot}/`,
    parsed: `${aiRoot}/${parsedDir}/`,
    okfRoot,
    okfIndex: cleanPath(okf?.index) ?? `${okfRoot}index.md`,
    searchIndex: `${aiRoot}/search.json`,
    mimeTypes,
  };
}

/** The standard `wiki/` layout, used when a package has no manifest. */
export const DEFAULT_LAYOUT: PackageLayout = layoutFromManifest(null);

/** Reserved-path compare: ASCII case-insensitive, `\` equal to `/` (§1.3). */
export function isManifestPath(name: string): boolean {
  return name.replace(/\\/g, "/").toLowerCase() === "meta-inf/manifest.json";
}

/** True for any entry under `META-INF/`, in any ASCII case. */
export function isMetaPath(name: string): boolean {
  return name.replace(/\\/g, "/").toLowerCase().startsWith("meta-inf/");
}

/**
 * The manifest entry in any ASCII case. Throws when the archive has more than
 * one: it is malformed, and no copy may be picked silently (§1.3).
 */
export function findManifestEntry<T extends { name: string }>(
  entries: readonly T[],
): T | undefined {
  const found = entries.filter((e) => isManifestPath(e.name));
  if (found.length > 1) {
    const names = found.map((e) => `"${e.name}"`).join(", ");
    const err = new Error(
      `malformed archive: ${BUNDLE_PATHS.manifest} appears ${found.length} times: ${names}`,
    );
    throw Object.assign(err, { code: "invalid_package" });
  }
  return found[0];
}

/** OKF concept or topic card: markdown under the OKF root, except the index and log. */
export function isConceptPath(name: string, layout: PackageLayout = DEFAULT_LAYOUT): boolean {
  return (
    name.startsWith(layout.okfRoot) &&
    name.endsWith(".md") &&
    name !== layout.okfIndex &&
    !name.endsWith("/index.md") &&
    !name.endsWith("/log.md")
  );
}

/**
 * Entries under a second registered AI root (§1.2 allows one per package).
 * A folder of documents that happens to be named `context/` is not a second
 * root: only undeclared `parsed/` and `okf/` material counts.
 */
export function mixedAiRootEntries(
  names: Iterable<string>,
  layout: PackageLayout,
  primaryPaths: ReadonlySet<string>,
): string[] {
  const others = [...AI_ROOTS, RETIRED_AI_ROOT].filter((root) => root !== layout.aiRoot);
  return [...names].filter(
    (name) =>
      !name.endsWith("/") &&
      !name.startsWith(layout.rootPrefix) &&
      !primaryPaths.has(name) &&
      others.some((root) => name.startsWith(`${root}/okf/`) || name.startsWith(`${root}/parsed/`)),
  );
}
