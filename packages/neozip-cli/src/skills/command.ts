/**
 * neozip skills — install bundled Agent Skills for Claude, Cursor, and Cowork.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  listSkillNames,
  resolveBundledSkillsDir,
  resolveSkillsAddUrl,
} from './locate';

export type SkillTarget = 'claude' | 'cursor' | 'all';

const TARGETS: Record<Exclude<SkillTarget, 'all'>, string> = {
  claude: path.join(os.homedir(), '.claude', 'skills'),
  cursor: path.join(os.homedir(), '.cursor', 'skills'),
};

function parseArgs(argv: string[]): {
  command: string;
  force: boolean;
  target: SkillTarget;
  outputDir?: string;
  json: boolean;
} {
  let command: string | null = null;
  let force = false;
  let target: SkillTarget = 'all';
  let outputDir: string | undefined;
  let json = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--force') {
      force = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--target' && argv[i + 1]) {
      const t = argv[++i] as SkillTarget;
      if (t !== 'claude' && t !== 'cursor' && t !== 'all') {
        throw new Error('--target must be claude, cursor, or all');
      }
      target = t;
    } else if (arg === '--output-dir' && argv[i + 1]) {
      outputDir = argv[++i];
    } else if (arg === '--help' || arg === '-h') {
      command = 'help';
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown flag: ${arg}`);
    } else if (command === null) {
      command = arg;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }
  return { command: command ?? 'help', force, target, outputDir, json };
}

function symlinkSkill(source: string, dest: string, force: boolean): 'linked' | 'skipped' {
  if (fs.existsSync(dest)) {
    if (!force) {
      const stat = fs.lstatSync(dest);
      if (stat.isSymbolicLink()) {
        const existing = fs.realpathSync(dest);
        if (existing === fs.realpathSync(source)) return 'skipped';
      }
      throw new Error(`Already exists: ${dest} (use --force to replace)`);
    }
    fs.rmSync(dest, { recursive: true, force: true });
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  fs.symlinkSync(source, dest, linkType);
  return 'linked';
}

function installSkills(options: {
  skillsDir: string;
  names: string[];
  target: SkillTarget;
  force: boolean;
}): Array<{ skill: string; target: string; dest: string; action: string }> {
  const targets =
    options.target === 'all'
      ? (Object.keys(TARGETS) as Array<Exclude<SkillTarget, 'all'>>)
      : [options.target];

  const results: Array<{ skill: string; target: string; dest: string; action: string }> = [];

  for (const targetKey of targets) {
    const destRoot = TARGETS[targetKey];
    for (const name of options.names) {
      const source = path.join(options.skillsDir, name);
      const dest = path.join(destRoot, name);
      const action = symlinkSkill(source, dest, options.force);
      results.push({ skill: name, target: targetKey, dest, action });
    }
  }
  return results;
}

function packSkills(
  skillsDir: string,
  names: string[],
  outputDir: string,
): string[] {
  if (spawnSync('zip', ['-h'], { encoding: 'utf8' }).status !== 0) {
    throw new Error(
      'The zip command is not available. Install zip (macOS: built-in) or pack skills manually.',
    );
  }
  fs.mkdirSync(outputDir, { recursive: true });
  const created: string[] = [];
  for (const name of names) {
    const zipPath = path.join(outputDir, `${name}.zip`);
    if (fs.existsSync(zipPath)) fs.rmSync(zipPath);
    const result = spawnSync('zip', ['-r', zipPath, name], {
      cwd: skillsDir,
      encoding: 'utf8',
    });
    if (result.status !== 0) {
      throw new Error(
        `Failed to create ${zipPath}: ${result.stderr?.trim() || result.stdout?.trim() || 'zip failed'}`,
      );
    }
    created.push(zipPath);
  }
  return created;
}

export function skillsUsage(): void {
  console.error(`NeoZip Agent Skills

Bundled skills teach Claude, Cursor, and other agents how to use neozip, neounzip,
and neolist with JSON output, schema introspection, and connect setup.

Usage:
  neozip skills path                         Print bundled skills directory
  neozip skills list [--json]                  List bundled skill names
  neozip skills install [--target TARGET]      Symlink skills into agent folders
  neozip skills pack [--output-dir DIR]        Create Cowork/claude.ai upload ZIPs

Options:
  --target claude|cursor|all   Install destination (default: all)
  --force                      Replace existing symlinks
  --output-dir <dir>           Output directory for pack (default: ./neozip-skills-zips)
  --json                       Machine-readable output (list/install/pack)
  -h, --help                   Show this help

Install targets:
  claude   ~/.claude/skills/     Claude Code
  cursor   ~/.cursor/skills/     Cursor personal skills

Alternative (skills registry):
  npx skills add <repo-url>
  npx skills add <repo-url>/tree/main/skills/neozip-create

Cowork / claude.ai:
  Upload ZIPs from 'neozip skills pack' via Customize > Skills > Upload a skill.
  Each ZIP must contain one skill folder at the root (e.g. neozip-create/SKILL.md).

See also: AGENTS.md, skills/, README.md#for-ai-agents
`);
}

export function runSkillsCommand(argv: string[]): number {
  try {
    const { command, force, target, outputDir, json } = parseArgs(argv);
    const skillsDir = resolveBundledSkillsDir();
    const names = listSkillNames(skillsDir);
    const repoUrl = resolveSkillsAddUrl();

    switch (command) {
      case 'help':
        skillsUsage();
        return 0;

      case 'path': {
        if (json) {
          console.log(JSON.stringify({ ok: true, skillsDir, repoUrl, skills: names }, null, 2));
        } else {
          console.log(skillsDir);
          console.error(`\nInstall: neozip skills install`);
          console.error(`Registry: npx skills add ${repoUrl}`);
        }
        return 0;
      }

      case 'list': {
        if (json) {
          console.log(JSON.stringify({ ok: true, skillsDir, skills: names }, null, 2));
        } else {
          console.log(`Bundled skills (${names.length}) in ${skillsDir}:\n`);
          for (const name of names) console.log(`  ${name}`);
        }
        return 0;
      }

      case 'install': {
        const results = installSkills({ skillsDir, names, target, force });
        if (json) {
          console.log(JSON.stringify({ ok: true, skillsDir, results }, null, 2));
        } else {
          console.log(`Installed NeoZip skills from ${skillsDir}\n`);
          for (const row of results) {
            const verb = row.action === 'linked' ? 'Linked' : 'Skipped (already linked)';
            console.log(`  ${verb}: ${row.skill} → ${row.dest}`);
          }
          console.log('\nReload your agent session so new skills are discovered.');
          console.log(`Or use: npx skills add ${repoUrl}`);
        }
        return 0;
      }

      case 'pack': {
        const outDir = path.resolve(outputDir ?? 'neozip-skills-zips');
        const zips = packSkills(skillsDir, names, outDir);
        if (json) {
          console.log(JSON.stringify({ ok: true, outputDir: outDir, zips }, null, 2));
        } else {
          console.log(`Created ${zips.length} skill ZIP(s) in ${outDir}:\n`);
          for (const zip of zips) console.log(`  ${zip}`);
          console.log(
            '\nUpload each ZIP in Claude Cowork or claude.ai: Customize > Skills > Upload a skill.',
          );
        }
        return 0;
      }

      default:
        throw new Error(`Unknown subcommand: ${command}. Run: neozip skills --help`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (argv.includes('--json')) {
      console.log(JSON.stringify({ ok: false, error: { message } }, null, 2));
    } else {
      console.error(`Error: ${message}`);
      console.error('Run: neozip skills --help');
    }
    return 1;
  }
}
