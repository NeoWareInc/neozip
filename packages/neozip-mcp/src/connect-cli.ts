#!/usr/bin/env node
import "./load-env.js";
import {
  connectFinish,
  connectDelete,
  connectLogout,
  connectMigrate,
  connectPhoneRequest,
  connectPhoneVerify,
  connectRegister,
  connectRename,
  connectSelect,
  connectSetup,
  connectStatus,
  connectVerify,
  connectWalletCreate,
  connectWalletImportKey,
  connectWalletImportMnemonic,
} from "./connection/core.js";
import { buildConnectionDump, formatConnectionDump } from "./connection/core.js";
import { connectFund, formatFundResult, type FundAction } from "./connection/core.js";
import { resetConnectionStore } from "./connection/core.js";
import { runInteractiveConnect } from "./connection/core.js";
import { formatVerboseStatusText } from "./connection/core.js";
import { runConnectSettingsInteractive } from "./connection/core.js";
import {
  connectMembershipCheckout,
  connectMembershipPortal,
  connectMembershipStatus,
} from "./connection/core.js";
import type { ConnectCliResult } from "./connection/core.js";

interface GlobalFlags {
  json: boolean;
  tokenServiceUrl?: string;
  label?: string;
}

function parseArgs(argv: string[]): {
  command: string;
  flags: GlobalFlags & Record<string, string | boolean>;
  positional: string[];
} {
  const args = argv.slice(2);
  const flags: GlobalFlags & Record<string, string | boolean> = { json: false };
  const positional: string[] = [];
  let command: string | null = null;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--json") {
      flags.json = true;
    } else if (arg === "--token-service-url" && args[i + 1]) {
      flags.tokenServiceUrl = args[++i];
    } else if (arg === "--label" && args[i + 1]) {
      flags.label = args[++i];
    } else if (arg === "--email" && args[i + 1]) {
      flags.email = args[++i]!;
    } else if (arg === "--code" && args[i + 1]) {
      flags.code = args[++i]!;
    } else if (arg === "--phone" && args[i + 1]) {
      flags.phone = args[++i]!;
    } else if (arg === "--mnemonic" && args[i + 1]) {
      flags.mnemonic = args[++i]!;
    } else if (arg === "--private-key" && args[i + 1]) {
      flags.privateKey = args[++i]!;
    } else if (arg === "--ack-backup") {
      flags.ackBackup = true;
    } else if (arg === "--create-wallet") {
      flags.createWallet = true;
    } else if (arg === "--force") {
      flags.force = true;
    } else if (arg === "--verbose" || arg === "-v") {
      flags.verbose = true;
    } else if (arg === "--resend") {
      flags.resend = true;
    } else if (arg === "--magic-token" && args[i + 1]) {
      flags.magicToken = args[++i]!;
    } else if (arg === "--connection-id" && args[i + 1]) {
      flags.connectionId = args[++i]!;
    } else if (arg === "--network" && args[i + 1]) {
      flags.network = args[++i]!;
    } else if (arg === "--chain" && args[i + 1]) {
      flags.chain = args[++i]!;
    } else if (arg === "--help" || arg === "-h") {
      command = "help";
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown flag: ${arg}`);
    } else if (command === null) {
      command = arg;
    } else {
      positional.push(arg);
    }
  }
  return { command: command ?? "interactive", flags, positional };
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
    lines.push("");
    lines.push(formatVerboseStatusText(res.accounts));
  }
  console.log(lines.join("\n"));
}

function usage() {
  console.error(`NeoZip Connect — Token Service account setup

Usage:
  neozip-connect                              Interactive wizard (default)
  neozip-connect wizard                       Same as running with no subcommand
  neozip-connect status [--verbose] [--json] [--token-service-url URL]
  neozip-connect select --connection-id ID [--json]
  neozip-connect rename --label NAME [--connection-id ID] [--json]
  neozip-connect dump [--connection-id ID]   Print manifest + public.json (no secrets)
  neozip-connect register --email EMAIL [--resend] [--json] [--token-service-url URL] [--label NAME]
  neozip-connect verify --email EMAIL --code CODE [--json] [--token-service-url URL]
  neozip-connect verify --magic-token LINK_OR_TOKEN [--email EMAIL] [--json]
  neozip-connect phone request --phone +14155551234 [--json] [--token-service-url URL]
  neozip-connect phone verify --phone +14155551234 --code CODE [--json] [--token-service-url URL]
  neozip-connect wallet create --ack-backup [--json] [--token-service-url URL]
  neozip-connect wallet import-mnemonic --mnemonic "word1 word2 ..." [--force] [--json]
  neozip-connect wallet import-key --private-key 0x... [--force] [--json]
  neozip-connect finish [--create-wallet] [--json] [--token-service-url URL]
  neozip-connect fund [policy|status|request] [--network NAME] [--chain ID] [--json]
  neozip-connect membership [status|checkout|portal] [--json]
  neozip-connect settings                    Interactive on-chain network/RPC/gas prefs
  neozip-connect setup --email EMAIL --code CODE [--json] [--token-service-url URL]
  neozip-connect logout [--json]
  neozip-connect delete [--json] [--connection-id ID]
  neozip-connect migrate [--json]
  neozip-connect reset [--force]     Remove connection data (re-run setup)

Environment:
  NEOZIP_UNLOCK_PASSPHRASE — optional custom passphrase (default: machine-local key)
  TOKEN_SERVICE_URL — default Token Service base URL
`);
}

async function main() {
  const { command, flags, positional } = parseArgs(process.argv);
  const json = Boolean(flags.json);
  const tokenServiceUrl =
    typeof flags.tokenServiceUrl === "string" ? flags.tokenServiceUrl : undefined;
  const label = typeof flags.label === "string" ? flags.label : undefined;

  let res: ConnectCliResult;

  switch (command) {
    case "interactive":
    case "wizard":
      if (json) {
        throw new Error(
          "Interactive setup requires a TTY; omit --json or use subcommands (register, verify, finish)."
        );
      }
      if (!process.stdin.isTTY) {
        throw new Error(
          "Interactive setup requires a TTY. Use subcommands with --json for scripted setup."
        );
      }
      res = await runInteractiveConnect({ tokenServiceUrl, label });
      if (!res.success) {
        process.exit(1);
      }
      return;
    case "status":
      res = await connectStatus({
        tokenServiceUrl,
        autoMigrate: true,
        verbose: Boolean(flags.verbose),
      });
      break;
    case "select": {
      const connectionId = String(flags.connectionId || "");
      if (!connectionId) throw new Error("--connection-id is required");
      res = connectSelect({ connectionId });
      break;
    }
    case "rename": {
      const renameLabel = String(flags.label || "");
      if (!renameLabel) throw new Error("--label is required");
      const connectionId =
        typeof flags.connectionId === "string" ? flags.connectionId : undefined;
      res = connectRename({ label: renameLabel, connectionId });
      break;
    }
    case "dump": {
      const connectionId =
        typeof flags.connectionId === "string" ? flags.connectionId : undefined;
      const snapshot = buildConnectionDump({ connectionId });
      console.log(formatConnectionDump(snapshot));
      return;
    }
    case "register": {
      const email = String(flags.email || "");
      if (!email) throw new Error("--email is required");
      res = await connectRegister({
        email,
        tokenServiceUrl,
        label,
        resend: Boolean(flags.resend),
      });
      break;
    }
    case "verify": {
      const email = typeof flags.email === "string" ? flags.email : undefined;
      const code = typeof flags.code === "string" ? flags.code : undefined;
      const magicToken =
        typeof flags.magicToken === "string" ? flags.magicToken : undefined;
      if (!magicToken && (!email || !code)) {
        throw new Error(
          "Provide --email and --code, or --magic-token (optionally with --email)"
        );
      }
      res = await connectVerify({ email, code, magicToken, tokenServiceUrl });
      break;
    }
    case "phone": {
      const action = positional[0];
      const phone = String(flags.phone || "");
      if (action === "request") {
        if (!phone) throw new Error("--phone is required");
        res = await connectPhoneRequest({ phone, tokenServiceUrl });
      } else if (action === "verify") {
        const code = String(flags.code || "");
        if (!phone || !code) throw new Error("--phone and --code are required");
        res = await connectPhoneVerify({ phone, code, tokenServiceUrl });
      } else {
        throw new Error("Usage: neozip-connect phone request|verify ...");
      }
      break;
    }
    case "wallet": {
      const action = positional[0];
      if (action === "create") {
        res = await connectWalletCreate({
          ackBackup: Boolean(flags.ackBackup),
          tokenServiceUrl,
        });
      } else if (action === "import-mnemonic") {
        const mnemonic = String(flags.mnemonic || "");
        if (!mnemonic) throw new Error("--mnemonic is required");
        res = await connectWalletImportMnemonic({
          mnemonic,
          force: Boolean(flags.force),
          tokenServiceUrl,
        });
      } else if (action === "import-key") {
        const privateKey = String(flags.privateKey || "");
        if (!privateKey) throw new Error("--private-key is required");
        res = await connectWalletImportKey({
          privateKey,
          force: Boolean(flags.force),
          tokenServiceUrl,
        });
      } else {
        throw new Error(
          "Usage: neozip-connect wallet create|import-mnemonic|import-key ..."
        );
      }
      break;
    }
    case "finish":
      res = await connectFinish({
        tokenServiceUrl,
        createWallet: Boolean(flags.createWallet),
      });
      break;
    case "fund": {
      const action = (positional[0] as FundAction | undefined) ?? "request";
      if (!["policy", "status", "request"].includes(action)) {
        throw new Error("Usage: neozip-connect fund [policy|status|request] [--network NAME] [--chain ID]");
      }
      const network =
        typeof flags.network === "string" ? flags.network : undefined;
      const chainRaw = typeof flags.chain === "string" ? flags.chain : undefined;
      const chainId = chainRaw ? Number.parseInt(chainRaw, 10) : undefined;
      if (chainRaw && !Number.isFinite(chainId)) {
        throw new Error(`Invalid --chain value: ${chainRaw}`);
      }
      const fundRes = await connectFund({ action, network, chainId, tokenServiceUrl });
      if (json) {
        console.log(JSON.stringify(fundRes, null, 2));
      } else {
        console.log(formatFundResult(fundRes));
      }
      if (!fundRes.success) process.exit(1);
      return;
    }
    case "membership": {
      const sub = positional[0] || "status";
      if (sub === "status") {
        res = await connectMembershipStatus({ tokenServiceUrl });
      } else if (sub === "checkout") {
        res = await connectMembershipCheckout({
          tokenServiceUrl,
          openBrowser: !json,
        });
      } else if (sub === "portal") {
        res = await connectMembershipPortal({
          tokenServiceUrl,
          openBrowser: !json,
        });
      } else {
        throw new Error("Usage: neozip-connect membership [status|checkout|portal]");
      }
      break;
    }
    case "settings":
      if (json) {
        throw new Error("Interactive settings requires a TTY; omit --json.");
      }
      if (!process.stdin.isTTY) {
        throw new Error("Interactive settings requires a TTY.");
      }
      process.exit(await runConnectSettingsInteractive());
      return;
    case "setup": {
      const email = String(flags.email || "");
      const code = String(flags.code || "");
      if (!email || !code) throw new Error("--email and --code are required");
      res = await connectSetup({ email, code, tokenServiceUrl, label });
      break;
    }
    case "logout":
      res = connectLogout();
      break;
    case "delete": {
      const connectionId =
        typeof flags.connectionId === "string" ? flags.connectionId : undefined;
      res = connectDelete({ connectionId });
      break;
    }
    case "migrate":
      res = connectMigrate();
      break;
    case "reset": {
      const force = process.argv.includes("--force") || process.argv.includes("-f");
      if (!force && process.stdin.isTTY) {
        console.error(
          "This removes all NeoZip connection data.",
          "Run neozip-connect (interactive wizard offers reset), or: neozip-connect reset --force"
        );
        process.exit(1);
      }
      const out = resetConnectionStore();
      res = {
        success: out.removedConnection || out.removedLegacy,
        phase: "no_profile",
        message: [
          out.removedConnection ? `Removed ${out.connectionDir}` : null,
          out.removedLegacy ? `Removed ${out.legacyMcpDir}` : null,
          "Run neozip-connect to set up again.",
        ]
          .filter(Boolean)
          .join(" "),
      };
      if (!json) {
        console.error(res.message);
        return;
      }
      break;
    }
    case "help":
      usage();
      return;
    default:
      usage();
      throw new Error(`Unknown command: ${command}`);
  }

  printResult(res, json);
  if (!res.success && res.phase !== "awaiting_code") {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`neozip-connect: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
