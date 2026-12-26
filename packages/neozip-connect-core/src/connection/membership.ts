/**
 * Token Service annual membership (Stripe) — status, checkout, portal.
 * Billing is per Token Service host, not per chain.
 */

import { spawn } from "node:child_process";
import { TokenServiceClient } from "neozip-blockchain/token-service";
import type { MembershipStatusResponse } from "neozip-blockchain/token-service";
import { resolveTokenServiceOrigin } from "./origin.js";
import {
  applyActiveConnectionToEnv,
  getActiveConnection,
  readActiveConnectionSecrets,
} from "./store.js";
import { ensureFreshTokenServiceToken } from "./wallet-login.js";
import type { ConnectCliResult } from "./types.js";
import { computeConnectionPhase } from "./phase.js";
import { connectCommand } from "../product.js";

export interface MembershipView {
  required: boolean;
  active: boolean;
  status: string;
  expiresAt: string | null;
  amountUsd: number;
  checkoutAvailable: boolean;
}

function membershipClient(origin: string, accessToken?: string): TokenServiceClient {
  return new TokenServiceClient({
    serverUrl: origin,
    accessToken,
  });
}

function requireBearer(originHint?: string): {
  origin: string;
  accessToken: string;
} | { error: string } {
  applyActiveConnectionToEnv();
  const meta = getActiveConnection();
  const secrets = readActiveConnectionSecrets();
  const origin = resolveTokenServiceOrigin(
    originHint ?? meta?.tokenServiceOrigin
  );
  const accessToken = secrets?.accessToken?.trim();
  if (!accessToken) {
    return {
      error:
        `No access token. Complete ${connectCommand()} (verify email) then retry.`,
    };
  }
  return { origin, accessToken };
}

export async function fetchMembershipStatus(options?: {
  tokenServiceUrl?: string;
}): Promise<
  | { ok: true; origin: string; view: MembershipView }
  | { ok: false; origin: string; error: string }
