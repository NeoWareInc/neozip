import { CoreWalletManager } from '../../src/core/WalletManager';

describe('CoreWalletManager network names', () => {
  it('refuses an unknown network instead of using Base Sepolia', async () => {
    const res = await new CoreWalletManager().setupWallet(`0x${'11'.repeat(32)}`, 'base-goerli');
    expect(res).toMatchObject({ success: false, message: 'Unsupported network: base-goerli' });
  });
});
