import { createHash as nodeCreateHash } from 'crypto';
// @ts-expect-error — plain JS module without type declarations
import { createHash, subtleDigest } from '../../../src/browser/crypto-browser-shim.js';

function nodeHex(algo: string, ...chunks: Buffer[]): string {
  const h = nodeCreateHash(algo);
  for (const c of chunks) h.update(c);
  return h.digest('hex');
}

describe('crypto-browser-shim createHash', () => {
  const sizes = [0, 1, 55, 56, 63, 64, 65, 119, 120, 127, 128, 1000, 70_000];

  test.each(sizes)('sha256 matches Node for %i bytes (sync)', (n) => {
    const data = Buffer.alloc(n);
    for (let i = 0; i < n; i++) data[i] = (i * 31 + 7) & 0xff;
    const out = createHash('sha256').update(data).digest('hex');
    expect(typeof out).toBe('string');
    expect(out).toBe(nodeHex('sha256', data));
  });

  test('sha256 incremental updates across block boundaries match one-shot', () => {
    const a = Buffer.alloc(37, 1);
    const b = Buffer.alloc(91, 2);
    const c = Buffer.alloc(200, 3);
    const out = createHash('sha256').update(a).update(b).update(c).digest();
    expect(Buffer.isBuffer(out)).toBe(true);
    expect(out.toString('hex')).toBe(nodeHex('sha256', a, b, c));
  });

  test('sha256 accepts strings and base64 output', () => {
    expect(createHash('sha256').update('hello').digest('base64')).toBe(
      nodeCreateHash('sha256').update('hello').digest('base64')
    );
  });

  test('sha1 matches Node', () => {
    const data = Buffer.from('neozip '.repeat(50));
    expect(createHash('sha1').update(data).digest('hex')).toBe(nodeHex('sha1', data));
  });

  test('rejects unsupported algorithms', () => {
    expect(() => createHash('md5')).toThrow(/does not support/);
  });

  test('subtleDigest matches sync sha256', async () => {
    const data = Buffer.from('subtle digest parity');
    const out = await subtleDigest('sha256', data);
    expect(out.toString('hex')).toBe(nodeHex('sha256', data));
  });
});
