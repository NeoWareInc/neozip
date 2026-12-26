import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describeCorpus, runCli, useTempDir } from 'neozip-test-kit';
import { assertBuiltBins } from '../e2e/_helpers';

function walkDir(dir: string, exts?: Set<string>): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith('.')) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      out.push(...walkDir(p, exts));
    } else if (!exts || exts.has(name.slice(name.lastIndexOf('.')).toLowerCase())) {
      out.push(p);
    }
  }
  return out;
}

describeCorpus('small-business-templates', (set) => {
  const makeDir = useTempDir('neozip-corpus-sbt-');

  beforeAll(() => {
    assertBuiltBins();
  });

  it('prunes small-business-templates with >= 60% saving and verifies byte-exact reconstruction', () => {
    const dir = realpathSync(makeDir());
    const subdirs = ['docx', 'xlsx', 'pptx', 'pdf', 'templates'];
    const files = subdirs.flatMap((sub) => walkDir(join(set.dir, sub)));
    expect(files.length).toBeGreaterThan(0);

    const inputBytes = files.reduce((sum: number, f: string) => sum + statSync(f).size, 0);
    const archive = join(dir, 'small-business-template-corpus.nzip');

    const created = runCli(
      'neozip',
      ['prune', 'create', '--format', 'json', '-q', archive, ...files],
      {
        cwd: dir,
        timeoutMs: 300_000,
        env: { TMPDIR: dir, TMP: dir, TEMP: dir },
      },
    );
    expect(created.code, `prune create failed: ${created.output}`).toBe(0);
    const createJson = JSON.parse(created.stdout) as { ok: boolean; archiveSize?: number };
    expect(createJson.ok).toBe(true);

    const verified = runCli('neozip', ['prune', 'verify', '--format', 'json', archive], {
      cwd: dir,
      timeoutMs: 300_000,
      env: { TMPDIR: dir, TMP: dir, TEMP: dir },
    });
    expect(verified.code, `prune verify failed: ${verified.output}`).toBe(0);
    expect((JSON.parse(verified.stdout) as { ok: boolean }).ok).toBe(true);

    const archiveBytes = createJson.archiveSize ?? statSync(archive).size;
    const saving = 1 - archiveBytes / inputBytes;
    expect(saving + 1e-9).toBeGreaterThanOrEqual(0.6);
  }, 600_000);
});

describeCorpus('mobile-apps', (set) => {
  const makeDir = useTempDir('neozip-corpus-apk-');

  beforeAll(() => {
    assertBuiltBins();
  });

  it('prunes BinaryEye versioned APKs with >= 0% saving and passes prune verify', (ctx) => {
    const dir = realpathSync(makeDir());
    const files = walkDir(join(set.dir, 'apk'), new Set(['.apk'])).filter((f) =>
      basename(f).startsWith('de.markusfisch.android.binaryeye_'),
    );
    if (files.length === 0) {
      ctx.skip('No BinaryEye APKs present in mobile-apps/apk');
      return;
    }

    const inputBytes = files.reduce((sum, f) => sum + statSync(f).size, 0);
    const archive = join(dir, 'mobile-app-binaryeye.nzip');

    const created = runCli(
      'neozip',
      ['prune', 'create', '--format', 'json', '-q', archive, ...files],
      {
        cwd: dir,
        timeoutMs: 300_000,
        env: { TMPDIR: dir, TMP: dir, TEMP: dir },
      },
    );
    expect(created.code, `prune create failed: ${created.output}`).toBe(0);
    const createJson = JSON.parse(created.stdout) as { ok: boolean; archiveSize?: number };
    expect(createJson.ok).toBe(true);

    const verified = runCli('neozip', ['prune', 'verify', '--format', 'json', archive], {
      cwd: dir,
      timeoutMs: 300_000,
      env: { TMPDIR: dir, TMP: dir, TEMP: dir },
    });
    expect(verified.code, `prune verify failed: ${verified.output}`).toBe(0);
    expect((JSON.parse(verified.stdout) as { ok: boolean }).ok).toBe(true);

    const archiveBytes = createJson.archiveSize ?? statSync(archive).size;
    const saving = 1 - archiveBytes / inputBytes;
    expect(saving + 1e-9).toBeGreaterThanOrEqual(0);
  }, 600_000);
});
