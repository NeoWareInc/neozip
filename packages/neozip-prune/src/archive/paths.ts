import { isAbsolute, relative, resolve, sep } from 'path';

/** Normalise an archive entry name and reject unsafe ones. */
export function normalizeEntryName(name: string): string {
  const n = name.replace(/\\/g, '/').replace(/^\.\/+/, '');
  if (n.length === 0) throw new Error('empty entry name');
  if (n.startsWith('/') || /^[a-zA-Z]:/.test(n)) throw new Error(`absolute entry name: ${name}`);
  if (n.split('/').some((p) => p === '..'))
    throw new Error(`entry name escapes the archive: ${name}`);
  if (n.toUpperCase().startsWith('META-INF/')) throw new Error(`reserved entry name: ${name}`);
  return n;
}

/** Resolve an entry name below `dir`, refusing anything that would land outside it. */
export function safeOutputPath(dir: string, name: string): string {
  const root = resolve(dir);
  const target = resolve(root, name.replace(/\\/g, '/'));
  const rel = relative(root, target);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) {
    throw new Error(`refusing to write outside ${root}: ${name}`);
  }
  return target;
}

export function isAscii(s: string): boolean {
  return !/[^\x20-\x7e]/.test(s);
}
