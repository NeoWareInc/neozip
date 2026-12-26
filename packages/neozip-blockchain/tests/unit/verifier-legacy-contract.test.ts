import { CONTRACT_CONFIGS, LEGACY_BASE_MAINNET_NFT_V210 } from '../../src/core/contracts';
import { ZipkitVerifier } from '../../src/core/ZipkitVerifier';

describe('tokens on the earlier Base Mainnet contract', () => {
  const root = 'ab'.repeat(32);

  it.each([
    [LEGACY_BASE_MAINNET_NFT_V210, '2.10'],
    [CONTRACT_CONFIGS[8453].address, '2.51'],
  ])('reads %s with the v%s interface', async (contractAddress, version) => {
    const verifier = new ZipkitVerifier({});
    const onChain = vi.spyOn(verifier, 'verifyOnChain').mockResolvedValue({ success: false, error: 'stub' });

    await verifier.verifyToken(
      {
        tokenId: '1',
        network: 'Base Mainnet',
        networkChainId: 8453,
        contractAddress,
        contractVersion: version,
        merkleRoot: root,
        transactionHash: '',
      },
      root,
    );

    expect(onChain).toHaveBeenCalledTimes(1);
    expect(onChain.mock.calls[0][1]).toBe(contractAddress);
    expect(onChain.mock.calls[0][2].version).toBe(version);
  });
});
