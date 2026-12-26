import { provisionWalletIdentityKey } from "../account/identity-provision.js";
import { runWalletEnsureAndAttach } from "../account/wallet-setup.js";
import {
  registerEmailCli,
  exchangeMagicLinkToken,
  requestPhoneOtp,
  verifyEmailAndExtractToken,
  verifyPhoneOtp,
} from "neozip-blockchain/token-service";
import { generateEvmIdentity } from "../account/wallet-evm.js";
import {
  assertCoordinatorWrapSupported,
  fetchCoordinatorConfigParsed,
} from "./coordinator.js";
import {
  activeWalletContext,
  createLocalWalletIdentity,
  importWalletFromMnemonic,
  importWalletFromPrivateKey,
  requirePhonePreconditions,
  requireWalletPreconditions,
  saveImportedWallet,
  validateWalletImportAgainstServer,
  walletSetupHint,
  walletAlreadyConfigured,
} from "./wallet-setup.js";
import { migrateFromMcpProfileStore, hasLegacyMcpProfiles } from "./migrate.js";
import {
  extractEmailCodePair,
  normalizeMagicLinkTokenInput,
} from "./magic-link.js";
import {
  buildAllAccountDetails,
  buildAccountDetails,
} from "./status-report.js";
import { computeConnectionPhase, computeConnectionPhaseForId, nextConnectCommand, resolveConnectionPhase } from "./phase.js";
import { resolveTokenServiceOrigin } from "./origin.js";
import { refreshAccessTokenViaWallet } from "./wallet-login.js";
import {
  isPhoneVerified,
  needsPhoneVerification,
  validatePhoneE164,
} from "./phone.js";
import {
  applyActiveConnectionToEnv,
  deleteConnection,
  ensureActiveConnection,
  getActiveConnection,
  getActiveConnectionId,
  getConnectionDir,
  logoutConnection,
  readActiveConnectionSecrets,
  saveAccessToken,
  saveEvmWallet,
  saveIdentityProvision,
  savePhoneVerified,
  saveWalletLink,
  selectConnection,
  updateConnection,
} from "./store.js";
import type { ConnectCliResult, ConnectionPhase } from "./types.js";
import { fetchMembershipStatus } from "./membership.js";
import { connectCommand, getConnectCoreOptions } from "../product.js";

function result(
  phase: ConnectionPhase,
  extra: Partial<ConnectCliResult> = {}
): ConnectCliResult {
  const meta = getActiveConnection();
  return {
    success: phase === "ready",
    phase,
    connectionId: meta?.id ?? null,
    tokenServiceOrigin: meta?.tokenServiceOrigin ?? resolveTokenServiceOrigin(),
    nextCommand: nextConnectCommand(phase, {
      email: meta?.email,
      phoneE164: meta?.phoneE164,
    }),
    ...extra,
  };
}

export async function connectStatus(options?: {
  tokenServiceUrl?: string;
  autoMigrate?: boolean;
  verbose?: boolean;
}): Promise<ConnectCliResult> {
  if (options?.autoMigrate !== false && hasLegacyMcpProfiles()) {
    migrateFromMcpProfileStore();
  }
  const origin = resolveTokenServiceOrigin(options?.tokenServiceUrl);
  ensureActiveConnection({ tokenServiceUrl: origin });
  const phase = await resolveConnectionPhase(origin);
  const reachable = await fetchCoordinatorConfigParsed(origin);
  const reportPhase =
    reachable === null && phase !== "ready" ? ("degraded" as ConnectionPhase) : phase;
  const accounts = options?.verbose ? buildAllAccountDetails() : undefined;
  const active = getActiveConnection();
  let membership: ConnectCliResult["membership"];
  const secrets = readActiveConnectionSecrets();
  if (secrets?.accessToken) {
    const fetched = await fetchMembershipStatus({ tokenServiceUrl: origin });
    if (fetched.ok) membership = fetched.view;
  }
  return {
    ...result(reportPhase, {
      message:
        reportPhase === "degraded"
          ? "Token Service unreachable."
          : reportPhase === "ready"
            ? "Connection ready."
            : undefined,
    }),
    connectionId: active?.id ?? null,
    tokenServiceOrigin: origin,
    accounts,
    membership,
  };
}

