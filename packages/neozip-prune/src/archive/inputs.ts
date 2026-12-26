import { basename } from 'path';
import { normalizeEntryName } from './paths';

export interface InputFile {
  /** Entry name inside the archive. */
  name: string;
  data?: Buffer;
  /** Read from this path when `data` is not given. */
  path?: string;
  mtime?: Date;
}

/** A path (stored under its base name) or an explicit input. */
export type FileInput = string | InputFile;

export function resolveInputs(files: readonly FileInput[]): InputFile[] {
  const seen = new Set<string>();
  return files.map((f) => {
    const input = typeof f === 'string' ? { name: basename(f), path: f } : f;
    const name = normalizeEntryName(input.name);
    if (seen.has(name)) throw new Error(`duplicate entry name: ${name}`);
    seen.add(name);
    return { ...input, name };
  });
}
