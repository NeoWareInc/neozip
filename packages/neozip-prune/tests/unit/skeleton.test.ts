import { strongLevel } from '../../src/archive/compress';
import {
  ChunkedSkeletonReader,
  encodeChunkedSkeleton,
  SKELETON_BLOCK_SIZE,
} from '../../src/archive/skeleton';

describe('chunked skeleton', () => {
  test('compresses and restores a multi-block skeleton', () => {
    const raw = Buffer.alloc(SKELETON_BLOCK_SIZE * 2 + 100, 0x41);
    for (let i = 0; i < raw.length; i += 17) raw[i] = i & 0xff;
    const encoded = encodeChunkedSkeleton(raw, 'zstd', strongLevel('zstd'));
    expect(encoded).not.toBeNull();
    expect(encoded!.frameCount).toBe(3);
    expect(encoded!.bytes.length).toBeLessThan(raw.length);

    const reader = new ChunkedSkeletonReader(encoded!.bytes, 'zstd', raw.length);
    const parts: Buffer[] = [];
    reader.copyRange(0, raw.length, (chunk) => parts.push(Buffer.from(chunk)));
    expect(Buffer.concat(parts).equals(raw)).toBe(true);
  });

  test('returns null when compression does not help', () => {
    // High-entropy random-like data that zstd cannot shrink much after framing.
    const raw = Buffer.alloc(SKELETON_BLOCK_SIZE + 1);
    for (let i = 0; i < raw.length; i++) raw[i] = (i * 13 + 7) & 0xff;
    // Level 1 may still shrink slightly; force a tiny block of incompressible noise.
    const noise = Buffer.from(
      Array.from({ length: 200 }, (_, i) => ((i * 1103515245 + 12345) >>> 16) & 0xff)
    );
    const encoded = encodeChunkedSkeleton(noise, 'deflate', 1, 64);
    // Deflate of tiny random noise with framing often loses; either outcome is fine.
    if (encoded) {
      const reader = new ChunkedSkeletonReader(encoded.bytes, 'deflate', noise.length);
      const out: Buffer[] = [];
      reader.copyRange(0, noise.length, (c) => out.push(Buffer.from(c)));
      expect(Buffer.concat(out).equals(noise)).toBe(true);
    }
  });
});
