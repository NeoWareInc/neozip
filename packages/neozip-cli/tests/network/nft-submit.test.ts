import { ethers } from 'ethers';
import { getContractConfig, NZIP_CONTRACT_ABI } from 'neozip-blockchain';
import { readConnectionCredentials, resolveNetwork } from '../../src/connection/core';

const NETWORK_NAME_TO_CHAIN_ID: Record<string, number> = {
  'base-sepolia': 84532,
  'base-mainnet': 8453,
  'sepolia-testnet': 11155111,
};

describe('NFT RPC diagnostics & contract gas estimation (replaces test-nft-submit.ts)', () => {
  it(
    'connects to configured network RPC, checks wallet balance, fee data, gas estimate, and token lookup',
    async () => {
      const creds = readConnectionCredentials();
      if (!creds.walletKey) {
        throw new Error(
          'No wallet configured in connection store — run neozip connect before running test:network',
        );
      }

      const network = resolveNetwork(process.env.NEOZIP_TEST_NETWORK || 'base-sepolia');
      const chainId = NETWORK_NAME_TO_CHAIN_ID[network];
      expect(chainId, `Unsupported network: ${network}`).toBeDefined();

      const contractConfig = getContractConfig(chainId);
      const rpcUrl = process.env.NEOZIP_TEST_RPC_URL || contractConfig.rpcUrls[0];
      const provider = new ethers.JsonRpcProvider(rpcUrl);

      try {
        const normalizedKey = creds.walletKey.startsWith('0x')
          ? creds.walletKey
          : `0x${creds.walletKey}`;
        const wallet = new ethers.Wallet(normalizedKey, provider);

        // 1. RPC connectivity
        const blockNumber = await provider.getBlockNumber();
        expect(blockNumber).toBeGreaterThan(0);

        // 2. Fee data
        const feeData = await provider.getFeeData();
        const gasPrice = feeData.gasPrice ?? feeData.maxFeePerGas ?? 0n;
        expect(gasPrice).toBeGreaterThan(0n);

        // 3. Balance check & gas estimation
        const balance = await provider.getBalance(wallet.address);
        const contract = new ethers.Contract(contractConfig.address, NZIP_CONTRACT_ABI, wallet);
        const merkleRoot = `0x${'a'.repeat(64)}`;
        const creationTimestamp = Math.floor(Date.now() / 1000);
        const metadata = JSON.stringify({
          name: 'Test NeoZip Archive',
          description: 'Test token for RPC diagnostics',
          test: true,
          timestamp: creationTimestamp,
        });

        // 4. Existing token lookup
        const existingTokens = await contract.getTokensByMerkleRoot(merkleRoot);
        expect(Array.isArray(existingTokens)).toBe(true);

        if (balance > 0n) {
          const gasEstimate = await contract.publicMintZipFile.estimateGas(
            merkleRoot,
            creationTimestamp,
            '',
            metadata,
          );
          expect(gasEstimate).toBeGreaterThan(0n);
        }
      } finally {
        provider.destroy();
      }
    },
    60_000,
  );
});