> {
  const origin = resolveTokenServiceOrigin(
    options?.tokenServiceUrl ?? getActiveConnection()?.tokenServiceOrigin
  );
  await ensureFreshTokenServiceToken({ tokenServiceUrl: origin }).catch(() => undefined);
  const auth = requireBearer(origin);
  if ("error" in auth) {
    return { ok: false, origin, error: auth.error };
  }
  try {
    const res: MembershipStatusResponse = await membershipClient(
      origin,
      auth.accessToken
    ).getMembershipStatus(auth.accessToken);
    const m = res.membership;
    return {
      ok: true,
      origin,
      view: {
        required: Boolean(m?.required ?? res.membershipRequired),
        active: Boolean(m?.active),
        status: m?.status ?? "none",
        expiresAt: m?.expiresAt ?? null,
        amountUsd: m?.amountUsd ?? res.amountUsd ?? 10,
        checkoutAvailable: Boolean(m?.checkoutAvailable),
      },
    };
  } catch (err) {
    return {
      ok: false,
      origin,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function openExternalUrl(url: string): void {
  try {
    if (process.platform === "darwin") {
      spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
    } else if (process.platform === "win32") {
      spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
    }
  } catch {
    /* print URL; user can open manually */
  }
}

async function pollMembershipUntilActive(
  origin: string,
  options?: { maxMs?: number; intervalMs?: number }
): Promise<boolean> {
  const maxMs = options?.maxMs ?? 60_000;
  const intervalMs = options?.intervalMs ?? 2_500;
  const started = Date.now();
  while (Date.now() - started < maxMs) {
    const res = await fetchMembershipStatus({ tokenServiceUrl: origin });
    if (res.ok && res.view.active) return true;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}

export async function connectMembershipStatus(options?: {
  tokenServiceUrl?: string;
}): Promise<ConnectCliResult> {
  const phase = computeConnectionPhase();
  const fetched = await fetchMembershipStatus(options);
  if (!fetched.ok) {
    return {
      success: false,
      phase,
      tokenServiceOrigin: fetched.origin,
      message: fetched.error,
      nextCommand: `${connectCommand()} membership status`,
    };
  }
  const { view, origin } = fetched;
  const parts = [
    `Membership required: ${view.required ? "yes" : "no"}`,
    `Active: ${view.active ? "yes" : "no"}`,
    `Status: ${view.status}`,
    view.expiresAt ? `Expires: ${view.expiresAt}` : null,
    `Amount: $${view.amountUsd}/year`,
  ].filter(Boolean);
  return {
    success: true,
    phase,
    tokenServiceOrigin: origin,
    connectionId: getActiveConnection()?.id ?? null,
    message: parts.join(" · "),
    membership: view,
    nextCommand:
      view.required && !view.active
        ? `${connectCommand()} membership checkout`
        : undefined,
  };
}

export async function connectMembershipCheckout(options?: {
  tokenServiceUrl?: string;
  openBrowser?: boolean;
}): Promise<ConnectCliResult> {
  const phase = computeConnectionPhase();
  const origin = resolveTokenServiceOrigin(
    options?.tokenServiceUrl ?? getActiveConnection()?.tokenServiceOrigin
  );
  await ensureFreshTokenServiceToken({ tokenServiceUrl: origin }).catch(() => undefined);
  const auth = requireBearer(origin);
  if ("error" in auth) {
    return {
      success: false,
      phase,
      tokenServiceOrigin: origin,
      message: auth.error,
    };
  }
  try {
    const res = await membershipClient(origin, auth.accessToken).createMembershipCheckout(
      auth.accessToken
    );
    if (!res.success || !res.url) {
      return {
        success: false,
        phase,
        tokenServiceOrigin: origin,
        message: res.error ?? "Could not start Stripe Checkout",
      };
    }
    if (options?.openBrowser !== false) {
      openExternalUrl(res.url);
    }
    return {
      success: true,
      phase,
      tokenServiceOrigin: origin,
      connectionId: getActiveConnection()?.id ?? null,
      message: `Open this URL to pay $${res.amountUsd ?? 10}/year:\n${res.url}\nThen run: ${connectCommand()} membership status`,
      nextCommand: `${connectCommand()} membership status`,
    };
  } catch (err) {
    return {
      success: false,
      phase,
      tokenServiceOrigin: origin,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function connectMembershipPortal(options?: {
  tokenServiceUrl?: string;
  openBrowser?: boolean;
}): Promise<ConnectCliResult> {
  const phase = computeConnectionPhase();
  const origin = resolveTokenServiceOrigin(
    options?.tokenServiceUrl ?? getActiveConnection()?.tokenServiceOrigin
  );
  await ensureFreshTokenServiceToken({ tokenServiceUrl: origin }).catch(() => undefined);
  const auth = requireBearer(origin);
  if ("error" in auth) {
    return {
      success: false,
      phase,
      tokenServiceOrigin: origin,
      message: auth.error,
    };
  }
  try {
    const res = await membershipClient(origin, auth.accessToken).createMembershipPortal(
      auth.accessToken
    );
    if (!res.success || !res.url) {
      return {
        success: false,
        phase,
        tokenServiceOrigin: origin,
        message: res.error ?? "Could not open billing portal",
      };
    }
    if (options?.openBrowser !== false) {
      openExternalUrl(res.url);
    }
    return {
      success: true,
      phase,
      tokenServiceOrigin: origin,
      connectionId: getActiveConnection()?.id ?? null,
      message: `Billing portal:\n${res.url}`,
    };
  } catch (err) {
    return {
      success: false,
      phase,
      tokenServiceOrigin: origin,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Interactive membership step after wallet finish.
 * Soft-fails if the server has no membership API.
 */
export async function promptMembershipAfterReady(
  prompter: { question: (q: string) => Promise<string> }
): Promise<void> {
  const origin = getActiveConnection()?.tokenServiceOrigin;
  const fetched = await fetchMembershipStatus({ tokenServiceUrl: origin });
  if (!fetched.ok) {
    return;
  }
  const { view } = fetched;
  if (!view.required) {
    return;
  }
  if (view.active) {
    console.error(
      `Token Service membership active${view.expiresAt ? ` until ${view.expiresAt}` : ""}.`
    );
    return;
  }

  console.error(`
Token Service membership ($${view.amountUsd}/year) is required to stamp and prepare-mint on this service.
After it expires you keep verify, wallet, and status access; create paths stay gated until you renew.
`);
  const pay = await prompter.question("Start Stripe Checkout now? [Y/n]: ");
  if (pay.toLowerCase() === "n") {
    console.error(
      `Skipped. Stamp/mint will return HTTP 402 until you run: ${connectCommand()} membership checkout`
    );
    return;
  }

  const checkout = await connectMembershipCheckout({
    tokenServiceUrl: origin,
    openBrowser: true,
  });
  if (!checkout.success) {
    console.error(checkout.message ?? "Checkout failed.");
    console.error(`Retry later: ${connectCommand()} membership checkout`);
    return;
  }
  console.error(checkout.message);

  const wait = await prompter.question(
    "Press Enter after completing payment (or type skip): "
  );
  if (wait.trim().toLowerCase() === "skip") {
    console.error(`You can confirm later with: ${connectCommand()} membership status`);
    return;
  }

  console.error("Waiting for Stripe webhook…");
  const active = await pollMembershipUntilActive(fetched.origin);
  if (active) {
    console.error("Membership is active.");
  } else {
    console.error(
      `Membership not active yet (webhook lag). Run: ${connectCommand()} membership status`
    );
  }
}
