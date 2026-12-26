import { copyFileSync, mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, makeTempDir, removeDir, runCli } from 'neozip-test-kit';
import { setupSuiteIsolation } from './_helpers';

describe('prune JSON stdout survives a pipe', () => {
  setupSuiteIsolation();

  let workDir: string;

  beforeAll(() => {
    workDir = realpathSync(makeTempDir('neozip-prune-json-pipe-'));
  });

  afterAll(() => {
    if (workDir) removeDir(workDir);
  });

  it('returns the full prune create JSON when stdout is larger than one pipe chunk', () => {
    const srcDir = join(workDir, 'docs');
    mkdirSync(srcDir, { recursive: true });
    const sources = ['Ch_2025-001.docx', 'Ch_2025-002.docx', 'Ch_2025-003.docx'];
    const files: string[] = [];
    for (let i = 0; i < 40; i++) {
      for (const name of sources) {
        const dst = join(srcDir, `${String(i).padStart(2, '0')}-${name}`);
        copyFileSync(fixture(`office/cli-variants/${name}`), dst);
        files.push(dst);
      }
    }

    const archive = join(workDir, 'many.nzip');
    const created = runCli('neozip', ['prune', 'create', '--format', 'json', '-q', archive, ...files], {
      cwd: workDir,
      timeoutMs: 120_000,
    });
    expect(created.code, created.output).toBe(0);
    expect(created.stdout.length).toBeGreaterThan(8192);
    const json = JSON.parse(created.stdout) as { ok: boolean; command: string; action: string };
    expect(json.ok).toBe(true);
    expect(json.command).toBe('prune');
    expect(json.action).toBe('create');

    const verified = runCli('neozip', ['prune', 'verify', '--format', 'json', archive], {
      cwd: workDir,
      timeoutMs: 120_000,
    });
    expect(verified.code, verified.output).toBe(0);
    expect(verified.stdout.length).toBeGreaterThan(8192);
    expect((JSON.parse(verified.stdout) as { ok: boolean }).ok).toBe(true);
  });
});
