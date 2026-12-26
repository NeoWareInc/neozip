import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { useTempDir } from 'neozip-test-kit';
import ZipkitNode from 'neozipkit/node';

const MINTED_AT = '2026-01-02T03:04:05.000Z';
const OWNER = '0x00000000000000000000000000000000000000AA';

// A minter that never reaches a network
vi.mock('neozip-blockchain', async (importOriginal) => ({
  ...(await importOriginal<typeof import('neozip-blockchain')>()),
  ZipkitMinter: class {
    constructor(private readonly merkleRoot: string) {}
    async processMinting() {
      return {
        walletInfo: { address: OWNER, balance: '1.0' },
        duplicateCheck: { hasExistingTokens: false, allTokens: [], userOwnedTokens: [] },
      };
    }
    async completeMinting() {
      return {
        mintingResult: { success: true, message: 'ok' },
        tokenMetadata: {
          tokenId: '9',
          network: 'Base Sepolia',
          networkChainId: 84532,
          contractAddress: '0xe4ee4f36CBAF2Bf2959740F6A0B326Acd175Ce77',
          merkleRoot: this.merkleRoot,
          transactionHash: '0xabc',
          blockNumber: 5,
          contractVersion: '2.51',
          owner: OWNER,
          mintedAt: MINTED_AT,
          mintDate: '1/2/2026',
        },
      };
    }
    destroy() {}
  },
}));

vi.mock('../../src/connection/cli-guidance', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/connection/cli-guidance')>()),
  requireConnectionReady: () => null,
}));

import { createZip } from '../../src/neozip/createZip';

describe('neozip token metadata', () => {
  const makeDir = useTempDir('neozip-token-meta-');

  it('writes META-INF/TOKEN.NZIP with an ISO mintedAt and the owner (AppNote §8.4)', async () => {
    const dir = makeDir();
    const input = join(dir, 'a.txt');
    const archive = join(dir, 'a.nzip');
    writeFileSync(input, 'token content\n');

    await createZip(archive, [input], {
      verbose: false,
      quiet: true,
      junkPaths: true,
      blockchain: true,
      nonInteractive: true,
      network: 'base-sepolia',
      walletKey: `0x${'11'.repeat(32)}`,
    } as never);

    const zip = new ZipkitNode();
    await zip.loadZipFile(archive);
    try {
      const names = zip.getDirectory().map((e) => e.filename);
      expect(names).toContain('META-INF/TOKEN.NZIP');
      expect(names).not.toContain('META-INF/NZIP.TOKEN');
      const token = await zip.extractToBuffer(zip.getZipEntry('META-INF/TOKEN.NZIP')!);
      expect(JSON.parse(token.toString('utf8'))).toMatchObject({
        tokenId: '9',
        owner: OWNER,
        blockNumber: 5,
        mintedAt: MINTED_AT,
      });
    } finally {
      await zip.closeFile();
    }
  });
});
