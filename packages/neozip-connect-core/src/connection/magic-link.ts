/**
 * Parse user-pasted email verification input (aligned with neozip-desktop magicLinkToken.ts).
 */

const DIGIT_CODE_REGEX = /^\d{4,10}$/;

function safeDecodeURIComponent(s: string): string {
  try {
    if (/%[0-9A-Fa-f]{2}/.test(s)) return decodeURIComponent(s);
  } catch {
    /* keep */
  }
  return s;
}

function extractEmailCodeFromHttpUrl(s: string): { email?: string; code?: string } | null {
  try {
    const u = new URL(s);
    const email = u.searchParams.get("email");
    const code = u.searchParams.get("code");
    if (email || code) {
      return {
        email: email ? safeDecodeURIComponent(email).trim().toLowerCase() : undefined,
        code: code ? safeDecodeURIComponent(code).replace(/\D/g, "") : undefined,
      };
    }
    if (u.hash && u.hash.length > 2) {
      const h = u.hash.startsWith("#") ? u.hash.slice(1) : u.hash;
      const hp = new URLSearchParams(h);
      const he = hp.get("email");
      const hc = hp.get("code");
      if (he || hc) {
        return {
          email: he ? safeDecodeURIComponent(he).trim().toLowerCase() : undefined,
          code: hc ? safeDecodeURIComponent(hc).replace(/\D/g, "") : undefined,
        };
      }
    }
  } catch {
    return null;
  }
  return null;
}

function extractFromHttpUrl(s: string): string | null {
  try {
    const u = new URL(s);
    const fromQuery =
      u.searchParams.get("token") ??
      u.searchParams.get("t") ??
      u.searchParams.get("code") ??
      u.searchParams.get("verifyToken") ??
      u.searchParams.get("verification") ??
      u.searchParams.get("key");
    if (fromQuery) return safeDecodeURIComponent(fromQuery);

    const pathParts = u.pathname.split("/").filter(Boolean);
    const lastSeg = pathParts[pathParts.length - 1];
    if (
      lastSeg &&
      lastSeg.split(".").length === 3 &&
      lastSeg.split(".").every((x) => x.length > 0)
    ) {
      return lastSeg;
    }

    if (u.hash && u.hash.length > 2) {
      const h = u.hash.startsWith("#") ? u.hash.slice(1) : u.hash;
      const hp = new URLSearchParams(h);
      const fromHash =
        hp.get("token") ?? hp.get("t") ?? hp.get("code") ?? hp.get("access_token");
      if (fromHash) return safeDecodeURIComponent(fromHash);
    }
  } catch {
    return null;
  }
  return null;
}

/** Extract opaque token for POST /auth/exchange-token. */
export function normalizeMagicLinkTokenInput(raw: string): string {
  let s = String(raw ?? "")
    .trim()
    .replace(/[\u00a0\u200b\uFEFF]/g, "")
    .replace(/^["']|["']$/g, "");
  if (!s) return "";

  if (/^https?:\/\//i.test(s)) {
    s = s.replace(/[\n\r\t]+/g, "");
  } else {
    s = s.replace(/\s/g, "");
  }

  if (/^https?:\/\//i.test(s)) {
    const extracted = extractFromHttpUrl(s);
    if (extracted) return extracted;
  }

  const fromToken = s.match(/(?:^|[?&#])token=([^&\s#]+)/i);
  if (fromToken?.[1]) {
    return safeDecodeURIComponent(fromToken[1]);
  }

  const fromCode = s.match(/(?:^|[?&#])code=([^&\s#]+)/i);
  if (fromCode?.[1] && !/^https?:\/\//i.test(s)) {
    return safeDecodeURIComponent(fromCode[1]);
  }

  return safeDecodeURIComponent(s);
}

/** Extract { email, code } for POST /auth/verify-email-code. */
export function extractEmailCodePair(raw: string): { email?: string; code?: string } {
  let s = String(raw ?? "")
    .trim()
    .replace(/[\u00a0\u200b\uFEFF]/g, "")
    .replace(/^["']|["']$/g, "");
  if (!s) return {};

  const isUrl = /^https?:\/\//i.test(s);
  if (isUrl) {
    s = s.replace(/[\n\r\t]+/g, "");
    const fromUrl = extractEmailCodeFromHttpUrl(s);
    if (fromUrl) return fromUrl;
    return {};
  }

  const emailMatch = s.match(/(?:^|[?&#])email=([^&\s#]+)/i);
  const codeMatch = s.match(/(?:^|[?&#])code=([^&\s#]+)/i);
  if (emailMatch || codeMatch) {
    return {
      email: emailMatch
        ? safeDecodeURIComponent(emailMatch[1]).trim().toLowerCase()
        : undefined,
      code: codeMatch
        ? safeDecodeURIComponent(codeMatch[1]).replace(/\D/g, "")
        : undefined,
    };
  }

  const digitsOnly = s.replace(/[\s-]/g, "");
  if (DIGIT_CODE_REGEX.test(digitsOnly)) {
    return { code: digitsOnly };
  }
  return {};
}
