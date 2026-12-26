function fetchCauseCode(err: unknown): string | null {
  if (err == null || typeof err !== "object") return null;
  const cause = (err as { cause?: unknown }).cause;
  if (cause == null || typeof cause !== "object") return null;
  const code = (cause as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

/** User-facing message when Token Service HTTP calls fail (e.g. local server not running). */
export function formatTokenServiceFetchError(baseUrl: string, err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  const causeCode = fetchCauseCode(err);

  if (
    message === "fetch failed" ||
    causeCode === "ECONNREFUSED" ||
    causeCode === "ENOTFOUND" ||
    causeCode === "ECONNRESET" ||
    causeCode === "EHOSTUNREACH"
  ) {
    return `Token Service unreachable at ${baseUrl}. Is it running?`;
  }

  return `Token Service request failed (${baseUrl}): ${message}`;
}
