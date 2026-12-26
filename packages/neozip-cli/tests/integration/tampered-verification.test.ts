import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOKENIZED_METADATA, ZipkitVerifier } from 'neozip-blockchain';
import { crc32, HashCalculator, sha256, ZipEntry } from 'neozipkit';
import ZipkitNode from 'neozipkit/node';
import { fixture, useTempDir } from 'neozip-test-kit';
import {
  computeContentMerkleRootV1,
  loadZipAsBuffer,
  matchDeclaredMerkleRoot,
} from '../../src/archive/merkle';

async function buildTokenizedZip(
  outPath: string,
  files: Array<{ name: string; data: Buffer }>,
  tokenJson: Buffer,
): Promise<{ v0Root: string; v1Root: string }> {
  const zip = new ZipkitNode();
  const entries: ZipEntry[] = [];
  const chunks: Buffer[] = [];
  let offset = 0;

  const hashCalc = new HashCalculator({ enableAccumulation: true });

  for (const file of files) {
    const entry = new ZipEntry(file.name);
    entry.localHdrOffset = offset;
    entry.cmpMethod = 93; // ZSTD
    entry.uncompressedSize = file.data.length;
    entry.compressedSize = 0;

    const localHdr = entry.createLocalHdr();
    chunks.push(localHdr);
    offset += localHdr.length;

    const fileSha = sha256(file.data);
    entry.sha256 = fileSha;
    hashCalc.addHash(Buffer.from(fileSha, 'hex'));

    const compressed = await zip.compressData(entry, file.data, {
      level: 6,
      useZstd: true,
      useSHA256: false,
    });
    entry.compressedSize = compressed.length;
    localHdr.writeUInt32LE(entry.compressedSize, 18);
    if (entry.crc !== undefined) {
      localHdr.writeUInt32LE(entry.crc, 14);
    }
    chunks.push(compressed);
    offset += compressed.length;
    entries.push(entry);
  }

  // Append META-INF/TOKEN.NZIP stored uncompressed
  const metaEntry = new ZipEntry(TOKENIZED_METADATA);
  metaEntry.localHdrOffset = offset;
  metaEntry.cmpMethod = 0;
  metaEntry.uncompressedSize = tokenJson.length;
  metaEntry.compressedSize = tokenJson.length;
  metaEntry.crc = crc32(tokenJson);
  const metaHdr = metaEntry.createLocalHdr();
  metaHdr.writeUInt32LE(metaEntry.crc, 14);
  metaHdr.writeUInt32LE(metaEntry.compressedSize, 18);
  chunks.push(metaHdr, tokenJson);
  offset += metaHdr.length + tokenJson.length;
  entries.push(metaEntry);

  const cd = Buffer.concat(entries.map((e) => e.centralDirEntry()));
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  writeFileSync(outPath, Buffer.concat([...chunks, cd, eocd]));

  const loaded = loadZipAsBuffer(outPath);
  const v1Root = (await computeContentMerkleRootV1(loaded))!;
  const v0Root = hashCalc.merkleRoot()!;
  return { v0Root, v1Root };
}

describe('Tampered tokenized ZIP verification (replaces test-tampered-verification.ts)', () => {
  const makeDir = useTempDir('neozip-tampered-verify-');

  it('verifies untampered tokenized archive and detects modified file via Merkle root mismatch', async () => {
    const dir = realpathSync(makeDir());
    const refsData = readFileSync(fixture('sample/references.txt'));
    const reportData = readFileSync(fixture('sample/report.md'));

    // First compute initial roots using a placeholder sidecar, then bind TOKEN.NZIP to the real root
    const probePath = join(dir, 'probe.nzip');
    const { v0Root, v1Root } = await buildTokenizedZip(
      probePath,
      [
        { name: 'references.txt', data: refsData },
        { name: 'report.md', data: reportData },
      ],
      Buffer.from('{}', 'utf8'),
    );

    const tokenBytes = Buffer.from(
      JSON.stringify(
        {
          tokenId: '42',
          contractAddress: '0xe4ee4f36CBAF2Bf2959740F6A0B326Acd175Ce77',
          network: 'base-sepolia',
          networkChainId: 84532,
          transactionHash: `0x${'11'.repeat(32)}`,
          merkleRoot: v1Root,
          mintedAt: '2025-01-01T00:00:00.000Z',
        },
        null,
        2,
      ),
      'utf8',
    );

    const cleanPath = join(dir, 'clean.nzip');
    await buildTokenizedZip(
      cleanPath,
      [
        { name: 'references.txt', data: refsData },
        { name: 'report.md', data: reportData },
      ],
      tokenBytes,
    );

    // Build tampered archive appending "\n[TAMPERED]" to `references.txt` while keeping original TOKEN.NZIP
    const tamperedPath = join(dir, 'tampered.nzip');
    const tamperedRefs = Buffer.concat([refsData, Buffer.from('\n[TAMPERED]', 'utf8')]);
    const tamperedRoots = await buildTokenizedZip(
      tamperedPath,
      [
        { name: 'references.txt', data: tamperedRefs },
        { name: 'report.md', data: reportData },
      ],
      tokenBytes,
    );

    expect(tamperedRoots.v1Root).not.toBe(v1Root);
    expect(tamperedRoots.v0Root).not.toBe(v0Root);

    // 1. Offline CLI Merkle root matcher (`matchDeclaredMerkleRoot`)
    const cleanZip = loadZipAsBuffer(cleanPath);
    expect(await matchDeclaredMerkleRoot(cleanZip, v1Root)).toMatchObject({
      algorithm: 'v1',
      security: 'high',
    });

    const tamperedZip = loadZipAsBuffer(tamperedPath);
    expect(await matchDeclaredMerkleRoot(tamperedZip, v1Root)).toBeNull();

    // 2. ZipkitVerifier.verifyToken with offline on-chain stub
    const verifier = new ZipkitVerifier({ debug: false, skipHash: false });
    const metaResult = await verifier.extractTokenMetadata(tokenBytes);
    expect(metaResult.success).toBe(true);
    expect(metaResult.metadata).toBeDefined();

    vi.spyOn(verifier as unknown as { verifyOnChain: (...args: unknown[]) => Promise<unknown> }, 'verifyOnChain').mockResolvedValue({
      success: true,
      onChainMerkleRoot: v1Root,
      isValid: true,
      onChainTokenizationTime: 1_700_000_000,
    });

    const okVerify = await verifier.verifyToken(metaResult.metadata!, v1Root, {});
    expect(okVerify.success, `okVerify failed: ${okVerify.message}`).toBe(true);

    const badVerify = await verifier.verifyToken(metaResult.metadata!, tamperedRoots.v1Root, {});
    expect(badVerify.success).toBe(false);
    expect(badVerify.message.toLowerCase()).toContain('merkle');
    expect(badVerify.errorDetails?.errorType).toBe('MERKLE_ERROR');
  });
});
