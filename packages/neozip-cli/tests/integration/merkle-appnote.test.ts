import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  computeArchiveMerkleRoot,
  contentDigest,
  leafHashV1,
  matchMerkleRoot,
} from 'neozipkit';
import { useTempDir } from 'neozip-test-kit';
import {
  computeContentMerkleRootV1,
  loadZipAsBuffer,
  matchDeclaredMerkleRoot,
} from '../../src/archive/merkle';
import { createZip } from '../../src/neozip/createZip';
import type { ZipOptions } from '../../src/neozip/types';

describe('Offline APPNOTE §6 Merkle v1/v0 helpers (replaces test-merkle-appnote.ts)', () => {
  const makeDir = useTempDir('neozip-merkle-appnote-');

  it('distinguishes v1 and v0 roots and prefers v1 high-security matches over v0 legacy matches', () => {
    const a = Buffer.from('hello merkle v1\n', 'utf8');
    const b = Buffer.from('second file\n', 'utf8');
    const entries = [
      { path: 'b.txt', content: b, contentSha256: contentDigest(b).toString('hex') },
      { path: 'a.txt', content: a, contentSha256: contentDigest(a).toString('hex') },
    ];

    const v1 = computeArchiveMerkleRoot(entries, 'v1');
    const v0 = computeArchiveMerkleRoot(entries, 'v0');
    expect(v1).toBeTruthy();
    expect(v0).toBeTruthy();
    expect(v1).not.toBe(v0);
    expect(leafHashV1(a).toString('hex')).not.toBe(contentDigest(a).toString('hex'));

    const m1 = matchMerkleRoot(entries, v1!);
    expect(m1).toMatchObject({ security: 'high', algorithm: 'v1' });

    const m0 = matchMerkleRoot(entries, v0!);
    expect(m0).toMatchObject({ security: 'legacy', algorithm: 'v0' });
  });

  it('recomputes consistent v1 root from a createZip archive and rejects bogus roots', async () => {
    const dir = realpathSync(makeDir());
    const aPath = join(dir, 'a.txt');
    const bPath = join(dir, 'b.txt');
    const archivePath = join(dir, 'content.nzip');
    writeFileSync(aPath, 'hello merkle v1\n');
    writeFileSync(bPath, 'second file\n');

    const opts: ZipOptions = {
      level: 6,
      compression: 'deflate',
      recurse: false,
      junkPaths: true,
      quiet: true,
      verbose: false,
      blockchain: false,
      blockchainDefault: false,
      blockchainMint: false,
      blockchainTokenService: false,
      encrypt: false,
      update: false,
      freshen: false,
      move: false,
      testIntegrity: false,
      preservePerms: false,
      symlinks: false,
      hardLinks: false,
      oldTimestamp: false,
      stdinFilenames: false,
      interactiveComments: false,
    };

    await createZip(archivePath, [aPath, bPath], opts);

    const expectedV1 = computeArchiveMerkleRoot(
      [
        { path: 'a.txt', content: readFileSync(aPath) },
        { path: 'b.txt', content: readFileSync(bPath) },
      ],
      'v1',
    );

    const zip = loadZipAsBuffer(archivePath);
    const archiveV1 = await computeContentMerkleRootV1(zip);
    expect(archiveV1).toBe(expectedV1);

    const selfMatch = await matchDeclaredMerkleRoot(zip, archiveV1!);
    expect(selfMatch).not.toBeNull();
    expect(selfMatch!.algorithm).toBe('v1');

    const bogus = await matchDeclaredMerkleRoot(zip, '00'.repeat(32));
    expect(bogus).toBeNull();
  });
});
