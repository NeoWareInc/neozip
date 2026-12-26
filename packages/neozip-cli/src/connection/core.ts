import { configureConnectCore } from 'neozip-connect-core';
import { migrateFromWalletJson, walletJsonExists } from './wallet-json-migration';

configureConnectCore({
  product: 'cli',
  commandName: 'neozip connect',
  allowTokenServiceUrlEnv: false,
  legacyWalletMigration: { exists: walletJsonExists, migrate: migrateFromWalletJson },
});

export * from 'neozip-connect-core';
