import { readFileSync, realpathSync } from 'node:fs';
import { basename, join } from 'node:path';
import { readSidecarsFromPath } from 'neozip-blockchain/archive';
import { buildSubmitSidecar, buildTokenSidecar } from 'neozip-blockchain/sidecars';
import { createPrunedArchive } from 'neozip-prune';
import { pruneMerkleRoot, writeProofSidecars } from 'neozip-prune/blockchain';
import { computeMerkleRootV1FromContents } from 'neozipkit';
import ZipkitNode from 'neozipkit/node';
import { fixture, useTempDir } from 'neozip-test-kit';
import { computeContentMerkleRootV1, matchDeclaredMerkleRoot } from '../../src/archive/merkle';
import { isPrunedArchive, verifyPrunedProofs } from '../../src/prune/proofs';

describe('Pruned archive Merkle roots and proof sidecars (replaces test-prune-proofs.ts)', () => {
  const makeDir = useTempDir('neozip-prune-proofs-');

  it('computes identical v1 Merkle root for pruned vs standard archives and validates submit/token sidecars', async () => {
    const dir = realpathSync(makeDir());
    const files = [
      fixture('office/cli-variants/Ch_2025-001.docx'),
      fixture('office/cli-variants/Ch_2025-002.docx'),
      fixture('office/cli-variants/Ch_2025-003.docx'),
    ];

    const archive = join(dir, 'pruned.nzip');
    await createPrunedArchive(archive, files);
    expect(isPrunedArchive(archive)).toBe(true);

    const expected = computeMerkleRootV1FromContents(
      files.map((f) => ({ path: basename(f), content: readFileSync(f) })),
    );

    const zip = new ZipkitNode();
    await zip.loadZipFile(archive);
    const root = await computeContentMerkleRootV1(zip, archive);
    expect((await matchDeclaredMerkleRoot(zip, expected!, archive))?.algorithm).toBe('v1');
    expect(await matchDeclaredMerkleRoot(zip, 'ab'.repeat(32), archive)).toBeNull();
    await zip.closeFile();
    expect(root).toBe(expected);

    expect((await verifyPrunedProofs(archive)).status).toBe('none');

    // Attach TS-SUBMIT sidecar bound to root -> verifies as pending
    writeProofSidecars(archive, {
      add: [
        buildSubmitSidecar({
          digest: root!,
          status: 'pending',
          network: 'base-sepolia',
          chainId: 84532,
        }),
      ],
    });
    const verified = await verifyPrunedProofs(archive);
    expect(verified.status).toBe('pending');
    expect(verified.merkle.match).toBe(true);

    // Attach TOKEN.NZIP sidecar -> replaces TS-SUBMIT and verifies offline as token-unverified
    writeProofSidecars(archive, {
      add: [
        buildTokenSidecar({
          tokenId: '1',
          contractAddress: '0x0000000000000000000000000000000000000001',
          network: 'base-sepolia',
          networkChainId: 84532,
          transactionHash: '',
          merkleRoot: root!,
          mintedAt: '2025-01-01T00:00:00.000Z',
        }),
      ],
    });
    const tokenized = await verifyPrunedProofs(archive);
    expect(tokenized.kind).toBe('token');
    expect(tokenized.status).toBe('token-unverified');
    expect(tokenized.merkle.match).toBe(true);
    expect(readSidecarsFromPath(archive).submit).toBeUndefined();

    // Foreign token sidecar on different content -> merkle-mismatch (AppNote §8.6)
    const other = join(dir, 'other.nzip');
    await createPrunedArchive(other, files.slice(0, 2), { sha256: true, merkle: true });
    const otherRoot = (await pruneMerkleRoot(other)).root;
    expect(otherRoot).not.toBe(root);

    writeProofSidecars(other, {
      add: [buildTokenSidecar({ tokenId: '1', merkleRoot: root!, network: 'base-sepolia' })],
    });
    const mismatch = await verifyPrunedProofs(other);
    expect(mismatch.status).toBe('merkle-mismatch');
    expect(mismatch.merkle.match).toBe(false);
  });
});
