import { getChainIdByName, getContractConfig, getSupportedNetworkNames } from 'neozip-blockchain';
import { getActiveConnection, getActiveConnectionId, updateConnection } from './store.js';
import type { ConnectionPublicMeta } from './types.js';
import {
  defaultNetworkNameForTokenServiceOrigin,
  supportedChainIdsForTokenServiceOrigin,
  supportedNetworkNamesForTokenServiceOrigin,
} from './origin.js';
import { connectCommand } from "../product.js";

export interface CliPreferences {
  defaultNetwork: string;
  rpcOverrides: Record<string, string>;
  gas: { multiplier: number; maxPriceGwei: number };
  debug: { verbose: boolean; enabled: boolean };
}

const DEFAULT_NETWORK = 'base-sepolia';

const DEFAULTS: CliPreferences = {
  defaultNetwork: DEFAULT_NETWORK,
  rpcOverrides: {},
  gas: { multiplier: 1.0, maxPriceGwei: 100 },
  debug: { verbose: false, enabled: false },
};

const ENV_RPC_BY_NETWORK: Record<string, string | undefined> = {
  'base-sepolia': process.env.NEOZIP_BASE_SEPOLIA_RPC_URL,
  'base-mainnet': process.env.NEOZIP_BASE_MAINNET_RPC_URL,
};

function originForActiveConnection(): string | undefined {
  return getActiveConnection()?.tokenServiceOrigin;
}

export function checkNetworkForOrigin(
  network: string,
  origin?: string
): { ok: true } | { ok: false; message: string } {
  if (!validateNetworkName(network)) {
    return {
      ok: false,
      message: `Invalid network "${network}". Known: ${getSupportedNetworkNames().join(', ')}`,
    };
  }
  const chainId = getChainIdByName(network);
  if (chainId == null) {
    return { ok: false, message: `Unknown network "${network}".` };
  }
  const originUrl = origin ?? originForActiveConnection();
  const allowed = supportedChainIdsForTokenServiceOrigin(originUrl);
  if (!allowed.includes(chainId)) {
    const names = supportedNetworkNamesForTokenServiceOrigin(originUrl).join(', ');
    return {
      ok: false,
      message: `Network "${network}" is not supported for this Token Service (${originUrl ?? 'default'}). Allowed: ${names}`,
    };
  }
  return { ok: true };
}

function clampNetworkForOrigin(network: string | undefined, origin?: string): string {
  const originUrl = origin ?? originForActiveConnection();
  const fallback = defaultNetworkNameForTokenServiceOrigin(originUrl);
  if (!network?.trim()) return fallback;
  const check = checkNetworkForOrigin(network.trim(), originUrl);
  return check.ok ? network.trim() : fallback;
}

export function getCliPreferences(): CliPreferences {
  const meta = getActiveConnection();
  if (!meta) {
    const origin = undefined;
    return {
      defaultNetwork: clampNetworkForOrigin(
        process.env.NEOZIP_NETWORK?.trim() || DEFAULTS.defaultNetwork,
        origin
      ),
      rpcOverrides: {},
      gas: resolveGasFromEnv(),
      debug: resolveDebugFromEnv(),
    };
  }
  return {
    defaultNetwork: clampNetworkForOrigin(
      meta.defaultNetwork?.trim() || process.env.NEOZIP_NETWORK?.trim(),
      meta.tokenServiceOrigin
    ),
    rpcOverrides: { ...(meta.rpcOverrides ?? {}) },
    gas: {
      multiplier:
        meta.gas?.multiplier ??
        (process.env.NEOZIP_GAS_MULTIPLIER
          ? parseFloat(process.env.NEOZIP_GAS_MULTIPLIER)
          : DEFAULTS.gas.multiplier),
      maxPriceGwei:
        meta.gas?.maxPriceGwei ??
        (process.env.NEOZIP_MAX_GAS_PRICE
          ? parseInt(process.env.NEOZIP_MAX_GAS_PRICE, 10)
          : DEFAULTS.gas.maxPriceGwei),
    },
    debug: {
      verbose:
        meta.debug?.verbose ??
        (process.env.NEOZIP_VERBOSE === 'true' || DEFAULTS.debug.verbose),
      enabled:
        meta.debug?.enabled ??
        (process.env.NEOZIP_DEBUG === 'true' || DEFAULTS.debug.enabled),
    },
  };
}

function resolveGasFromEnv(): CliPreferences['gas'] {
  return {
    multiplier: process.env.NEOZIP_GAS_MULTIPLIER
      ? parseFloat(process.env.NEOZIP_GAS_MULTIPLIER)
      : DEFAULTS.gas.multiplier,
    maxPriceGwei: process.env.NEOZIP_MAX_GAS_PRICE
      ? parseInt(process.env.NEOZIP_MAX_GAS_PRICE, 10)
      : DEFAULTS.gas.maxPriceGwei,
  };
}

