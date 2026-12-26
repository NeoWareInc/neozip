export interface ExternalSetInfo {
  /** Directory under the external corpus root. */
  path: string;
  /** Only these subdirectories of `path` (default: all of it). */
  subdirs?: string[];
  /** Only files with these extensions (lower-case, with dot). */
  extensions?: string[];
  description?: string;
  source?: string;
  license?: string;
  citation?: string;
  redistributable?: boolean;
  fetchable?: boolean;
  fileCount?: number;
  bytes?: number;
  sha256?: string;
  files?: Record<string, string>;
}

export interface ExternalSet {
  name: string;
  info: ExternalSetInfo;
  dir: string;
  available: boolean;
  /** Matching files on disk, sorted by path. */
  files: string[];
  /** First `n` files (deterministic sample). */
  sample(n: number): string[];
}

/** Monorepo root: the nearest directory above the working directory with `pnpm-workspace.yaml`. */
export function repoRoot(): string;
/** Absolute path of a package directory, e.g. `packageDir('neozip-cli')`. */
export function packageDir(name: string): string;
/** Committed shared test data (`test-corpus/` at the repo root). */
export function corpusDir(): string;
/** Absolute path of a committed fixture, e.g. `fixture('sample/references.txt')`. Throws if missing. */
export function fixture(rel: string): string;
/** Root of the external corpus (`NEOZIP_CORPUS_DIR`, default `~/NeoZipCorpus`). */
export function externalCorpusRoot(): string;
export function loadExternalManifest(): { version: number; sets: Record<string, ExternalSetInfo> };
export function externalSetNames(): string[];
export function walkFiles(dir: string): string[];
export function setFilesOnDisk(info: ExternalSetInfo): string[];
/**
 * Resolve an external corpus set declared in `test-corpus/external/MANIFEST.json`.
 * Only presence is checked here; `pnpm corpus:verify` checks the hashes.
 */
export function externalSet(name: string): ExternalSet;
/** Like `externalSet`, but exits the process with code 2 and a hint when the set is missing. */
export function requireExternalSet(name: string): ExternalSet;
