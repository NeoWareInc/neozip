import * as fs from "fs";
import * as path from "path";
import type { InputFile } from "neozip-prune";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";

/**
 * Same naming as `neozip prune` / the neozip-prune CLI: a file keeps its base
 * name; a directory contributes every file below it, named relative to the
 * directory's parent. Every input path is sandbox-validated.
 */
export async function expandPruneInputs(
  inputs: string[],
  sandbox: PathSandbox,
  resourceLimiter: ResourceLimiter,
  excludePath?: string
): Promise<InputFile[]> {
  const skip = excludePath ? path.resolve(excludePath) : undefined;
  const out: InputFile[] = [];
  const add = async (name: string, p: string) => {
    if (skip && path.resolve(p) === skip) return;
    await resourceLimiter.checkFileSize(p);
    out.push({ name, path: p });
  };
  const walk = async (dir: string, root: string) => {
    for (const name of fs.readdirSync(dir).sort()) {
      if (name.startsWith(".")) continue;
      const p = path.join(dir, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) await walk(p, root);
      else if (st.isFile()) await add(path.relative(root, p).split(path.sep).join("/"), p);
    }
  };
  for (const raw of inputs) {
    const p = await sandbox.validatePath(raw);
    if (!fs.existsSync(p)) throw new Error(`Input not found: ${raw}`);
    const st = fs.statSync(p);
    if (st.isDirectory()) await walk(p, path.dirname(p));
    else await add(path.basename(p), p);
  }
  if (out.length === 0) throw new Error("No input files found");
  resourceLimiter.checkEntryCount(out.length);
  return out;
}
