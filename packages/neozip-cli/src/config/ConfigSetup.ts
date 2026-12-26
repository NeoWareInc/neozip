/**
 * Connection dashboard — replaces wallet.json config menu.
 */
import * as readline from 'readline';
import { connectStatus } from '../connection/core';
import { formatCliPreferencesSummary, getCliPreferences, setCliPreference } from '../connection/core';
import { getActiveConnection, getConnectionDir } from '../connection/core';
import { supportedNetworkNamesForTokenServiceOrigin } from '../connection/core';

function resolveScriptPath(jsPath: string): string {
  if (typeof __filename !== 'undefined' && __filename.endsWith('.ts')) {
    return jsPath.replace(/\.js$/, '.ts');
  }
  return jsPath;
}

export class ConfigSetup {
  static async showAndManage(): Promise<void> {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

    const question = (prompt: string): Promise<string> =>
      new Promise((resolve) => rl.question(prompt, (answer) => resolve(answer.trim())));

    try {
      console.log('\n📋 NeoZip Connection Dashboard');
      console.log(`📁 Store: ${getConnectionDir()}\n`);

      const status = await connectStatus({ autoMigrate: true, verbose: true });
      if (status.message) {
        console.log(status.message);
      }
      if (status.accounts?.length) {
        console.log('');
        for (const account of status.accounts) {
          console.log(`  ${account.label} — ${account.email ?? '(no email)'} — phase ${account.phase}`);
        }
      }

      console.log('\nOn-chain preferences:');
      console.log(formatCliPreferencesSummary());
      console.log('');

      console.log('What would you like to do?');
      console.log('  1. Run connect wizard (neozip connect)');
      console.log('  2. Change default network');
      console.log('  3. Set custom RPC URL for a network');
      console.log('  4. Migrate legacy wallet.json / MCP profiles');
      console.log('  5. Exit');

      const choice = await question('\nEnter choice (1-5): ');
      rl.close();

      switch (choice) {
        case '1': {
          const { runConnectCommand } = await import(resolveScriptPath('../connect/command.js'));
          const code = await runConnectCommand([]);
          process.exit(code === 0 ? 0 : 1);
          break;
        }
        case '2': {
          const origin = getActiveConnection()?.tokenServiceOrigin;
          const networks = supportedNetworkNamesForTokenServiceOrigin(origin);
          console.log(`\nSupported networks:\n  ${networks.join('\n  ')}`);
          const current = getCliPreferences().defaultNetwork;
          const rl2 = readline.createInterface({ input: process.stdin, output: process.stdout });
          const network = await new Promise<string>((resolve) => {
            rl2.question(`Default network (${current}): `, (answer) => {
              rl2.close();
              resolve(answer.trim() || current);
            });
          });
          const result = setCliPreference('defaultNetwork', network);
          console.log(result.success ? `✅ Default network set to ${network}` : `❌ ${result.message}`);
          process.exit(result.success ? 0 : 1);
          break;
        }
        case '3': {
          const rl2 = readline.createInterface({ input: process.stdin, output: process.stdout });
          const network = await new Promise<string>((resolve) => {
            rl2.question('Network name (e.g. base-sepolia): ', (answer) => {
              resolve(answer.trim());
            });
          });
          const url = await new Promise<string>((resolve) => {
            rl2.question('RPC URL: ', (answer) => {
              rl2.close();
              resolve(answer.trim());
            });
          });
          const result = setCliPreference(`rpc.${network}`, url);
          console.log(result.success ? '✅ RPC override saved' : `❌ ${result.message}`);
          process.exit(result.success ? 0 : 1);
          break;
        }
        case '4': {
          const { runConnectCommand } = await import(resolveScriptPath('../connect/command.js'));
          const code = await runConnectCommand(['migrate']);
          process.exit(code === 0 ? 0 : 1);
          break;
        }
        default:
          process.exit(0);
      }
    } catch (error) {
      rl.close();
      console.error(`\n❌ Dashboard error: ${error}`);
      process.exit(1);
    }
  }

  /** @deprecated init is now neozip connect */
  static async run(): Promise<boolean> {
    const { runConnectCommand } = await import(resolveScriptPath('../connect/command.js'));
    const code = await runConnectCommand([]);
    return code === 0;
  }
}
