import * as readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { computeConnectionPhase } from './phase.js';
import {
  formatCliPreferencesSummary,
  getCliPreferences,
  setCliPreference,
} from './cli-prefs.js';
import { getActiveConnection, getActiveConnectionId, updateConnection } from './store.js';
import {
  isLocalTokenServiceOrigin,
  supportedNetworkNamesForTokenServiceOrigin,
} from './origin.js';
import { connectCommand } from "../product.js";

export async function runConnectSettingsInteractive(): Promise<number> {
  if (computeConnectionPhase() !== 'ready') {
    console.error(`Connection is not ready. Run: ${connectCommand()}`);
    return 1;
  }

  const rl = readline.createInterface({ input, output });
  try {
    console.error('\nNeoZip Connect — on-chain preferences');
    console.error(formatCliPreferencesSummary());
    console.error('\n1) Default network');
    console.error('2) Custom RPC URL');
    console.error('3) Gas multiplier');
    console.error('4) Max gas price (gwei)');
    console.error('5) Exit');

    const choice = (await rl.question('\nChoice [5]: ')).trim() || '5';
    const prefs = getCliPreferences();
    const origin = getActiveConnection()?.tokenServiceOrigin;

    switch (choice) {
      case '1': {
        const networks = supportedNetworkNamesForTokenServiceOrigin(origin);
        console.error(`Networks: ${networks.join(', ')}`);
        const network =
          (await rl.question(`Default network [${prefs.defaultNetwork}]: `)).trim() ||
          prefs.defaultNetwork;
        const result = setCliPreference('defaultNetwork', network);
        if (!result.success) {
          console.error(result.message);
          return 1;
        }
        console.error(`Saved default network: ${network}`);
        return 0;
      }
      case '2': {
        const network = (await rl.question('Network name: ')).trim();
        const url = (await rl.question('RPC URL: ')).trim();
        if (!network || !url) {
          console.error('Network and URL are required.');
          return 1;
        }
        const result = setCliPreference(`rpc.${network}`, url);
        if (!result.success) {
          console.error(result.message);
          return 1;
        }
        console.error(`Saved RPC override for ${network}`);
        return 0;
      }
      case '3': {
        const value =
          (await rl.question(`Gas multiplier [${prefs.gas.multiplier}]: `)).trim() ||
          String(prefs.gas.multiplier);
        const connectionId = getActiveConnectionId();
        if (!connectionId) return 1;
        updateConnection(connectionId, {
          gas: { ...prefs.gas, multiplier: parseFloat(value) },
        });
        console.error(`Saved gas multiplier: ${value}`);
        return 0;
      }
      case '4': {
        const value =
          (await rl.question(`Max gas gwei [${prefs.gas.maxPriceGwei}]: `)).trim() ||
          String(prefs.gas.maxPriceGwei);
        const connectionId = getActiveConnectionId();
        if (!connectionId) return 1;
        updateConnection(connectionId, {
          gas: { ...prefs.gas, maxPriceGwei: parseInt(value, 10) },
        });
        console.error(`Saved max gas: ${value} gwei`);
        return 0;
      }
      default:
        return 0;
    }
  } finally {
    rl.close();
  }
}

/**
 * After connect finish: production/testnet hosts skip (network is implied).
 * Local: offer switching from default Sepolia to Base Mainnet.
 */
export async function promptDefaultNetworkAfterReady(
  prompter: { question: (q: string) => Promise<string> }
): Promise<void> {
  const origin = getActiveConnection()?.tokenServiceOrigin;
  if (!isLocalTokenServiceOrigin(origin)) {
    return;
  }
  const prefs = getCliPreferences();
  const switchMainnet = await prompter.question(
    '\nLocal Token Service defaults to Base Sepolia. Switch to Base Mainnet now? [y/N]: '
  );
  if (switchMainnet.toLowerCase() !== 'y') {
    console.error(
      `Default network: ${prefs.defaultNetwork}. Change later with: ${connectCommand()} settings`
    );
    return;
  }
  const result = setCliPreference('defaultNetwork', 'base-mainnet');
  if (result.success) {
    console.error('Default network set to base-mainnet');
  } else {
    console.error(result.message ?? 'Could not set Base Mainnet');
  }
}
