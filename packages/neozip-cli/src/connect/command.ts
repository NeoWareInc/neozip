/**
 * neozip connect — Token Service account setup (shared logic in neozip-connect-core).
 */
import {
  connectFinish,
  connectDelete,
  connectLogout,
  connectMigrate,
  connectPhoneRequest,
  connectPhoneVerify,
  connectRefresh,
  connectRegister,
  connectRename,
  connectSelect,
  connectSetup,
  connectStatus,
  connectVerify,
  connectWalletCreate,
  connectWalletImportKey,
  connectWalletImportMnemonic,
} from '../connection/core';
import { connectFund, formatFundResult, type FundAction } from '../connection/core';
import { buildConnectionDump, formatConnectionDump } from '../connection/core';
import { resetConnectionStore } from '../connection/core';
import { runInteractiveConnect } from '../connection/core';
import { formatVerboseStatusText } from '../connection/core';
import { runConnectSettingsInteractive } from '../connection/core';
import {
  connectMembershipCheckout,
  connectMembershipPortal,
  connectMembershipStatus,
} from '../connection/core';
import type { ConnectCliResult } from '../connection/core';

interface GlobalFlags {
  json: boolean;
  tokenServiceUrl?: string;
  label?: string;
}

function parseConnectArgs(argv: string[]): {
  command: string;
  flags: GlobalFlags & Record<string, string | boolean>;
  positional: string[];
} {
  const flags: GlobalFlags & Record<string, string | boolean> = { json: false };
  const positional: string[] = [];
  let command: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--json') {
      flags.json = true;
    } else if (arg === '--token-service-url' && argv[i + 1]) {
      flags.tokenServiceUrl = argv[++i];
    } else if (arg === '--label' && argv[i + 1]) {
      flags.label = argv[++i];
    } else if (arg === '--email' && argv[i + 1]) {
      flags.email = argv[++i]!;
    } else if (arg === '--code' && argv[i + 1]) {
      flags.code = argv[++i]!;
    } else if (arg === '--phone' && argv[i + 1]) {
      flags.phone = argv[++i]!;
    } else if (arg === '--mnemonic' && argv[i + 1]) {
      flags.mnemonic = argv[++i]!;
    } else if (arg === '--private-key' && argv[i + 1]) {
      flags.privateKey = argv[++i]!;
    } else if (arg === '--ack-backup') {
      flags.ackBackup = true;
    } else if (arg === '--create-wallet') {
      flags.createWallet = true;
    } else if (arg === '--force') {
      flags.force = true;
    } else if (arg === '--verbose' || arg === '-v') {
      flags.verbose = true;
    } else if (arg === '--resend') {
      flags.resend = true;
    } else if (arg === '--magic-token' && argv[i + 1]) {
      flags.magicToken = argv[++i]!;
    } else if (arg === '--connection-id' && argv[i + 1]) {
      flags.connectionId = argv[++i]!;
    } else if (arg === '--network' && argv[i + 1]) {
      flags.network = argv[++i]!;
    } else if (arg === '--chain' && argv[i + 1]) {
      flags.chain = argv[++i]!;
    } else if (arg === '--help' || arg === '-h') {
      command = 'help';
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown flag: ${arg}`);
    } else if (command === null) {
      command = arg;
    } else {
      positional.push(arg);
    }
  }
  return { command: command ?? 'interactive', flags, positional };
}

function printResult(res: ConnectCliResult, json: boolean) {
  if (json) {
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  const lines = [`Phase: ${res.phase}`];
  if (res.tokenServiceOrigin) lines.push(`Token Service: ${res.tokenServiceOrigin}`);
  if (res.connectionId) lines.push(`Connection: ${res.connectionId}`);
  if (res.message) lines.push(res.message);
  if (res.membership) {
    lines.push(
      `Membership: required=${res.membership.required ? "yes" : "no"} active=${res.membership.active ? "yes" : "no"} status=${res.membership.status}`
    );
    if (res.membership.expiresAt) {
      lines.push(`Membership expires: ${res.membership.expiresAt}`);
    }
  }
  if (res.nextCommand) lines.push(`Next: ${res.nextCommand}`);
  if (res.accounts?.length) {
    lines.push('');
    lines.push(formatVerboseStatusText(res.accounts));
  }
  console.log(lines.join('\n'));
}

export function connectUsage(): void {
  console.error(`NeoZip Connect — Token Service account setup

Usage:
  neozip connect                              Interactive wizard (default)
  neozip connect wizard                       Same as running with no subcommand
  neozip connect status [--verbose] [--json] [--token-service-url URL]
  neozip connect select --connection-id ID [--json]
  neozip connect rename --label NAME [--connection-id ID] [--json]
  neozip connect dump [--connection-id ID]   Print manifest + public.json (no secrets)
  neozip connect register --email EMAIL [--resend] [--json] [--token-service-url URL] [--label NAME]
  neozip connect verify --email EMAIL --code CODE [--json] [--token-service-url URL]
  neozip connect verify --magic-token LINK_OR_TOKEN [--email EMAIL] [--json]
  neozip connect refresh [--email EMAIL]                Renew an expired access token (sends a code)
  neozip connect refresh --email EMAIL --code CODE      Complete the token refresh
  neozip connect refresh --magic-token LINK_OR_TOKEN [--json]
  neozip connect fund [request|status|policy] [--network NAME | --chain ID] [--json]
                                              Request native gas for your Data Wallet (default: request)
  neozip connect membership [status|checkout|portal] [--json]
                                              Token Service $10/year Stripe membership
  neozip connect phone request --phone +14155551234 [--json] [--token-service-url URL]
  neozip connect phone verify --phone +14155551234 --code CODE [--json] [--token-service-url URL]
  neozip connect wallet create --ack-backup [--json] [--token-service-url URL]
  neozip connect wallet import-mnemonic --mnemonic "word1 word2 ..." [--force] [--json]
  neozip connect wallet import-key --private-key 0x... [--force] [--json]
  neozip connect finish [--create-wallet] [--json] [--token-service-url URL]
  neozip connect setup --email EMAIL --code CODE [--json] [--token-service-url URL]
  neozip connect logout [--json]
  neozip connect delete [--json] [--connection-id ID]
  neozip connect settings              Change on-chain prefs (network, RPC, gas)
  neozip connect migrate [--json]
  neozip connect reset [--force]     Remove connection data (re-run setup)

Environment:
  NEOZIP_UNLOCK_PASSPHRASE — optional custom passphrase (default: machine-local key)
  NEOZIP_CONNECTION_DIR — override connection store path (~/.neozip/connection/)
`);
}

/**
 * Run connect subcommand. Pass argv after "connect" (e.g. ['status'] or [] for wizard).
 */
export async function runConnectCommand(connectArgv: string[]): Promise<number> {
  const { command, flags, positional } = parseConnectArgs(connectArgv);
  const json = Boolean(flags.json);
  const tokenServiceUrl =
    typeof flags.tokenServiceUrl === 'string' ? flags.tokenServiceUrl : undefined;
  const label = typeof flags.label === 'string' ? flags.label : undefined;

  let res: ConnectCliResult;

  switch (command) {
    case 'interactive':
    case 'wizard':
      if (json) {
        throw new Error(
          'Interactive setup requires a TTY; omit --json or use subcommands (register, verify, finish).'
        );
      }
      if (!process.stdin.isTTY) {
        throw new Error(
          'Interactive setup requires a TTY. Use subcommands with --json for scripted setup.'
        );
      }
      res = await runInteractiveConnect({ tokenServiceUrl, label });
      return res.success ? 0 : 1;
    case 'status':
      res = await connectStatus({
        tokenServiceUrl,
        autoMigrate: true,
        verbose: Boolean(flags.verbose),
      });
      break;
    case 'select': {
      const connectionId = String(flags.connectionId || '');
      if (!connectionId) throw new Error('--connection-id is required');
      res = connectSelect({ connectionId });
      break;
    }
    case 'rename': {
      const renameLabel = String(flags.label || '');
      if (!renameLabel) throw new Error('--label is required');
      const connectionId =
        typeof flags.connectionId === 'string' ? flags.connectionId : undefined;
      res = connectRename({ label: renameLabel, connectionId });
      break;
    }
    case 'dump': {
      const connectionId =
        typeof flags.connectionId === 'string' ? flags.connectionId : undefined;
      const snapshot = buildConnectionDump({ connectionId });
      console.log(formatConnectionDump(snapshot));
      return 0;
    }
    case 'register': {
      const email = String(flags.email || '');
      if (!email) throw new Error('--email is required');
      res = await connectRegister({
        email,
        tokenServiceUrl,
        label,
        resend: Boolean(flags.resend),
      });
      break;
    }
    case 'verify': {
      const email = typeof flags.email === 'string' ? flags.email : undefined;
      const code = typeof flags.code === 'string' ? flags.code : undefined;
      const magicToken =
        typeof flags.magicToken === 'string' ? flags.magicToken : undefined;
      if (!magicToken && (!email || !code)) {
        throw new Error(
          'Provide --email and --code, or --magic-token (optionally with --email)'
        );
      }
      res = await connectVerify({ email, code, magicToken, tokenServiceUrl });
      break;
    }
    case 'refresh': {
      const email = typeof flags.email === 'string' ? flags.email : undefined;
      const code = typeof flags.code === 'string' ? flags.code : undefined;
      const magicToken =
        typeof flags.magicToken === 'string' ? flags.magicToken : undefined;
      res = await connectRefresh({ email, code, magicToken, tokenServiceUrl });
      break;
    }
    case 'fund': {
      const sub = positional[0];
      const allowed: FundAction[] = ['request', 'status', 'policy'];
      const action: FundAction =
        sub && allowed.includes(sub as FundAction) ? (sub as FundAction) : 'request';
      if (sub && !allowed.includes(sub as FundAction)) {
        throw new Error('Usage: neozip connect fund [request|status|policy] [--network NAME | --chain ID]');
      }
      const network = typeof flags.network === 'string' ? flags.network : undefined;
      const chainRaw = typeof flags.chain === 'string' ? flags.chain : undefined;
      const chainId = chainRaw ? Number.parseInt(chainRaw, 10) : undefined;
      if (chainRaw && (!Number.isFinite(chainId) || (chainId as number) <= 0)) {
        throw new Error(`Invalid --chain value: ${chainRaw}`);
      }
      const fundRes = await connectFund({ action, network, chainId, tokenServiceUrl });
      if (json) {
        console.log(JSON.stringify(fundRes, null, 2));
      } else {
        console.log(formatFundResult(fundRes));
      }
      return fundRes.success ? 0 : 1;
    }
    case 'membership': {
      const sub = positional[0] || 'status';
      if (sub === 'status') {
        res = await connectMembershipStatus({ tokenServiceUrl });
      } else if (sub === 'checkout') {
        res = await connectMembershipCheckout({
          tokenServiceUrl,
          openBrowser: !json,
        });
      } else if (sub === 'portal') {
        res = await connectMembershipPortal({
          tokenServiceUrl,
          openBrowser: !json,
        });
      } else {
        throw new Error('Usage: neozip connect membership [status|checkout|portal]');
      }
      break;
    }
    case 'phone': {
      const action = positional[0];
      const phone = String(flags.phone || '');
      if (action === 'request') {
        if (!phone) throw new Error('--phone is required');
        res = await connectPhoneRequest({ phone, tokenServiceUrl });
      } else if (action === 'verify') {
        const code = String(flags.code || '');
        if (!phone || !code) throw new Error('--phone and --code are required');
        res = await connectPhoneVerify({ phone, code, tokenServiceUrl });
      } else {
        throw new Error('Usage: neozip connect phone request|verify ...');
      }
      break;
    }
    case 'wallet': {
      const action = positional[0];
      if (action === 'create') {
        res = await connectWalletCreate({
          ackBackup: Boolean(flags.ackBackup),
          tokenServiceUrl,
        });
      } else if (action === 'import-mnemonic') {
        const mnemonic = String(flags.mnemonic || '');
        if (!mnemonic) throw new Error('--mnemonic is required');
        res = await connectWalletImportMnemonic({
          mnemonic,
          force: Boolean(flags.force),
          tokenServiceUrl,
        });
      } else if (action === 'import-key') {
        const privateKey = String(flags.privateKey || '');
        if (!privateKey) throw new Error('--private-key is required');
        res = await connectWalletImportKey({
          privateKey,
          force: Boolean(flags.force),
          tokenServiceUrl,
        });
      } else {
        throw new Error(
          'Usage: neozip connect wallet create|import-mnemonic|import-key ...'
        );
      }
      break;
    }
    case 'finish':
      res = await connectFinish({
        tokenServiceUrl,
        createWallet: Boolean(flags.createWallet),
      });
      break;
    case 'setup': {
      const email = String(flags.email || '');
      const code = String(flags.code || '');
      if (!email || !code) throw new Error('--email and --code are required');
      res = await connectSetup({ email, code, tokenServiceUrl, label });
      break;
    }
    case 'logout':
      res = connectLogout();
      break;
    case 'delete': {
      const connectionId =
        typeof flags.connectionId === 'string' ? flags.connectionId : undefined;
      res = connectDelete({ connectionId });
      break;
    }
    case 'settings':
      if (json) {
        throw new Error('Interactive settings requires a TTY; omit --json.');
      }
      if (!process.stdin.isTTY) {
        throw new Error('Interactive settings requires a TTY.');
      }
      return await runConnectSettingsInteractive();
    case 'migrate':
      res = connectMigrate();
      break;
    case 'reset': {
      const force = connectArgv.includes('--force') || connectArgv.includes('-f');
      if (!force && process.stdin.isTTY) {
        console.error(
          'This removes all NeoZip connection data.',
          'Run: neozip connect reset --force'
        );
        return 1;
      }
      const out = resetConnectionStore();
      res = {
        success: out.removedConnection || out.removedLegacy,
        phase: 'no_profile',
        message: [
          out.removedConnection ? `Removed ${out.connectionDir}` : null,
          out.removedLegacy ? `Removed ${out.legacyMcpDir}` : null,
          'Run neozip connect to set up again.',
        ]
          .filter(Boolean)
          .join(' '),
      };
      if (!json) {
        console.error(res.message);
        return 0;
      }
      break;
    }
    case 'help':
      connectUsage();
      return 0;
    default:
      connectUsage();
      throw new Error(`Unknown command: ${command}`);
  }

  printResult(res, json);
  if (!res.success && res.phase !== 'awaiting_code') {
    return 1;
  }
  return 0;
}