export async function connectRegister(input: {
  email: string;
  tokenServiceUrl?: string;
  label?: string;
  resend?: boolean;
}): Promise<ConnectCliResult> {
  if (hasLegacyMcpProfiles()) migrateFromMcpProfileStore();
  const origin = resolveTokenServiceOrigin(input.tokenServiceUrl);
  const email = input.email.trim().toLowerCase();
  ensureActiveConnection({ label: input.label, tokenServiceUrl: origin });
  const reg = await registerEmailCli(origin, email);
  if (!reg.success) {
    return result("degraded", {
      success: false,
      message: reg.error ?? "Failed to send verification email.",
    });
  }
  return result("awaiting_code", {
    success: true,
    message: input.resend
      ? `Verification code re-sent to ${email}. Run ${connectCommand()} verify with the 6-digit code.`
      : `Verification code sent. Run ${connectCommand()} verify with the 6-digit code.`,
  });
}

async function finalizeEmailVerification(
  origin: string,
  connId: string,
  accessToken: string,
  email: string,
  expiresAt?: number | null
): Promise<ConnectCliResult> {
  saveAccessToken(connId, accessToken, email, expiresAt);
  applyActiveConnectionToEnv();
  const updated = getActiveConnection()!;
  if (await needsPhoneVerification(updated, origin)) {
    return result("phone_required", {
      success: true,
      message:
        `Email verified. Run ${connectCommand()} phone request --phone +14155551234, then phone verify with the SMS code.`,
    });
  }
  const phase = computeConnectionPhase();
  return result(phase, {
    success: true,
    message:
      phase === "ready"
        ? "Email verified and connection ready."
        : `Email verified. Configure a Data Wallet, then run ${connectCommand()} finish.`,
  });
}

