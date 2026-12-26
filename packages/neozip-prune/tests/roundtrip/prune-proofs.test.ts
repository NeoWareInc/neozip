import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { tmpdir } from 'os';
import { basename, join } from 'path';
import { computeMerkleRootV1FromContents } from 'neozipkit';
import * as archiveModule from 'neozip-blockchain/archive';
import * as tokenServiceModule from 'neozip-blockchain/token-service';
import {
  buildSubmitSidecar,
  buildTimestampSidecar,
  buildTokenSidecar,
} from 'neozip-blockchain/sidecars';
import { ZipReaderNode } from 'neozipkit/node';
import { fixture } from 'neozip-test-kit';
import type { Mock } from 'vitest';
import { createPrunedArchive, verifyPrunedArchive } from '../../src';
import {
  appendStoredEntry,
  mintPrunedArchive,
  mintPrunedTimestampProof,
  pruneMerkleRoot,
  stampPrunedArchive,
  upgradePrunedTimestamp,
  verifyPrunedProofs,
  writeProofSidecars,
} from '../../src/blockchain';

vi.mock('neozip-blockchain/archive', async () => ({
  ...(await vi.importActual<object>('neozip-blockchain/archive')),
  stampArchive: vi.fn(),
  mintDirect: vi.fn(),
  mintTimestampProof: vi.fn(),
}));
vi.mock('neozip-blockchain/token-service', async () => ({
  ...(await vi.importActual<object>('neozip-blockchain/token-service')),
  verifyDigest: vi.fn(),
  pollForConfirmation: vi.fn(),
}));

const archiveFlows = archiveModule as unknown as {
  stampArchive: Mock;
  mintDirect: Mock;
  mintTimestampProof: Mock;
};
const tokenService = tokenServiceModule as unknown as {
  verifyDigest: Mock;
  pollForConfirmation: Mock;
};

// src/blockchain/proofs.ts loads neozip-blockchain with require() at call time, which
// vi.mock does not intercept, so the mocked modules are also placed in the require cache.
const nodeRequire = createRequire(__filename);
const cachedModules = new Map<string, NodeJS.Module | undefined>();
beforeAll(() => {
  for (const [id, exports] of [
    ['neozip-blockchain/archive', archiveModule],
    ['neozip-blockchain/token-service', tokenServiceModule],
  ] as const) {
    const path = nodeRequire.resolve(id);
    cachedModules.set(path, nodeRequire.cache[path]);
    nodeRequire.cache[path] = { id: path, filename: path, loaded: true, exports } as NodeJS.Module;
  }
});
afterAll(() => {
  for (const [path, mod] of cachedModules) {
    if (mod) nodeRequire.cache[path] = mod;
    else delete nodeRequire.cache[path];
  }
});

const OFFICE = fixture('office');
const DOCX = readdirSync(OFFICE)
  .filter((f) => f.endsWith('.docx'))
  .sort()
  .map((f) => join(OFFICE, f));
const ROOT = computeMerkleRootV1FromContents(
  DOCX.map((p) => ({ path: basename(p), content: readFileSync(p) }))
)!;

function names(file: string): string[] {
  const reader = ZipReaderNode.open(file);
  try {
    return reader.entries().map((e) => e.name);
  } finally {
    reader.close();
  }
}

function submitMeta(digest: string) {
  return {
    digest,
    status: 'pending',
    network: 'base-sepolia',
    chainId: 84532,
    batchId: 'batch-1',
    serverUrl: 'https://token.example',
    submittedAt: '2026-11-29T00:00:00.000Z',
  };
}

