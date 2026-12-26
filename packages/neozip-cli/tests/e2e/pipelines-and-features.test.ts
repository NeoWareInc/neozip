import { createHash } from 'node:crypto';
import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { buildZip, fixture, runCli, useTempDir } from 'neozip-test-kit';
import { expectArchiveCreated, setupSuiteIsolation } from './_helpers';

describe('Inline shell pipelines, encryption, Info-ZIP decrypt, and upgrade/pre-verify', () => {
  setupSuiteIsolation();
  const makeDir = useTempDir('neozip-pipelines-');

  describe('Symbolic links pipeline (replaces test:symlinks)', () => {
    it('stores symlinks with -y and recreates real symlinks on neounzip -y', (ctx) => {
      const dir = realpathSync(makeDir());
      const srcDir = join(dir, 'src');
      const extractDir = join(dir, 'extracted');
      mkdirSync(srcDir, { recursive: true });
      mkdirSync(extractDir, { recursive: true });

      const targetFile = join(srcDir, 'original.txt');
      writeFileSync(targetFile, 'Hello World from symlink target\n');

      const relLink = join(srcDir, 'symlink.txt');
      const absLink = join(srcDir, 'abs-symlink.txt');
      try {
        symlinkSync('original.txt', relLink);
        symlinkSync(targetFile, absLink);
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === 'EPERM' || code === 'ENOSYS') {
          ctx.skip(`Platform disallowed symlink creation (${code})`);
          return;
        }
        throw err;
      }

      const archive = join(dir, 'symlinks.nzip');
      const created = runCli('neozip', ['-y', '-j', archive, targetFile, relLink, absLink], {
        cwd: dir,
      });
      expect(created.code).toBe(0);
      expectArchiveCreated(archive);

      const listed = runCli('neolist', [archive], { cwd: dir });
      expect(listed.code).toBe(0);
      expect(listed.stdout).toContain('original.txt');
      expect(listed.stdout).toContain('symlink.txt');

      const extracted = runCli('neounzip', ['-y', archive, extractDir], { cwd: dir });
      expect(extracted.code).toBe(0);

      const extractedRelLink = join(extractDir, 'symlink.txt');
      const extractedAbsLink = join(extractDir, 'abs-symlink.txt');
      expect(lstatSync(extractedRelLink).isSymbolicLink()).toBe(true);
      expect(readlinkSync(extractedRelLink)).toBe('original.txt');
      expect(readFileSync(extractedRelLink, 'utf8')).toBe('Hello World from symlink target\n');
      expect(lstatSync(extractedAbsLink).isSymbolicLink()).toBe(true);
    });
  });

  describe('Hard links pipeline (replaces test:hardlinks)', () => {
    it('detects hard links with -H and recreates shared-inode hard links on neounzip -H', (ctx) => {
      const dir = realpathSync(makeDir());
      const srcDir = join(dir, 'src');
      const extractWithH = join(dir, 'extracted-with-h');
      const extractWithoutH = join(dir, 'extracted-without-h');
      mkdirSync(srcDir, { recursive: true });
      mkdirSync(extractWithH, { recursive: true });
      mkdirSync(extractWithoutH, { recursive: true });

      const orig = join(srcDir, 'original.txt');
      const hard = join(srcDir, 'hardlink.txt');
      writeFileSync(orig, 'Hard link shared content\n');
      try {
        linkSync(orig, hard);
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === 'EPERM' || code === 'ENOSYS' || code === 'EXDEV') {
          ctx.skip(`Filesystem disallowed hard link creation (${code})`);
          return;
        }
        throw err;
      }
      expect(statSync(orig).ino).toBe(statSync(hard).ino);

      const archive = join(dir, 'hardlinks.nzip');
      const created = runCli('neozip', ['-H', '-j', archive, orig, hard], { cwd: dir });
      expect(created.code).toBe(0);
      expectArchiveCreated(archive);

      const listed = runCli('neolist', [archive], { cwd: dir });
      expect(listed.code).toBe(0);
      expect(listed.stdout).toContain('original.txt');
      expect(listed.stdout).toContain('hardlink.txt');

      const extH = runCli('neounzip', ['-H', archive, extractWithH], { cwd: dir });
      expect(extH.code).toBe(0);
      const outOrigH = join(extractWithH, 'original.txt');
      const outHardH = join(extractWithH, 'hardlink.txt');
      expect(statSync(outOrigH).ino).toBe(statSync(outHardH).ino);
      expect(statSync(outOrigH).nlink).toBeGreaterThanOrEqual(2);
      expect(readFileSync(outHardH, 'utf8')).toBe('Hard link shared content\n');

      const extPlain = runCli('neounzip', [archive, extractWithoutH], { cwd: dir });
      expect(extPlain.code).toBe(0);
      expect(readFileSync(join(extractWithoutH, 'original.txt'), 'utf8')).toBe(
        'Hard link shared content\n',
      );
      expect(readFileSync(join(extractWithoutH, 'hardlink.txt'), 'utf8')).toBe(
        'Hard link shared content\n',
      );
    });
  });

  describe('Stdin filename list pipeline (replaces test:stdin)', () => {
    it('reads file paths from stdin with -@, lists them, and extracts intact bytes', () => {
      const dir = realpathSync(makeDir());
      const archive = join(dir, 'stdin-test.nzip');
      const extractDir = join(dir, 'extracted');
      mkdirSync(extractDir, { recursive: true });

      const f1 = fixture('small/test-sm/file-sm.txt');
      const f2 = fixture('small/test-sm/file-sm2.txt');
      const created = runCli('neozip', ['-@', '-j', archive], {
        cwd: dir,
        input: `${f1}\n${f2}\n`,
      });
      expect(created.code).toBe(0);
      expectArchiveCreated(archive);

      const listed = runCli('neolist', [archive], { cwd: dir });
      expect(listed.code).toBe(0);
      expect(listed.stdout).toContain('file-sm.txt');
      expect(listed.stdout).toContain('file-sm2.txt');

      const extracted = runCli('neounzip', [archive, extractDir], { cwd: dir });
      expect(extracted.code).toBe(0);
      expect(readFileSync(join(extractDir, 'file-sm.txt')).equals(readFileSync(f1))).toBe(true);
      expect(readFileSync(join(extractDir, 'file-sm2.txt')).equals(readFileSync(f2))).toBe(true);
    });
  });

  describe('Encryption round-trips (replaces test:encryption, test:encryption-aes)', () => {
    it('encrypts and decrypts sample files with AES-256 (-e / --aes256 -P pass123)', () => {
      const dir = realpathSync(makeDir());
      const archive = join(dir, 'encrypted-aes.nzip');
      const extractDir = join(dir, 'extracted-aes');
      mkdirSync(extractDir, { recursive: true });

      const inputs = [
        fixture('sample/references.txt'),
        fixture('sample/report.md'),
        fixture('sample/compress.c'),
      ];

      const created = runCli('neozip', ['--aes256', '-P', 'pass123', '-j', archive, ...inputs], {
        cwd: dir,
      });
      expect(created.code).toBe(0);
      expectArchiveCreated(archive);

      const listed = runCli('neolist', [archive], { cwd: dir });
      expect(listed.code).toBe(0);
      expect(listed.stdout).toContain('references.txt');
      expect(listed.stdout).toContain('report.md');

      const wrongTest = runCli('neounzip', ['-t', '-P', 'wrongpass', archive], { cwd: dir });
      expect(wrongTest.code).not.toBe(0);

      const extracted = runCli('neounzip', ['-P', 'pass123', archive, extractDir], { cwd: dir });
      expect(extracted.code).toBe(0);
      for (const name of ['references.txt', 'report.md', 'compress.c']) {
        expect(
          readFileSync(join(extractDir, name)).equals(readFileSync(fixture(`sample/${name}`))),
        ).toBe(true);
      }
    });

    it('encrypts and decrypts sample and small/test-sm files with PKZIP/ZipCrypto (--pkzip -P pass123)', () => {
      const dir = realpathSync(makeDir());
      const archive = join(dir, 'encrypted-pkzip.nzip');
      const extractDir = join(dir, 'extracted-pkzip');
      mkdirSync(extractDir, { recursive: true });

      const inputs = [
        fixture('sample/references.txt'),
        fixture('small/test-sm/file-sm.txt'),
        fixture('small/test-sm/file-sm2.txt'),
      ];

      const created = runCli('neozip', ['--pkzip', '-P', 'pass123', '-j', archive, ...inputs], {
        cwd: dir,
      });
      expect(created.code).toBe(0);
      expectArchiveCreated(archive);

      const listed = runCli('neolist', [archive], { cwd: dir });
      expect(listed.code).toBe(0);
      expect(listed.stdout).toContain('file-sm.txt');

      const wrongTest = runCli('neounzip', ['-t', '-P', 'wrongpass', archive], { cwd: dir });
      expect(wrongTest.code).not.toBe(0);

      const extracted = runCli('neounzip', ['-P', 'pass123', archive, extractDir], { cwd: dir });
      expect(extracted.code).toBe(0);
      expect(
        readFileSync(join(extractDir, 'references.txt')).equals(readFileSync(fixture('sample/references.txt'))),
      ).toBe(true);
      expect(
        readFileSync(join(extractDir, 'file-sm.txt')).equals(
          readFileSync(fixture('small/test-sm/file-sm.txt')),
        ),
      ).toBe(true);
    });
  });

  describe('Info-ZIP interop decryption & ZIP64 (replaces test-infozip-decrypt.ts)', () => {
    const encryptedFixtures = [
      { rel: 'zip-interop/sample-encrypted.zip', expectedFile: 'references.txt' },
      { rel: 'zip-interop/sample-encrypted-stored.zip', expectedFile: 'references.txt' },
      { rel: 'zip-interop/sample-encrypted-aes.zip', expectedFile: 'references.txt' },
      { rel: 'zip-interop/encrypted-sm.zip', expectedFile: 'file-sm.txt' },
    ] as const;

    for (const item of encryptedFixtures) {
      it(`tests & extracts ${item.rel} in streaming file mode with -P pass123`, () => {
        const dir = realpathSync(makeDir());
        const tested = runCli('neounzip', ['-t', '-P', 'pass123', fixture(item.rel)], { cwd: dir });
        expect(tested.code).toBe(0);

        const res = runCli('neounzip', ['-o', '-j', '-P', 'pass123', fixture(item.rel), dir], {
          cwd: dir,
        });
        expect(res.code).toBe(0);
        expect(existsSync(join(dir, item.expectedFile))).toBe(true);
        expect(statSync(join(dir, item.expectedFile)).size).toBeGreaterThan(0);
      });

      it(`tests & extracts ${item.rel} in --in-memory mode with -P pass123`, () => {
        const dir = realpathSync(makeDir());
        const tested = runCli(
          'neounzip',
          ['--in-memory', '-t', '-P', 'pass123', fixture(item.rel)],
          { cwd: dir },
        );
        expect(tested.code).toBe(0);

        const res = runCli(
          'neounzip',
          ['--in-memory', '-o', '-j', '-P', 'pass123', fixture(item.rel), dir],
          { cwd: dir },
        );
        expect(res.code).toBe(0);
        expect(existsSync(join(dir, item.expectedFile))).toBe(true);
        expect(statSync(join(dir, item.expectedFile)).size).toBeGreaterThan(0);
      });
    }

    it('rejects wrong password on Info-ZIP encrypted archive in both modes (-t and extract)', () => {
      const dir = realpathSync(makeDir());
      const streamTest = runCli(
        'neounzip',
        ['-t', '--password', 'wrongpass', fixture('zip-interop/sample-encrypted.zip')],
        { cwd: dir },
      );
      expect(streamTest.code).not.toBe(0);
      expect(streamTest.output.toLowerCase()).toMatch(/failed|errors detected|password/);

      const memTest = runCli(
        'neounzip',
        [
          '--in-memory',
          '-t',
          '--password',
          'wrongpass',
          fixture('zip-interop/sample-encrypted.zip'),
        ],
        { cwd: dir },
      );
      expect(memTest.code).not.toBe(0);
      expect(memTest.output.toLowerCase()).toMatch(/failed|errors detected|password/);
    });

    it('lists and tests Info-ZIP unencrypted & ZIP64 archives', () => {
      const dir = realpathSync(makeDir());
      const plainTest = runCli('neounzip', ['-t', fixture('zip-interop/infozip-test.zip')], {
        cwd: dir,
      });
      expect(plainTest.code).toBe(0);

      const zip64List = runCli('neolist', [fixture('zip-interop/sample-zip64.zip')], { cwd: dir });
      expect(zip64List.code).toBe(0);
      expect(zip64List.stdout).toContain('references.txt');
    });
  });

  describe('Upgrade ZIP and pre-verify (replaces test:upgrade-zip & test:pre-verify)', () => {
    it('fails --upgrade --non-interactive with exit 26 when wallet is unconfigured', () => {
      const dir = realpathSync(makeDir());
      const srcZip = join(dir, 'upgrade-src.zip');
      const created = runCli('neozip', ['-j', '-q', srcZip, fixture('small/test-sm/file-sm.txt')], {
        cwd: dir,
      });
      expect(created.code).toBe(0);

      const upgraded = runCli('neozip', ['--upgrade', '--non-interactive', srcZip], { cwd: dir });
      expect(upgraded.code).toBe(26);
      expect(upgraded.stderr).toContain('Wallet private key is required for blockchain operations');
      expect(upgraded.stderr).toContain('neozip connect');
      expect(existsSync(join(dir, 'upgrade-src-tokenized.zip'))).toBe(false);
    });

    it('upgrades archive with SHA-256 hashes when confirmed without wallet, then pre-verifies (-T) and extracts', () => {
      const dir = realpathSync(makeDir());
      const srcZip = join(dir, 'upgrade-src.zip');
      const upgradedZip = join(dir, 'upgrade-src-tokenized.zip');
      const extractDir = join(dir, 'pre-verified-out');
      mkdirSync(extractDir, { recursive: true });

      expect(
        runCli('neozip', ['-j', '-q', srcZip, fixture('small/test-sm/file-sm.txt')], { cwd: dir })
          .code,
      ).toBe(0);

      const upgraded = runCli('neozip', ['--upgrade', srcZip], {
        cwd: dir,
        input: 'y\n',
      });
      expect(upgraded.code).toBe(0);
      expectArchiveCreated(upgradedZip);

      const listed = runCli('neozip', ['list', upgradedZip], { cwd: dir });
      expect(listed.code).toBe(0);
      expect(listed.stdout).toContain('file-sm.txt');

      const tested = runCli('neozip', ['extract', '-t', upgradedZip], { cwd: dir });
      expect(tested.code).toBe(0);
      expect(tested.stdout).toContain('No errors detected');

      const preVerified = runCli('neozip', ['extract', '-T', '-o', upgradedZip, extractDir], {
        cwd: dir,
      });
      expect(preVerified.code).toBe(0);
      expect(preVerified.stdout).toContain('Integrity verification passed');
      expect(
        readFileSync(join(extractDir, 'file-sm.txt')).equals(
          readFileSync(fixture('small/test-sm/file-sm.txt')),
        ),
      ).toBe(true);
    });

    it('rejects corrupted archive during --pre-verify (-T) before extracting corrupted data', () => {
      const dir = realpathSync(makeDir());
      const extractDir = join(dir, 'bad-extract');
      mkdirSync(extractDir, { recursive: true });

      const res = runCli(
        'neozip',
        ['extract', '-T', fixture('zip-interop/sample-bad.zip'), extractDir],
        { cwd: dir },
      );
      expect(res.code).not.toBe(0);
    });
  });

  describe('Deprecated zipstamp timestamp message in neounzip -t', () => {
    it('prints clear deprecation notice for legacy zipstamp* serverUrl without network crash', () => {
      const dir = realpathSync(makeDir());
      const zipPath = join(dir, 'legacy-zipstamp.zip');
      const built = buildZip([
        { name: 'hello.txt', data: Buffer.from('hello\n', 'utf8') },
        {
          name: 'META-INF/TIMESTAMP.NZIP',
          data: Buffer.from(
            JSON.stringify(
              {
                digest: createHash('sha256').update('\0hello\n').digest('hex'), // v1 root of hello.txt
                merkleRoot: `0x${'ab'.repeat(32)}`,
                status: 'pending',
                batchId: 'test-batch',
                chainId: 84532,
                network: 'base-sepolia',
                serverUrl: 'https://zipstamp-dev.neozip.io',
                createdAt: '2025-01-01T00:00:00.000Z',
              },
              null,
              2,
            ),
            'utf8',
          ),
        },
      ]);
      writeFileSync(zipPath, built.data);

      const res = runCli('neounzip', ['-t', zipPath], { cwd: dir });
      expect(res.code).toBe(0);
      expect(res.output.toLowerCase()).toContain('no longer supported');
      expect(res.output).toContain('DEPRECATED');
      expect(res.output).toContain('https://zipstamp-dev.neozip.io');
    });
  });
});
