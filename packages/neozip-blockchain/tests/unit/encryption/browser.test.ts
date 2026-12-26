/**
 * Browser recipient encryption: wire parity with the Node KeyWrapperX25519 path.
 */

import { x25519 } from '@noble/curves/ed25519';
import { unwrapKeyX25519, wrapKeyX25519 } from '../../../src/encryption/KeyWrapperX25519';
import { parseAccessMetadata } from '../../../src/encryption/AccessMetadata';
import {
  buildRecipientAccess,
  bytesToHex,
  KEY_ALGORITHM_X25519,
  publicKeyFromPrivateX25519Browser,
  recoverRecipientPassword,
  unwrapKeyX25519Browser,
  wrapKeyX25519Browser,
  x25519RawFromSpkiBase64,
} from '../../../src/encryption/browser';

function keypair() {
  const priv = x25519.utils.randomPrivateKey();
  return { privHex: bytesToHex(priv), pubHex: bytesToHex(x25519.getPublicKey(priv)) };
}

describe('browser X25519 key wrap', () => {
  it('browser wrap -> Node unwrap', async () => {
    const k = keypair();
    const w = await wrapKeyX25519Browser(k.pubHex, new TextEncoder().encode('secret-pw'));
    expect(w.keyAlgorithm).toBe(KEY_ALGORITHM_X25519);
    const out = unwrapKeyX25519(k.privHex, w.ciphertext, w.ephemeralPublicKey);
    expect(out.toString('utf8')).toBe('secret-pw');
  });

  it('Node wrap -> browser unwrap', async () => {
    const k = keypair();
    const w = wrapKeyX25519(k.pubHex, Buffer.from('another-pw'));
    const out = await unwrapKeyX25519Browser(k.privHex, w.ciphertext, w.ephemeralPublicKey);
    expect(new TextDecoder().decode(out)).toBe('another-pw');
  });

  it('rejects tampered ciphertext', async () => {
    const k = keypair();
    const w = await wrapKeyX25519Browser(k.pubHex, new TextEncoder().encode('x'));
    const raw = Buffer.from(w.ciphertext, 'base64');
    raw[raw.length - 1] ^= 1;
    await expect(
      unwrapKeyX25519Browser(k.privHex, raw.toString('base64'), w.ephemeralPublicKey)
    ).rejects.toThrow();
  });

  it('derives public key and reads SPKI', () => {
    const k = keypair();
    expect(publicKeyFromPrivateX25519Browser(k.privHex)).toBe(k.pubHex);
    const spki = Buffer.concat([
      Buffer.from('302a300506032b656e032100', 'hex'),
      Buffer.from(k.pubHex, 'hex'),
    ]).toString('base64');
    expect(x25519RawFromSpkiBase64(spki)).toBe(k.pubHex);
  });
});

describe('buildRecipientAccess / recoverRecipientPassword', () => {
  it('round-trips and is parseable by the Node AccessMetadata parser', async () => {
    const alice = keypair();
    const bob = keypair();
    const access = await buildRecipientAccess([
      { identity: 'alice@example.com', identityType: 'zipstamp', address: '', publicKeyHex: alice.pubHex, keyFormat: 'x25519' },
      { identity: 'bob@example.com', identityType: 'zipstamp', address: '', publicKeyHex: bob.pubHex, keyFormat: 'x25519' },
    ]);
    expect(access.password).toMatch(/^[0-9a-f]{64}$/);
    const nodeParsed = parseAccessMetadata(Buffer.from(access.accessBytes));
    expect(nodeParsed.recipients).toHaveLength(2);
    expect(nodeParsed.encryption.method).toBe('neo-aes256');

    const r = await recoverRecipientPassword(access.accessBytes, bob.privHex);
    expect(r.password).toBe(access.password);
    expect(r.recipient.identity).toBe('bob@example.com');

    const outsider = keypair();
    await expect(recoverRecipientPassword(access.accessBytes, outsider.privHex)).rejects.toThrow(/not a recipient/);
  });

  it('rejects mixed identity types', async () => {
    const a = keypair();
    await expect(
      buildRecipientAccess([
        { identity: 'a', identityType: 'zipstamp', address: '', publicKeyHex: a.pubHex, keyFormat: 'x25519' },
        { identity: 'b', identityType: 'address', address: '0x0', publicKeyHex: a.pubHex, keyFormat: 'x25519' },
      ])
    ).rejects.toThrow(/same identityType/);
  });
});
