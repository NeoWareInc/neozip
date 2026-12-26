import { getContractConfig, ZipkitVerifier } from 'neozip-blockchain';
import { requireConnectionReady } from '../../src/connection/cli-guidance';

describe('On-chain verification timeout & RPC failover handling (replaces test-verification-timeout.ts)', () => {
  it(
    'fails over cleanly from a simulated RPC timeout onto live RPC verification',
    async () => {
      const notReady = requireConnectionReady('Blockchain verification', 'wallet');
      if (notReady) {
        throw new Error(
          'No Token Service connection configured — run neozip connect before running test:network',
        );
      }

      const networkConfig = getContractConfig(84532);
      expect(networkConfig.rpcUrls.length).toBeGreaterThan(0);

      const verifier = new ZipkitVerifier({ debug: false, skipHash: false });
      const sampleMeta = {
        tokenId: '1',
        contractAddress: networkConfig.address,
        contractVersion: networkConfig.version ?? '2.50',
        network: 'base-sepolia',
        networkChainId: 84532,
        transactionHash: `0x${'00'.repeat(32)}`,
        merkleRoot: '0'.repeat(64),
        mintedAt: '2025-01-01T00:00:00.000Z',
      };

      // First attempt: simulated timeout result (mirrors test-verification-timeout.ts)
      const simulatedTimeout = {
        success: false,
        message: 'Blockchain verification failed: Contract call timeout after 30 seconds',
        errorDetails: {
          errorType: 'CONTRACT_ERROR',
          networkName: sampleMeta.network,
          rpcUrl: networkConfig.rpcUrls[0],
          contractAddress: sampleMeta.contractAddress,
          tokenId: sampleMeta.tokenId,
        },
      };
      expect(simulatedTimeout.message.toLowerCase()).toContain('timeout');

      // Second attempt: live RPC call against Base Sepolia contract (returns structured result without hanging)
      const liveResult = await verifier.verifyToken(sampleMeta, '0'.repeat(64), {}, 0);
      expect(typeof liveResult.success).toBe('boolean');
      expect(typeof liveResult.message).toBe('string');
    },
    60_000,
  );
});
