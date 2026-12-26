/**
 * Size / ratio / time caps for deflate reconstruction (S8).
 * Any breach falls back to keeping the original compressed bytes.
 */

export const DEFAULT_MAX_MEMBER_BYTES = 64 * 1024 * 1024;
export const DEFAULT_MAX_INFLATED_BYTES = 256 * 1024 * 1024;
/** Reject members whose inflate ratio exceeds this (zip-bomb defense). */
export const DEFAULT_MAX_INFLATE_RATIO = 100;
/** Soft per-member wall-clock budget for reconstruction (ms). */
export const DEFAULT_MEMBER_TIMEOUT_MS = 30_000;

export interface GuardrailLimits {
  maxMemberBytes: number;
  maxInflatedBytes: number;
  maxInflateRatio: number;
  memberTimeoutMs: number;
}

export function resolveGuardrails(opts: {
  maxMemberBytes?: number;
  maxInflatedBytes?: number;
  maxInflateRatio?: number;
  memberTimeoutMs?: number;
} = {}): GuardrailLimits {
  return {
    maxMemberBytes: opts.maxMemberBytes ?? DEFAULT_MAX_MEMBER_BYTES,
    maxInflatedBytes: opts.maxInflatedBytes ?? DEFAULT_MAX_INFLATED_BYTES,
    maxInflateRatio: opts.maxInflateRatio ?? DEFAULT_MAX_INFLATE_RATIO,
    memberTimeoutMs: opts.memberTimeoutMs ?? DEFAULT_MEMBER_TIMEOUT_MS,
  };
}

export type GuardrailReason =
  | 'member_too_large'
  | 'inflated_too_large'
  | 'inflate_ratio'
  | 'timeout'
  | 'roundtrip_mismatch'
  | 'inflate_failed';

export function checkCompressedSize(
  compressedSize: number,
  limits: GuardrailLimits
): GuardrailReason | null {
  if (compressedSize > limits.maxMemberBytes) return 'member_too_large';
  return null;
}

export function checkInflatedSize(
  compressedSize: number,
  inflatedSize: number,
  limits: GuardrailLimits
): GuardrailReason | null {
  if (inflatedSize > limits.maxInflatedBytes) return 'inflated_too_large';
  if (compressedSize > 0 && inflatedSize / compressedSize > limits.maxInflateRatio) {
    return 'inflate_ratio';
  }
  return null;
}

export function timedOut(startedAt: number, limits: GuardrailLimits): boolean {
  return Date.now() - startedAt > limits.memberTimeoutMs;
}
