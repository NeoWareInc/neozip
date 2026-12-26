import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fixture, makeTempDir, removeDir, runCli } from 'neozip-test-kit';
import { expectArchiveCreated, setupSuiteIsolation } from './_helpers';

describe('CLI 2.0 Unified neozip subcommands (replaces test-cli-2-unified.js)', () => {
  setupSuiteIsolation();

  let workDir: string;
  let docxDir: string;
  let docxFiles: string[];

  beforeAll(() => {
    workDir = realpathSync(makeTempDir('neozip-cli2-unified-'));
    docxDir = join(workDir, 'docx');
    mkdirSync(docxDir, { recursive: true });
    docxFiles = ['Ch_2025-001.docx', 'Ch_2025-002.docx', 'Ch_2025-003.docx'].map((name) => {
      const dst = join(docxDir, name);
      copyFileSync(fixture(`office/cli-variants/${name}`), dst);
      return dst;
    });
  });

  afterAll(() => {
    if (workDir) removeDir(workDir);
  });

  it('displays unified help and per-subcommand help', () => {
    const mainHelp = runCli('neozip', ['--help'], { cwd: workDir });
    expect(mainHelp.code).toBe(0);
    expect(mainHelp.stdout).toContain('Usage:');
    expect(mainHelp.stdout).toContain('extract');
    expect(mainHelp.stdout).toContain('list');
    expect(mainHelp.stdout).toContain('prune');
    expect(mainHelp.stdout).toContain('benchmark');

    for (const sub of ['create', 'extract', 'list', 'test', 'prune', 'connect', 'wiki', 'benchmark']) {
      const subHelp = runCli('neozip', [sub, '--help'], { cwd: workDir });
      expect(subHelp.code, `${sub} --help failed: ${subHelp.output}`).toBe(0);
    }
  });

  it('creates standard archive by default, rejects removed -ots flag, and runs extract -t / list JSON envelope', () => {
    const archive = join(workDir, 'smoke.nzip');
    const file = join(workDir, 'a.txt');
    writeFileSync(file, 'hello-cli-2\n');

    const createRes = runCli('neozip', [archive, file, '-q'], { cwd: workDir });
    expect(createRes.code).toBe(0);
    expectArchiveCreated(archive);

    const otsRes = runCli('neozip', ['-ots', join(workDir, 'ots.nzip'), file], { cwd: workDir });
    expect(otsRes.code).not.toBe(0);
    expect(otsRes.output).toMatch(/Unknown option|-ots|opentimestamp/i);

    const testRes = runCli('neozip', ['extract', '-t', '-q', archive], { cwd: workDir });
    expect(testRes.code).toBe(0);

    const listRes = runCli('neozip', ['list', '--format', 'json', archive], { cwd: workDir });
    expect(listRes.code).toBe(0);
    expect(listRes.stderr).not.toContain('deprecated');
    const listJson = JSON.parse(listRes.stdout) as { ok: boolean; archive: unknown; files: unknown[] };
    expect(listJson.ok).toBe(true);
    expect(listJson.archive).toBeTruthy();
    expect(Array.isArray(listJson.files)).toBe(true);
  });

  it('exposes agent schema index and subcommand schemas (extract, prune)', () => {
    const schemaExtract = runCli('neozip', ['schema', 'extract'], { cwd: workDir });
    expect(schemaExtract.code).toBe(0);
    const parsedExtract = JSON.parse(schemaExtract.stdout) as {
      ok: boolean;
      schema: { command: string };
    };
    expect(parsedExtract.ok).toBe(true);
    expect(parsedExtract.schema.command).toBe('extract');

    const schemaIndex = runCli('neozip', ['schema'], { cwd: workDir });
    expect(schemaIndex.code).toBe(0);
    const index = JSON.parse(schemaIndex.stdout) as { ok: boolean; commands: string[] };
    expect(index.ok).toBe(true);
    for (const cmd of ['extract', 'list', 'prune', 'benchmark']) {
      expect(index.commands).toContain(cmd);
    }

    const schemaPrune = runCli('neozip', ['schema', 'prune'], { cwd: workDir });
    expect(schemaPrune.code).toBe(0);
    const pruneSchema = JSON.parse(schemaPrune.stdout) as {
      ok: boolean;
      schema: { command: string; params: Array<{ name: string }> };
    };
    expect(pruneSchema.ok).toBe(true);
    expect(pruneSchema.schema.command).toBe('prune');
    const paramNames = pruneSchema.schema.params.map((p) => p.name);
    for (const name of [
      'pdf',
      'unpack',
      'threads',
      'maxMemberMb',
      'maxInflatedMb',
      'walletKey',
      'blockchain',
      'blockchainTokenService',
      'blockchainDefault',
      'blockchainMint',
      'network',
    ]) {
      expect(paramNames).toContain(name);
    }
  });

  it('returns exit 18 JSON envelope for prune verify on missing archive', () => {
    const missingRes = runCli(
      'neozip',
      ['prune', 'verify', '--format', 'json', join(workDir, 'missing.nzip')],
      { cwd: workDir },
    );
    expect(missingRes.code).toBe(18);
    const errJson = JSON.parse(missingRes.stdout) as {
      ok: boolean;
      error: { exitCode: number };
    };
    expect(errJson.ok).toBe(false);
    expect(errJson.error.exitCode).toBe(18);
  });

  it('emits deprecation warning on legacy neounzip / neolist except with -q or --format json', () => {
    const archive = join(workDir, 'legacy-check.nzip');
    const file = join(workDir, 'b.txt');
    writeFileSync(file, 'legacy-check\n');
    expect(runCli('neozip', ['-j', '-q', archive, file], { cwd: workDir }).code).toBe(0);

    const legacyList = runCli('neolist', [archive], { cwd: workDir });
    expect(legacyList.code).toBe(0);
    expect(legacyList.stderr).toContain('deprecated');

    const quietList = runCli('neolist', ['-q', archive], { cwd: workDir });
    expect(quietList.code).toBe(0);
    expect(quietList.stderr).not.toContain('deprecated');

    const jsonList = runCli('neolist', ['--format', 'json', archive], { cwd: workDir });
    expect(jsonList.code).toBe(0);
    expect(jsonList.stderr).not.toContain('deprecated');
  });

  it('creates v3 and v1 (--no-unpack) pruned archives, validates blockchain flag combinations, verifies, extracts byte-identically, and runs benchmark prune', () => {
    const pruned = join(workDir, 'pruned.nzip');
    const createRes = runCli('neozip', ['prune', 'create', '--format', 'json', pruned, ...docxFiles], {
      cwd: workDir,
    });
    expect(createRes.code).toBe(0);
    const created = JSON.parse(createRes.stdout) as {
      ok: boolean;
      prunedItems: number;
      manifest?: { version?: number; matchMode?: number; flatePack?: unknown };
    };
    expect(created.ok).toBe(true);
    expect(created.manifest?.version).toBe(3);
    expect(Number(created.manifest?.matchMode)).toBe(4);
    expect(created.prunedItems > 0 || Boolean(created.manifest?.flatePack)).toBe(true);

    const prunedV1 = join(workDir, 'pruned-v1.nzip');
    const v1Res = runCli(
      'neozip',
      ['prune', 'create', '--format', 'json', '--no-unpack', prunedV1, ...docxFiles],
      { cwd: workDir },
    );
    expect(v1Res.code).toBe(0);
    const createdV1 = JSON.parse(v1Res.stdout) as {
      ok: boolean;
      manifest?: { version?: number; matchMode?: number };
    };
    expect(createdV1.ok).toBe(true);
    expect(createdV1.manifest?.version).toBe(1);
    expect(Number(createdV1.manifest?.matchMode)).toBe(1);

    const noPdfRes = runCli(
      'neozip',
      ['prune', 'create', '--format', 'json', '--no-pdf', join(workDir, 'pruned-nopdf.nzip'), ...docxFiles],
      { cwd: workDir },
    );
    expect(noPdfRes.code).toBe(0);

    const listRes = runCli('neozip', ['list', '--format', 'json', pruned], { cwd: workDir });
    expect(listRes.code).toBe(0);
    const prunedList = JSON.parse(listRes.stdout) as { files: Array<{ method: string }> };
    const methods = prunedList.files.map((f) => String(f.method));
    expect(methods.some((m) => m.startsWith('prune/'))).toBe(true);
    expect(
      methods.some((m) => m.startsWith('prune-item/')) || Boolean(created.manifest?.flatePack),
    ).toBe(true);

    const verifyRes = runCli('neozip', ['prune', 'verify', '--format', 'json', pruned], {
      cwd: workDir,
    });
    expect(verifyRes.code).toBe(0);
    expect((JSON.parse(verifyRes.stdout) as { ok: boolean }).ok).toBe(true);

    const extractTestRes = runCli('neozip', ['extract', '-t', '-q', pruned], { cwd: workDir });
    expect(extractTestRes.code).toBe(0);

    // Invalid blockchain flag combinations must exit 10 without writing archive
    const proofOut = join(workDir, 'proof.nzip');
    const badFlagSets: Array<[string[], string]> = [
      [['-ts', '-b'], '-ts and -b together'],
      [['-bd', '-bm'], '-bd and -bm together'],
      [['-ts', '-n', 'no-such-network'], 'unknown network with -ts'],
      [['-b', '-n', 'no-such-network'], 'unknown network with -b'],
    ];
    for (const [flags] of badFlagSets) {
      const badRes = runCli(
        'neozip',
        ['prune', 'create', '--format', 'json', proofOut, ...docxFiles, ...flags],
        { cwd: workDir },
      );
      expect(badRes.code).toBe(10);
      expect((JSON.parse(badRes.stdout) as { error: { exitCode: number } }).error.exitCode).toBe(
        10,
      );
      expect(existsSync(proofOut)).toBe(false);
    }

    const badParams = runCli(
      'neozip',
      [
        'prune',
        'create',
        '--format',
        'json',
        '--params',
        '{"blockchainTokenService":true,"blockchain":true}',
        proofOut,
        ...docxFiles,
      ],
      { cwd: workDir },
    );
    expect(badParams.code).toBe(10);

    const dryRun = runCli(
      'neozip',
      ['prune', 'create', '--format', 'json', '--dry-run', proofOut, ...docxFiles, '-b', '-n', 'base-sepolia'],
      { cwd: workDir },
    );
    expect(dryRun.code).toBe(0);
    expect(existsSync(proofOut)).toBe(false);

    // Extract and verify byte-identical reconstruction
    const restored = join(workDir, 'restored');
    const extRes = runCli('neozip', ['extract', '-q', '-d', restored, pruned], { cwd: workDir });
    expect(extRes.code).toBe(0);
    for (const doc of docxFiles) {
      const name = basename(doc);
      const got = join(restored, name);
      expect(existsSync(got)).toBe(true);
      expect(readFileSync(got).equals(readFileSync(doc))).toBe(true);
    }

    // Benchmark prune JSON envelope
    const benchFile = join(workDir, 'bench.txt');
    writeFileSync(benchFile, 'benchmark-bytes\n'.repeat(200));
    const benchRes = runCli(
      'neozip',
      ['benchmark', 'prune', '--format', 'json', '--level', '1', benchFile, docxFiles[0]],
      { cwd: workDir },
    );
    expect(benchRes.code).toBe(0);
    const bench = JSON.parse(benchRes.stdout) as {
      ok: boolean;
      command: string;
      action: string;
      pdfPruning: boolean;
      methods: Array<{ id: string }>;
      versusZstd?: { savedBytes: number };
    };
    expect(bench.ok).toBe(true);
    expect(bench.command).toBe('benchmark');
    expect(bench.action).toBe('prune');
    expect(bench.pdfPruning).toBe(true);
    expect(bench.methods.some((m) => m.id === 'prune')).toBe(true);
    expect(bench.methods.some((m) => m.id === 'zstd')).toBe(true);
    expect(typeof bench.versusZstd?.savedBytes).toBe('number');
  });
});
