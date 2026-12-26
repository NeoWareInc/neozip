import * as fs from 'fs';
import * as path from 'path';

const PACKAGE_NAME = 'neozip-cli';

/** Walk upward from startDir to find the installed neozip-cli package root. */
export function resolvePackageRoot(startDir: string = __dirname): string {
  let dir = startDir;
  for (;;) {
    const pkgPath = path.join(dir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { name?: string };
        if (pkg.name === PACKAGE_NAME) return dir;
      } catch {
        // keep walking
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(
    `Could not locate ${PACKAGE_NAME} installation. Reinstall with: npm install -g ${PACKAGE_NAME}`,
  );
}

/** Absolute path to the bundled skills/ directory shipped with the package. */
export function resolveBundledSkillsDir(): string {
  const skillsDir = path.join(resolvePackageRoot(), 'skills');
  if (!fs.existsSync(skillsDir)) {
    throw new Error(`Bundled skills directory not found at ${skillsDir}`);
  }
  return skillsDir;
}

/** Skill folder names that contain a SKILL.md entrypoint. */
export function listSkillNames(skillsDir: string): string[] {
  return fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => fs.existsSync(path.join(skillsDir, name, 'SKILL.md')))
    .sort();
}

const SKILLS_ADD_FALLBACK = 'https://github.com/NeoWareInc/neozip/tree/main/packages/neozip-cli';

/** GitHub URL for npx skills add (from package.json repository). */
export function resolveSkillsAddUrl(): string {
  try {
    const pkgPath = path.join(resolvePackageRoot(), 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      repository?: string | { url?: string; directory?: string };
    };
    const raw =
      typeof pkg.repository === 'string'
        ? pkg.repository
        : pkg.repository?.url ?? '';
    const normalized = raw.replace(/^git\+/, '').replace(/\.git$/, '');
    if (normalized.startsWith('http')) {
      const directory =
        typeof pkg.repository === 'object' ? pkg.repository.directory?.replace(/^\/|\/$/g, '') : '';
      return directory ? `${normalized}/tree/main/${directory}` : normalized;
    }
  } catch {
    // fall through
  }
  return SKILLS_ADD_FALLBACK;
}