function resolveDebugFromEnv(): CliPreferences['debug'] {
  return {
    verbose: process.env.NEOZIP_VERBOSE === 'true' || DEFAULTS.debug.verbose,
    enabled: process.env.NEOZIP_DEBUG === 'true' || DEFAULTS.debug.enabled,
  };
}

/**
 * CLI --network > connection defaultNetwork (clamped to origin) > NEOZIP_NETWORK > origin default.
 * Explicit --network that the origin does not support throws.
 */
export function resolveNetwork(cliNetwork?: string): string {
  if (cliNetwork?.trim()) {
    const network = cliNetwork.trim();
    const check = checkNetworkForOrigin(network);
    if (!check.ok) {
      throw new Error(check.message);
    }
    return network;
  }
  return getCliPreferences().defaultNetwork;
}

/** rpcOverrides[network] > env > neozip-blockchain contract default */
export function resolveRpcUrl(network: string): string | undefined {
  const prefs = getCliPreferences();
  const override = prefs.rpcOverrides[network];
  if (override?.trim()) {
    return override.trim();
  }
  const envRpc = ENV_RPC_BY_NETWORK[network];
  if (envRpc?.trim()) {
    return envRpc.trim();
  }
  const chainId = getChainIdByName(network);
  if (chainId == null) {
    return undefined;
  }
  const config = getContractConfig(chainId);
  return config?.rpcUrls?.[0];
}

export function resolveGas(): CliPreferences['gas'] {
  return getCliPreferences().gas;
}

export function resolveDebugPrefs(): CliPreferences['debug'] {
  return getCliPreferences().debug;
}

export function formatNetworkLabel(network: string): string {
  const chainId = getChainIdByName(network);
  return chainId != null ? `${network} (${chainId})` : network;
}

/** Resolved default network for a Token Service origin (clamped to supported chains). */
export function networkForConnectionOrigin(
  origin?: string,
  storedNetwork?: string
): string {
  return clampNetworkForOrigin(storedNetwork, origin);
}

export function validateNetworkName(network: string): boolean {
  return getChainIdByName(network) !== null;
}

export function setCliPreference(
  key: string,
  value: string
): { success: boolean; message?: string } {
  const connectionId = getActiveConnectionId();
  if (!connectionId) {
    return { success: false, message: `No active connection. Run: ${connectCommand()}` };
  }

  const meta = getActiveConnection();
  if (!meta) {
    return { success: false, message: 'No active connection metadata found.' };
  }

  const parts = key.split('.');
  const patch: Partial<ConnectionPublicMeta> = {};

  if (key === 'defaultNetwork') {
    const check = checkNetworkForOrigin(value, meta.tokenServiceOrigin);
    if (!check.ok) {
      return { success: false, message: check.message };
    }
    patch.defaultNetwork = value;
  } else if (parts[0] === 'rpc' && parts[1]) {
    const networkKey = parts.slice(1).join('.');
    const rpcOverrides = { ...(meta.rpcOverrides ?? {}) };
    if (value.trim()) {
      rpcOverrides[networkKey] = value.trim();
    } else {
      delete rpcOverrides[networkKey];
    }
    patch.rpcOverrides = rpcOverrides;
  } else if (parts[0] === 'gas') {
    const gas = { ...(meta.gas ?? {}) };
    if (parts[1] === 'multiplier') {
      gas.multiplier = parseFloat(value);
    } else if (parts[1] === 'maxPriceGwei') {
      gas.maxPriceGwei = parseInt(value, 10);
    } else {
      return { success: false, message: 'Unknown gas key. Use gas.multiplier or gas.maxPriceGwei' };
    }
    patch.gas = gas;
  } else if (parts[0] === 'debug') {
    const debug = { ...(meta.debug ?? {}) };
    if (parts[1] === 'verbose' || parts[1] === 'enabled') {
      debug[parts[1]] = value === 'true';
    } else {
      return { success: false, message: 'Unknown debug key. Use debug.verbose or debug.enabled' };
    }
    patch.debug = debug;
  } else {
    return { success: false, message: `Unknown preference key: ${key}` };
  }

  updateConnection(connectionId, patch);
  return { success: true };
}

export function formatCliPreferencesSummary(): string {
  const prefs = getCliPreferences();
  const origin = originForActiveConnection();
  const allowed = supportedNetworkNamesForTokenServiceOrigin(origin).join(', ');
  const lines = [
    `Default network: ${prefs.defaultNetwork}`,
    `Allowed for this Token Service: ${allowed}`,
    `Gas: ${prefs.gas.multiplier}x, max ${prefs.gas.maxPriceGwei} gwei`,
    `Debug: verbose=${prefs.debug.verbose}, enabled=${prefs.debug.enabled}`,
  ];
  const rpcKeys = Object.keys(prefs.rpcOverrides);
  if (rpcKeys.length > 0) {
    lines.push(`RPC overrides: ${rpcKeys.join(', ')}`);
  }
  return lines.join('\n');
}
