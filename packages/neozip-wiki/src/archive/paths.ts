import { isAbsolute, resolve } from "node:path";

/**
 * Directory the user invoked from. `pnpm --filter … exec` changes cwd to the
 * package; pnpm sets `INIT_CWD` to the original directory.
 */
export function invocationDir(): string | undefined {
  const raw = process.env.INIT_CWD?.trim();
  if (!raw) return undefined;
  return resolve(raw);
}

/** Resolve a user path against the invocation directory, else cwd. */
export function resolveRepoPath(path: string): string {
  if (path === "-" || isAbsolute(path)) return path;
  const inv = invocationDir();
  if (inv && inv !== process.cwd()) return resolve(inv, path);
  return resolve(process.cwd(), path);
}

export function fail(err: unknown): never {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
