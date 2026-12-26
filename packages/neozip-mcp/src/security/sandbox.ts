import * as fs from "fs";
import * as path from "path";
import * as os from "os";

const DENY_LIST = [
  path.join(os.homedir(), ".ssh"),
  path.join(os.homedir(), ".gnupg"),
  path.join(os.homedir(), ".aws"),
  "/etc/shadow",
  "/etc/passwd",
];

const DENY_WRITE_LIST = [
  path.join(os.homedir(), ".neozip", "wallet.json"),
];

export class PathSandbox {
  private allowedRoots: string[];

  constructor(allowedPaths: string[]) {
    this.allowedRoots = allowedPaths.map((p) => path.resolve(p));
  }

  async validatePath(targetPath: string, write = false): Promise<string> {
    const resolved = path.resolve(targetPath);

    if (resolved.includes("\0")) {
      throw new Error("Path contains null bytes");
    }

    const normalized = path.normalize(resolved);

    let realPath: string;
    try {
      realPath = await fs.promises.realpath(normalized);
    } catch {
      // File may not exist yet (e.g. output path); validate the parent
      const parent = path.dirname(normalized);
      try {
        const realParent = await fs.promises.realpath(parent);
        realPath = path.join(realParent, path.basename(normalized));
      } catch {
        realPath = normalized;
      }
    }

    for (const denied of DENY_LIST) {
      if (realPath.startsWith(denied + path.sep) || realPath === denied) {
        throw new Error(`Access denied: ${targetPath} is in a restricted location`);
      }
    }

    if (write) {
      for (const denied of DENY_WRITE_LIST) {
        if (realPath === denied) {
          throw new Error(`Write access denied: ${targetPath}`);
        }
      }
    }

    const inAllowed = this.allowedRoots.some(
      (root) => realPath.startsWith(root + path.sep) || realPath === root
    );
    if (!inAllowed) {
      throw new Error(
        `Path outside sandbox: ${targetPath} is not within allowed directories`
      );
    }

    return realPath;
  }

  async validatePaths(paths: string[], write = false): Promise<string[]> {
    return Promise.all(paths.map((p) => this.validatePath(p, write)));
  }
}