describe('pruned archive proofs (neozip-blockchain mocked)', () => {
  let dir: string;
  let archive: string;

  beforeEach(async () => {
    vi.resetAllMocks();
    dir = mkdtempSync(join(tmpdir(), 'nzd-proofs-'));
    archive = join(dir, 'laws.nzip');
    await createPrunedArchive(archive, DOCX, { sha256: true });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test('stamp passes the rebuilt-content root with write:false and appends TS-SUBMIT', async () => {
    archiveFlows.stampArchive.mockImplementation(async (_p: string, o: { merkleRoot: string }) => ({
      merkleRoot: o.merkleRoot,
      sidecar: {
        ...buildSubmitSidecar(submitMeta(o.merkleRoot)),
        metadata: submitMeta(o.merkleRoot),
      },
      written: false,
    }));

    const res = await stampPrunedArchive(archive, { email: 'a@example.com' });

    expect(res.merkleRoot).toBe(ROOT);
    expect(res.written).toBe(true);
    const [, opts] = archiveFlows.stampArchive.mock.calls[0];
    expect(opts).toMatchObject({ email: 'a@example.com', merkleRoot: ROOT, write: false });
    expect(names(archive).at(-1)).toBe('META-INF/TS-SUBMIT.NZIP');
    expect((await pruneMerkleRoot(archive)).root).toBe(ROOT);
    expect((await verifyPrunedArchive(archive)).ok).toBe(true);
  });

  test('stamp with write:false leaves the archive alone', async () => {
    const before = readFileSync(archive);
    archiveFlows.stampArchive.mockImplementation(async (_p: string, o: { merkleRoot: string }) => ({
      merkleRoot: o.merkleRoot,
      sidecar: buildSubmitSidecar(submitMeta(o.merkleRoot)),
      written: false,
    }));
    const res = await stampPrunedArchive(archive, { email: 'a@example.com', write: false });
    expect(res.written).toBe(false);
    expect(readFileSync(archive).equals(before)).toBe(true);
  });

  test('stamp refuses an archive that already has a proof for this root unless forced', async () => {
    archiveFlows.mintDirect.mockResolvedValue({
      merkleRoot: ROOT,
      sidecar: buildTokenSidecar({ merkleRoot: ROOT, tokenId: '1' }),
      written: false,
    });
    await mintPrunedArchive(archive, { walletPrivateKey: '0x1', network: 'base-sepolia' });
    expect(names(archive).at(-1)).toBe('META-INF/TOKEN.NZIP');

    await expect(stampPrunedArchive(archive, { email: 'a@example.com' })).rejects.toThrow(
      /already has/
    );
    expect(archiveFlows.stampArchive).not.toHaveBeenCalled();

    archiveFlows.stampArchive.mockResolvedValue({
      merkleRoot: ROOT,
      sidecar: buildSubmitSidecar(submitMeta(ROOT)),
      written: false,
    });
    await stampPrunedArchive(archive, { email: 'a@example.com', force: true });
    expect(names(archive).filter((n) => n.startsWith('META-INF/') && !n.includes('PRUNE'))).toEqual(
      ['META-INF/TS-SUBMIT.NZIP']
    );
  });

  test('upgrade replaces TS-SUBMIT with TIMESTAMP, and mint adds TOKEN beside it', async () => {
    archiveFlows.stampArchive.mockResolvedValue({
      merkleRoot: ROOT,
      sidecar: buildSubmitSidecar(submitMeta(ROOT)),
      written: false,
    });
    await stampPrunedArchive(archive, { email: 'a@example.com' });

    tokenService.verifyDigest.mockResolvedValue({
      verified: true,
      merkleProof: ['0xabc'],
      merkleRoot: ROOT,
      transactionHash: '0xdead',
      blockNumber: 12,
    });
    const upgraded = await upgradePrunedTimestamp(archive);
    expect(upgraded.status).toBe('confirmed');
    expect(tokenService.verifyDigest).toHaveBeenCalledWith(ROOT, 84532, 'batch-1', undefined, {
      serverUrl: 'https://token.example',
      debug: undefined,
    });
    expect(names(archive).slice(-2)).toEqual(['META-INF/PRUNE.NZIP', 'META-INF/TIMESTAMP.NZIP']);

    archiveFlows.mintTimestampProof.mockResolvedValue({
      merkleRoot: ROOT,
      sidecar: buildTokenSidecar({ merkleRoot: ROOT, tokenId: '9' }),
      written: false,
    });
    await mintPrunedTimestampProof(archive, { walletPrivateKey: '0x1' });
    expect(archiveFlows.mintTimestampProof.mock.calls[0][1]).toMatchObject({
      merkleRoot: ROOT,
      write: false,
    });
    expect(names(archive).slice(-2)).toEqual(['META-INF/TIMESTAMP.NZIP', 'META-INF/TOKEN.NZIP']);

    expect((await upgradePrunedTimestamp(archive)).status).toBe('already-confirmed');
    expect((await pruneMerkleRoot(archive)).root).toBe(ROOT);
    expect((await verifyPrunedArchive(archive)).ok).toBe(true);
  });

  test('upgrade stays pending when the batch is not confirmed, and rejects changed content', async () => {
    archiveFlows.stampArchive.mockResolvedValue({
      merkleRoot: ROOT,
      sidecar: buildSubmitSidecar(submitMeta(ROOT)),
      written: false,
    });
    await stampPrunedArchive(archive, { email: 'a@example.com' });
    const before = readFileSync(archive);

    tokenService.verifyDigest.mockResolvedValue({ verified: false });
    expect((await upgradePrunedTimestamp(archive)).status).toBe('pending');
    expect(readFileSync(archive).equals(before)).toBe(true);

    const other = join(dir, 'other.nzip');
    await createPrunedArchive(other, DOCX.slice(0, 2), { sha256: true });
    writeProofSidecars(other, { add: [buildSubmitSidecar(submitMeta(ROOT))] });
    await expect(upgradePrunedTimestamp(other)).rejects.toThrow(
      /does not match the archive content/
    );
  });

  test('upgrade drops a leftover TS-SUBMIT when the timestamp is already confirmed', async () => {
    writeProofSidecars(archive, {
      add: [buildTimestampSidecar({ ...submitMeta(ROOT), status: 'confirmed' })],
    });
    appendStoredEntry(
      archive,
      'META-INF/TS-SUBMIT.NZIP',
      buildSubmitSidecar(submitMeta(ROOT)).bytes
    );
    expect(names(archive).at(-1)).toBe('META-INF/TS-SUBMIT.NZIP');

    expect((await upgradePrunedTimestamp(archive)).status).toBe('already-confirmed');
    expect(names(archive)).not.toContain('META-INF/TS-SUBMIT.NZIP');
    expect(names(archive)).toContain('META-INF/TIMESTAMP.NZIP');
    expect(tokenService.verifyDigest).not.toHaveBeenCalled();
  });

  test('verify reports none without rebuilding, pending when bound, mismatch and integrity errors', async () => {
    expect((await verifyPrunedProofs(archive)).status).toBe('none');

    writeProofSidecars(archive, { add: [buildSubmitSidecar(submitMeta(ROOT))] });
    const bound = await verifyPrunedProofs(archive);
    expect(bound.status).toBe('pending');
    expect(bound.merkle).toMatchObject({ match: true, root: ROOT });

    writeProofSidecars(archive, { add: [buildSubmitSidecar(submitMeta('ab'.repeat(32)))] });
    expect((await verifyPrunedProofs(archive)).status).toBe('merkle-mismatch');

    const bytes = readFileSync(archive);
    const reader = ZipReaderNode.open(archive);
    const first = reader.entries().find((e) => e.name.endsWith('.docx'))!;
    reader.close();
    const at = bytes.indexOf(Buffer.from(first.name)) + first.name.length + 80;
    bytes[at] ^= 0xff;
    writeFileSync(archive, bytes);
    const damaged = await verifyPrunedProofs(archive);
    expect(['integrity-error', 'merkle-mismatch']).toContain(damaged.status);
  });
});
