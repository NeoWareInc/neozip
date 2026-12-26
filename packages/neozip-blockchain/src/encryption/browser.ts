/**
 * Browser recipient encryption for `META-INF/ACCESS.NZIP` (APPNOTE §9.3).
 *
 * Wire-compatible with {@link wrapKeyX25519} / {@link unwrapKeyX25519} and
 * {@link encryptForRecipients} / {@link decryptAsRecipient}: same X25519 ECDH,
 * HKDF-SHA256 info string, AES-256-GCM layout (`iv(12) || tag(16) || data`),
 * `keyAlgorithm` and ACCESS.NZIP JSON. Uses `@noble/*` + WebCrypto only — no
 * Node `crypto`, `fs`, or `Buffer`.
 *
 * Archive bytes are written by the caller (e.g. neozipkit `ZipkitBrowser` with
 * the returned `password` + `encryptionMethod`), then ACCESS.NZIP is added as a
 * STORED, unencrypted member (e.g. with `applyMetaSidecarsInMemory`).
 */

import { x25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';
import { VERSION } from '../version';
import { isIdentityType, type ResolvedIdentity } from '../identity/types';
import type { AccessControlMetadata, WrappedKeyResult, WrappedRecipient } from './types';

export const ACCESS_NZIP_PATH = 'META-INF/ACCESS.NZIP';
export const KEY_ALGORITHM_X25519 = 'ecies-x25519-aes256gcm';

const AES_KEY_BYTES = 32;
const GCM_IV_BYTES = 12;
const GCM_TAG_BYTES = 16;
const HKDF_INFO = new TextEncoder().encode('neozipkit-pro/ecies-x25519/v1');

function subtle(): SubtleCrypto {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c?.subtle) throw new Error('WebCrypto (crypto.subtle) is not available');
  return c.subtle;
}

function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  (globalThis as { crypto: Crypto }).crypto.getRandomValues(out);
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0 || /[^0-9a-f]/i.test(clean)) throw new Error('Invalid hex string');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToHex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
}

function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function importAesKey(raw: Uint8Array, usage: KeyUsage): Promise<CryptoKey> {
  return subtle().importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, false, [usage]);
}

function deriveWrappingKey(shared: Uint8Array): Uint8Array {
  return hkdf(sha256, shared, undefined, HKDF_INFO, AES_KEY_BYTES);
}

/** ECIES-wrap `plaintext` for an X25519 public key (64 hex chars). */
export async function wrapKeyX25519Browser(
  recipientPubKeyHex: string,
  plaintext: Uint8Array
): Promise<WrappedKeyResult> {
  const recipientPub = hexToBytes(recipientPubKeyHex);
  if (recipientPub.length !== 32) throw new Error('X25519 public key must be 32 bytes');
  const ephPriv = x25519.utils.randomPrivateKey();
  const ephPub = x25519.getPublicKey(ephPriv);
  const key = await importAesKey(deriveWrappingKey(x25519.getSharedSecret(ephPriv, recipientPub)), 'encrypt');
  const iv = randomBytes(GCM_IV_BYTES);
  // WebCrypto returns data || tag; the wire layout is iv || tag || data.
  const sealed = new Uint8Array(
    await subtle().encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, plaintext as BufferSource)
  );
  const data = sealed.subarray(0, sealed.length - GCM_TAG_BYTES);
  const tag = sealed.subarray(sealed.length - GCM_TAG_BYTES);
  const out = new Uint8Array(GCM_IV_BYTES + GCM_TAG_BYTES + data.length);
  out.set(iv, 0);
  out.set(tag, GCM_IV_BYTES);
  out.set(data, GCM_IV_BYTES + GCM_TAG_BYTES);
  return {
    ciphertext: toBase64(out),
    ephemeralPublicKey: bytesToHex(ephPub),
    keyAlgorithm: KEY_ALGORITHM_X25519,
  };
}

/** Unwrap a {@link wrapKeyX25519Browser} / `wrapKeyX25519` ciphertext. */
export async function unwrapKeyX25519Browser(
  recipientPrivKey: string | Uint8Array,
  ciphertextB64: string,
  ephemeralPubKeyHex: string
): Promise<Uint8Array> {
  const priv = typeof recipientPrivKey === 'string' ? hexToBytes(recipientPrivKey) : recipientPrivKey;
  const key = await importAesKey(
    deriveWrappingKey(x25519.getSharedSecret(priv, hexToBytes(ephemeralPubKeyHex))),
    'decrypt'
  );
  const buf = fromBase64(ciphertextB64);
  const iv = buf.subarray(0, GCM_IV_BYTES);
  const tag = buf.subarray(GCM_IV_BYTES, GCM_IV_BYTES + GCM_TAG_BYTES);
  const data = buf.subarray(GCM_IV_BYTES + GCM_TAG_BYTES);
  const sealed = new Uint8Array(data.length + GCM_TAG_BYTES);
  sealed.set(data, 0);
  sealed.set(tag, data.length);
  return new Uint8Array(
    await subtle().decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, sealed as BufferSource)
  );
}

/** Raw X25519 public key hex for a private key. */
export function publicKeyFromPrivateX25519Browser(priv: string | Uint8Array): string {
  return bytesToHex(x25519.getPublicKey(typeof priv === 'string' ? hexToBytes(priv) : priv));
}