export async function connectVerify(input: {
  email?: string;
  code?: string;
  magicToken?: string;
  tokenServiceUrl?: string;
}): Promise<ConnectCliResult> {
  if (hasLegacyMcpProfiles()) migrateFromMcpProfileStore();
  const origin = resolveTokenServiceOrigin(input.tokenServiceUrl);
  const conn = ensureActiveConnection({ tokenServiceUrl: origin });

  let email = input.email?.trim().toLowerCase();
  let code = input.code?.trim();

  if (input.magicToken?.trim()) {
    const pair = extractEmailCodePair(input.magicToken);
    email = email ?? pair.email;
    code = code ?? pair.code;

    if (!email || !code) {
      const opaque = normalizeMagicLinkTokenInput(input.magicToken);
      if (opaque) {
        try {
          const exchanged = await exchangeMagicLinkToken(origin, opaque);
          return finalizeEmailVerification(
            origin,
            conn.id,
            exchanged.accessToken,
            exchanged.email,
            exchanged.expiresAt
          );
        } catch (err) {
          return result("awaiting_code", {
            success: false,
            message: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }
  }

  if (!email || !code) {
    return result("awaiting_code", {
      success: false,
      message:
        "Provide --email and --code, or --magic-token (full link, email=…&code=…, or opaque token).",
    });
  }

  try {
    const verified = await verifyEmailAndExtractToken(origin, email, code);
    return finalizeEmailVerification(
      origin,
      conn.id,
      verified.accessToken,
      verified.email,
      verified.expiresAt
    );
  } catch (err) {
    return result("awaiting_code", {
      success: false,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Refresh (renew) the Token Service access token without disturbing the wallet
 * or identity. The Token Service has no silent refresh endpoint, so renewal
 * re-runs the email OTP flow: call once to send a code, then again with --code
 * (or --magic-token). Re-verifying only replaces the access token via
 * saveAccessToken(), so a previously "ready" account stays ready.
 */
export async function connectRefresh(input: {
  email?: string;
  code?: string;
  magicToken?: string;
  tokenServiceUrl?: string;
}): Promise<ConnectCliResult> {
  if (hasLegacyMcpProfiles()) migrateFromMcpProfileStore();
  const origin = resolveTokenServiceOrigin(input.tokenServiceUrl);
  const conn = ensureActiveConnection({ tokenServiceUrl: origin });

  const email = (input.email ?? conn.email ?? "").trim().toLowerCase();
  const hasVerifier = Boolean(input.code?.trim() || input.magicToken?.trim());

  // Preferred path: silent wallet-signature renewal (no email round-trip). Only
  // attempted when the caller did not supply an explicit code/magic token.
  if (!hasVerifier) {
    const walletTry = await refreshAccessTokenViaWallet({
      tokenServiceUrl: input.tokenServiceUrl,
    });
    if (walletTry.ok) {
      return result(computeConnectionPhase(), {
        success: true,
        message: "Access token refreshed via wallet signature. Connection ready.",
      });
    }
    // Otherwise fall through to the email OTP flow below.
  }

  if (!email && !input.magicToken?.trim()) {
    return result(computeConnectionPhase(), {
      success: false,
      message:
        `No account email to refresh. Run ${connectCommand()} to set up an account, or pass --email.`,
    });
  }

  // Step 2: a code (or magic token) is present — verify to mint a fresh token.
  if (hasVerifier) {
    const verified = await connectVerify({
      email: email || undefined,
      code: input.code,
      magicToken: input.magicToken,
      tokenServiceUrl: input.tokenServiceUrl,
    });
    if (!verified.success) return verified;
    const phase = computeConnectionPhase();
    return result(phase, {
      success: true,
      message:
        phase === "ready"
          ? "Access token refreshed. Connection ready."
          : verified.message ?? `Access token refreshed (phase: ${phase}).`,
    });
  }

  // Step 1: no code yet — send a fresh verification code.
  const sent = await connectRegister({
    email,
    tokenServiceUrl: input.tokenServiceUrl,
    resend: true,
  });
  if (!sent.success) return sent;
  return result("awaiting_code", {
    success: true,
    message: `Verification code sent to ${email}. Complete the refresh with:\n  ${connectCommand()} refresh --email ${email} --code <6-digit-code>`,
  });
}

export function connectSelect(input: {
  connectionId: string;
}): ConnectCliResult {
  if (hasLegacyMcpProfiles()) migrateFromMcpProfileStore();
  try {
    const meta = selectConnection(input.connectionId.trim());
    applyActiveConnectionToEnv();
    return result(computeConnectionPhase(), {
      success: true,
      message: `Active connection: ${meta.label} (${meta.id})`,
      accounts: [buildAccountDetails(meta, meta.id)],
    });
  } catch (err) {
    return result(computeConnectionPhase(), {
      success: false,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

export function connectRename(input: {
  connectionId?: string;
  label: string;
}): ConnectCliResult {
  if (hasLegacyMcpProfiles()) migrateFromMcpProfileStore();
  const id = input.connectionId?.trim() || getActiveConnection()?.id;
  if (!id) {
    return result("no_profile", {
      success: false,
      message: "No connection to rename.",
    });
  }
  const nextLabel = input.label.trim();
  if (!nextLabel) {
    return result(computeConnectionPhase(), {
      success: false,
      message: "Label is required.",
    });
  }
  try {
    const meta = updateConnection(id, { label: nextLabel });
    return result(computeConnectionPhaseForId(id), {
      success: true,
      message: `Renamed connection to "${meta.label}".`,
      accounts: [buildAccountDetails(meta, getActiveConnection()?.id ?? null)],
    });
  } catch (err) {
    return result(computeConnectionPhase(), {
      success: false,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function connectPhoneRequest(input: {
  phone: string;
  tokenServiceUrl?: string;
}): Promise<ConnectCliResult> {
  if (hasLegacyMcpProfiles()) migrateFromMcpProfileStore();
  const origin = resolveTokenServiceOrigin(input.tokenServiceUrl);
  const conn = ensureActiveConnection({ tokenServiceUrl: origin });
  const secrets = readActiveConnectionSecrets();
  if (!secrets?.accessToken || !conn.emailVerified) {
    return result("email_unverified", {
      success: false,
      message: `Verify email first. Run ${connectCommand()} verify.`,
    });
  }
  if (isPhoneVerified(conn)) {
    const phase = computeConnectionPhase();
    return result(phase, {
      success: true,
      message: "Phone already verified.",
    });
  }
  try {
    validatePhoneE164(input.phone);
  } catch (err) {
    return result("phone_required", {
      success: false,
      message: err instanceof Error ? err.message : String(err),
    });
  }
  const otp = await requestPhoneOtp(origin, secrets.accessToken, input.phone);
  if (!otp.success) {
    return result("phone_required", {
      success: false,
      message: otp.error ?? "Failed to send phone verification SMS.",
    });
  }
  return result("phone_required", {
    success: true,
    message: `SMS code sent to ${input.phone.trim()}. Run ${connectCommand()} phone verify --phone ${input.phone.trim()} --code <6-digit-code>.`,
  });
}

export async function connectPhoneVerify(input: {
  phone: string;
  code: string;
  tokenServiceUrl?: string;
}): Promise<ConnectCliResult> {
  if (hasLegacyMcpProfiles()) migrateFromMcpProfileStore();
  const origin = resolveTokenServiceOrigin(input.tokenServiceUrl);
  const conn = ensureActiveConnection({ tokenServiceUrl: origin });
  const secrets = readActiveConnectionSecrets();
  if (!secrets?.accessToken || !conn.emailVerified) {
    return result("email_unverified", {
      success: false,
      message: `Verify email first. Run ${connectCommand()} verify.`,
    });
  }
  try {
    validatePhoneE164(input.phone);
  } catch (err) {
    return result("phone_required", {
      success: false,
      message: err instanceof Error ? err.message : String(err),
    });
  }
  const verified = await verifyPhoneOtp(
    origin,
    secrets.accessToken,
    input.phone,
    input.code
  );
  if (!verified.success) {
    return result("phone_required", {
      success: false,
      message: verified.error ?? "Phone verification failed.",
    });
  }
  savePhoneVerified(conn.id, input.phone);
  applyActiveConnectionToEnv();
  const phase = computeConnectionPhase();
  return result(phase, {
    success: true,
    message:
      phase === "ready"
        ? "Phone verified and connection ready."
        : `Phone verified. Configure a Data Wallet, then run ${connectCommand()} finish.`,
  });
}

export async function connectWalletCreate(input: {
  ackBackup?: boolean;
  tokenServiceUrl?: string;
}): Promise<ConnectCliResult> {
  if (hasLegacyMcpProfiles()) migrateFromMcpProfileStore();
  const origin = resolveTokenServiceOrigin(input.tokenServiceUrl);
  ensureActiveConnection({ tokenServiceUrl: origin });
  const { conn, secrets } = activeWalletContext();

  try {
    requireWalletPreconditions(conn, secrets);
    await requirePhonePreconditions(conn, origin);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const phase = message.includes("Phone") ? "phone_required" : "email_unverified";
    return result(phase, { success: false, message });
  }

  if (walletAlreadyConfigured(conn, secrets)) {
    const phase = computeConnectionPhase();
    return result(phase, {
      success: true,
      message: `Data Wallet already configured (${conn.evmAddress}). Run ${connectCommand()} finish.`,
    });
  }

  if (!input.ackBackup) {
    return result("no_wallet", {
      success: false,
      message:
        "Creating a wallet requires --ack-backup (recovery phrase is shown once on stderr). " +
        walletSetupHint(),
    });
  }

  const evm = createLocalWalletIdentity();
  console.error(`
Back up your Data Wallet recovery phrase (shown once):
Address: ${evm.address}

Recovery phrase:
${evm.mnemonic}
`);

  saveImportedWallet(conn.id, evm);
  applyActiveConnectionToEnv();
  const phase = computeConnectionPhase();
  return result(phase, {
    success: true,
    message: `Data Wallet created (${evm.address}). Run ${connectCommand()} finish.`,
  });
}

export async function connectWalletImportMnemonic(input: {
  mnemonic: string;
  force?: boolean;
  tokenServiceUrl?: string;
}): Promise<ConnectCliResult> {
  if (hasLegacyMcpProfiles()) migrateFromMcpProfileStore();
  const origin = resolveTokenServiceOrigin(input.tokenServiceUrl);
  ensureActiveConnection({ tokenServiceUrl: origin });
  const { conn, secrets } = activeWalletContext();

  try {
    requireWalletPreconditions(conn, secrets);
    await requirePhonePreconditions(conn, origin);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const phase = message.includes("Phone") ? "phone_required" : "email_unverified";
    return result(phase, { success: false, message });
  }

  if (walletAlreadyConfigured(conn, secrets)) {
    const phase = computeConnectionPhase();
    return result(phase, {
      success: true,
      message: `Data Wallet already configured (${conn.evmAddress}). Run ${connectCommand()} finish.`,
    });
  }

  const mnemonic = input.mnemonic.trim();
  if (!mnemonic) {
    return result("no_wallet", { success: false, message: "--mnemonic is required." });
  }

  try {
    const evm = importWalletFromMnemonic(mnemonic);
    await validateWalletImportAgainstServer({
      origin,
      accessToken: secrets.accessToken!,
      derivedAddress: evm.address,
      force: input.force,
    });
    saveImportedWallet(conn.id, evm);
    applyActiveConnectionToEnv();
    const phase = computeConnectionPhase();
    return result(phase, {
      success: true,
      message: `Imported Data Wallet (${evm.address}). Run ${connectCommand()} finish.`,
    });
  } catch (err) {
    return result("no_wallet", {
      success: false,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function connectWalletImportKey(input: {
  privateKey: string;
  force?: boolean;
  tokenServiceUrl?: string;
}): Promise<ConnectCliResult> {
  if (hasLegacyMcpProfiles()) migrateFromMcpProfileStore();
  const origin = resolveTokenServiceOrigin(input.tokenServiceUrl);
  ensureActiveConnection({ tokenServiceUrl: origin });
  const { conn, secrets } = activeWalletContext();

  try {
    requireWalletPreconditions(conn, secrets);
    await requirePhonePreconditions(conn, origin);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const phase = message.includes("Phone") ? "phone_required" : "email_unverified";
    return result(phase, { success: false, message });
  }

  if (walletAlreadyConfigured(conn, secrets)) {
    const phase = computeConnectionPhase();
    return result(phase, {
      success: true,
      message: `Data Wallet already configured (${conn.evmAddress}). Run ${connectCommand()} finish.`,
    });
  }

  const privateKey = input.privateKey.trim();
  if (!privateKey) {
    return result("no_wallet", { success: false, message: "--private-key is required." });
  }

  try {
    const evm = importWalletFromPrivateKey(privateKey);
    await validateWalletImportAgainstServer({
      origin,
      accessToken: secrets.accessToken!,
      derivedAddress: evm.address,
      force: input.force,
    });
    saveImportedWallet(conn.id, evm);
    applyActiveConnectionToEnv();
    const phase = computeConnectionPhase();
    return result(phase, {
      success: true,
      message: `Imported Data Wallet (${evm.address}). Run ${connectCommand()} finish.`,
    });
  } catch (err) {
    return result("no_wallet", {
      success: false,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function connectFinish(input?: {
  tokenServiceUrl?: string;
  createWallet?: boolean;
}): Promise<ConnectCliResult> {
  if (hasLegacyMcpProfiles()) migrateFromMcpProfileStore();
  const origin = resolveTokenServiceOrigin(input?.tokenServiceUrl);
  const conn = ensureActiveConnection({ tokenServiceUrl: origin });
  const secrets = readActiveConnectionSecrets();
  if (!secrets?.accessToken || !conn.emailVerified) {
    return result("email_unverified", {
      success: false,
      message: `Email not verified. Run ${connectCommand()} to continue setup.`,
    });
  }

  const coordinator = await fetchCoordinatorConfigParsed(origin);
  assertCoordinatorWrapSupported(coordinator);
  if (await needsPhoneVerification(conn, origin)) {
    return result("phone_required", {
      success: false,
      message:
        `Phone verification required. Run ${connectCommand()} phone request --phone +14155551234, then phone verify.`,
    });
  }

  let meta = conn;
  let sec = secrets;

  if (!sec.evmPrivateKeyHex || !meta.evmAddress) {
    if (!input?.createWallet) {
      return result("no_wallet", {
        success: false,
        message: walletSetupHint(),
      });
    }
    const evm = generateEvmIdentity();
    meta = saveEvmWallet(meta.id, evm.privateKey, evm.address);
    sec = readActiveConnectionSecrets()!;
  }

  if (!meta.walletId || meta.linkId == null) {
    const linked = await runWalletEnsureAndAttach(
      origin,
      sec.accessToken!,
      sec.evmPrivateKeyHex!,
      meta.evmAddress!
    );
    meta = saveWalletLink(meta.id, linked.walletId, linked.linkId, linked.evmAddress);
  }

  if (!meta.identityKeyId) {
    const provisioned = await provisionWalletIdentityKey({
      baseUrl: origin,
      accessToken: sec.accessToken!,
      walletId: meta.walletId!,
      evmPrivateKey: sec.evmPrivateKeyHex!,
      evmAddress: meta.evmAddress!,
    });
    meta = saveIdentityProvision(
      meta.id,
      provisioned.identityKeyId,
      provisioned.x25519PublicKey
    );
  }

  applyActiveConnectionToEnv();
  return result("ready", {
    success: true,
    message: `Connection ready. Profile stored under ${getConnectionDir()}. Reload MCP in Cursor.`,
  });
}

export async function connectSetup(input: {
  email: string;
  code: string;
  tokenServiceUrl?: string;
  label?: string;
}): Promise<ConnectCliResult> {
  if (hasLegacyMcpProfiles()) migrateFromMcpProfileStore();
  const origin = resolveTokenServiceOrigin(input.tokenServiceUrl);
  ensureActiveConnection({
    label: input.label,
    tokenServiceUrl: origin,
  });
  const ver = await connectVerify({
    email: input.email,
    code: input.code,
    tokenServiceUrl: input.tokenServiceUrl,
  });
  if (ver.phase === "phone_required") return ver;
  if (ver.phase === "ready") return ver;
  const phase = computeConnectionPhase();
  if (phase === "no_wallet" || phase === "wallet_unlinked" || phase === "identity_missing") {
    return result(phase, {
      success: true,
      message: `Email verified (phase: ${phase}). ${walletSetupHint()}`,
    });
  }
  return connectFinish({ tokenServiceUrl: input.tokenServiceUrl });
}

export function connectLogout(): ConnectCliResult {
  const out = logoutConnection();
  return result(computeConnectionPhase(), {
    success: true,
    message: `Logged out connection "${out.label}". Run ${connectCommand()} to set up again.`,
  });
}

export function connectDelete(input?: { connectionId?: string }): ConnectCliResult {
  const id = input?.connectionId?.trim() || getActiveConnection()?.id;
  if (!id) {
    return result("no_profile", {
      success: false,
      message: "No connection to delete.",
    });
  }
  const out = deleteConnection(id);
  return result(computeConnectionPhase(), {
    success: true,
    connectionId: out.newActiveConnectionId,
    message:
      out.newActiveConnectionId != null
        ? `Deleted connection "${out.label}". Active connection updated.`
        : `Deleted connection "${out.label}". No accounts remain.`,
  });
}

export function connectMigrate(): ConnectCliResult {
  const mcp = migrateFromMcpProfileStore();
  const legacyWallet = getConnectCoreOptions().legacyWalletMigration;
  const wallet = legacyWallet?.migrate() ?? {
    messages: [],
    migratedPrefs: false,
    importedKey: false,
  };
  const messages: string[] = [];
  if (mcp.migrated > 0) {
    messages.push(`Migrated ${mcp.migrated} legacy MCP profile(s) to ${mcp.connectionDir}.`);
  }
  messages.push(...wallet.messages);
  if (messages.length === 0) {
    messages.push(
      legacyWallet
        ? "Nothing to migrate (connection store populated, no legacy profiles, no wallet.json)."
        : "Nothing to migrate (connection store populated or no legacy profiles)."
    );
  }
  return {
    success: mcp.migrated > 0 || wallet.migratedPrefs || wallet.importedKey,
    phase: computeConnectionPhase(),
    connectionId: getActiveConnectionId(),
    tokenServiceOrigin: resolveTokenServiceOrigin(),
    message: messages.join(" "),
    nextCommand: nextConnectCommand(computeConnectionPhase(), {
      email: getActiveConnection()?.email,
      phoneE164: getActiveConnection()?.phoneE164,
    }),
  };
}