/** Raw 32-byte X25519 public key from a 44-byte SPKI DER (Token Service `x25519PublicKey`). */
export function x25519RawFromSpkiBase64(spkiBase64: string): string {
  const der = fromBase64(spkiBase64);
  if (der.length !== 44) throw new Error(`Unexpected SPKI DER length ${der.length}, expected 44 for X25519`);
  return bytesToHex(der.subarray(12));
}

export interface RecipientAccessResult {
  /** Random archive password (64 hex chars) — pass to neozipkit with `encryptionMethod`. */
  password: string;
  encryptionMethod: 'neo-aes256' | 'aes256';
  metadata: AccessControlMetadata;
  /** UTF-8 JSON for `META-INF/ACCESS.NZIP` (STORED, unencrypted). */
  accessBytes: Uint8Array;
}

/**
 * Generate an archive password and wrap it for every X25519 recipient.
 * All recipients must share one `identityType` (same rule as the Node path).
 */
export async function buildRecipientAccess(
  recipients: ResolvedIdentity[],
  options?: { encryptionMethod?: 'neo-aes256' | 'aes256' }
): Promise<RecipientAccessResult> {
  if (recipients.length === 0) throw new Error('At least one recipient is required');
  const t = recipients[0].identityType;
  if (recipients.some((r) => r.identityType !== t)) {
    throw new Error('All recipients must use the same identityType');
  }
  if (t === 'lit-pkp') throw new Error('Lit PKP recipients are not supported in the browser');
  const encryptionMethod = options?.encryptionMethod ?? 'neo-aes256';
  const password = bytesToHex(randomBytes(32));
  const passwordBytes = new TextEncoder().encode(password);

  const wrapped: WrappedRecipient[] = [];
  for (const r of recipients) {
    if (r.keyFormat !== 'x25519' && r.publicKeyHex.replace(/^0x/, '').length !== 64) {
      throw new Error(`Recipient "${r.identity}" has no X25519 public key`);
    }
    const w = await wrapKeyX25519Browser(r.publicKeyHex, passwordBytes);
    wrapped.push({
      identity: r.identity,
      identityType: r.identityType,
      resolvedAddress: r.address,
      publicKeyHex: r.publicKeyHex,
      wrappedKey: w.ciphertext,
      ephemeralPublicKey: w.ephemeralPublicKey,
      keyAlgorithm: w.keyAlgorithm,
    });
  }

  const metadata: AccessControlMetadata = {
    version: '1.0',
    scheme: `${t}-hybrid` as AccessControlMetadata['scheme'],
    recipients: wrapped,
    encryption:
      encryptionMethod === 'aes256'
        ? { method: 'aes-256-winzip', note: 'AES key derived via PBKDF2 from wrapped password (neozipkit AE-1)' }
        : {
            method: 'neo-aes256',
            note: 'NeoEncrypt (NEO extra 0x024E); AES-256 via PBKDF2 from wrapped password (neozipkit)',
          },
    created: new Date().toISOString(),
    proVersion: VERSION,
  };
  return {
    password,
    encryptionMethod,
    metadata,
    accessBytes: new TextEncoder().encode(JSON.stringify(metadata, null, 2)),
  };
}

/** Parse ACCESS.NZIP bytes (same validation as `parseAccessMetadata`). */
export function parseAccessMetadataBrowser(raw: Uint8Array | string): AccessControlMetadata {
  const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
  const parsed = JSON.parse(text) as AccessControlMetadata;
  if (!parsed.version || !parsed.scheme || !Array.isArray(parsed.recipients)) {
    throw new Error('Invalid ACCESS.NZIP: missing version, scheme, or recipients');
  }
  for (const r of parsed.recipients) {
    if (!r.identityType || !isIdentityType(r.identityType)) {
      throw new Error(`Invalid ACCESS.NZIP recipient "${r.identity ?? '?'}": unknown or missing identityType`);
    }
    if (!r.wrappedKey || !r.ephemeralPublicKey || !r.keyAlgorithm) {
      throw new Error(`Invalid ACCESS.NZIP recipient "${r.identity}": missing wrapped key fields`);
    }
  }
  return parsed;
}

/**
 * Recover the archive password from ACCESS.NZIP with an X25519 private key.
 * Throws when no recipient entry matches the key.
 */
export async function recoverRecipientPassword(
  accessBytes: Uint8Array | string,
  x25519PrivKey: string | Uint8Array
): Promise<{ password: string; recipient: WrappedRecipient; encryptionMethod: string }> {
  const meta = parseAccessMetadataBrowser(accessBytes);
  const myPub = publicKeyFromPrivateX25519Browser(x25519PrivKey).toLowerCase();
  const match = meta.recipients.find(
    (r) => r.keyAlgorithm === KEY_ALGORITHM_X25519 && r.publicKeyHex.replace(/^0x/, '').toLowerCase() === myPub
  );
  if (!match) throw new Error('This identity key is not a recipient of the archive');
  const pw = await unwrapKeyX25519Browser(x25519PrivKey, match.wrappedKey, match.ephemeralPublicKey);
  return { password: new TextDecoder().decode(pw), recipient: match, encryptionMethod: meta.encryption.method };
}
