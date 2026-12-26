import { encodeZlibStream, verifiedRawDeflate } from '../../src/pdf/flate';
import {
  DecodedFlatePack,
  encodeFlatePack,
  encodeSolidPack,
  FlateChunkStore,
  FLATE_PACK_VERSION_V2,
} from '../../src/archive/flate-pack';
import {
  matchRawDeflate,
  rawDeflateWithPreset,
  ZLIB_EXACT_PRESETS,
} from '../../src/flate/zlib-exact';
import { preflateAvailable, preflateDecode } from '../../src/flate/preflate';
import { ByteWriter } from '../../src/core/varint';
import { createHash, randomBytes } from 'crypto';
import { deflateRawSync, zstdCompressSync } from 'zlib';

describe('PDF Flate preset', () => {
  test('the pinned preset reproduces a stream it wrote, and rejects other bytes', () => {
    const inflated = Buffer.from('BT /F1 12 Tf (Hello Florida) Tj ET '.repeat(40));
    const body = encodeZlibStream(inflated);
    const verified = verifiedRawDeflate(body);
    expect(verified).not.toBeNull();
    expect(verified!.inflated.equals(inflated)).toBe(true);
    expect(body.subarray(2, 2 + verified!.deflateLength).length).toBe(verified!.deflateLength);
    expect(verifiedRawDeflate(Buffer.from('not a zlib stream'))).toBeNull();
    // pako mutates options; a later wrapped encode must still carry a zlib header.
    const again = encodeZlibStream(inflated);
    expect(verifiedRawDeflate(again)?.inflated.equals(inflated)).toBe(true);
  });

  test('the pack round-trips chunk bytes by SHA-256', () => {
    const store = new FlateChunkStore();
    const a = store.add(Buffer.from('a'.repeat(300)));
    const b = store.add(Buffer.from('b'.repeat(400)));
    expect(store.add(Buffer.from('a'.repeat(300))).fresh).toBe(false);
    const decoded = new DecodedFlatePack(encodeFlatePack(store.chunks));
    expect(decoded.get(a.id)!.equals(Buffer.from('a'.repeat(300)))).toBe(true);
    expect(decoded.get(b.id)!.equals(Buffer.from('b'.repeat(400)))).toBe(true);
    expect(store.chunks).toHaveLength(2);
  });

  test('NZFP v2 solid pack round-trips by SHA-256 with random access', () => {
    const store = new FlateChunkStore();
    const a = store.add(Buffer.from('xml-'.repeat(100)), { className: 'xml', sortKey: 'a' });
    const b = store.add(Buffer.from('font-'.repeat(100)), { className: 'font', sortKey: 'b' });
    const packed = encodeSolidPack(store.chunks, { blockSize: 256 });
    const decoded = new DecodedFlatePack(packed);
    expect(decoded.version).toBe(FLATE_PACK_VERSION_V2);
    expect(decoded.get(a.id)!.equals(Buffer.from('xml-'.repeat(100)))).toBe(true);
    expect(decoded.get(b.id)!.equals(Buffer.from('font-'.repeat(100)))).toBe(true);
  });

  test('NZFP v2 stores a block raw when zstd does not make it shorter', () => {
    const noise = randomBytes(300);
    const text = Buffer.from('xml-'.repeat(200));
    const raw = new FlateChunkStore();
    const only = raw.add(noise);
    const rawPack = encodeSolidPack(raw.chunks);
    expect(rawPack[5]).toBe(0);
    expect(rawPack.includes(noise)).toBe(true);
    expect(new DecodedFlatePack(rawPack).get(only.id)!.equals(noise)).toBe(true);

    const mixed = new FlateChunkStore();
    const a = mixed.add(text, { className: 'xml' });
    const b = mixed.add(noise, { className: 'media' });
    const mixedPack = encodeSolidPack(mixed.chunks, { blockSize: 256 });
    expect(mixedPack[5]).toBe(1);
    const decoded = new DecodedFlatePack(mixedPack);
    expect(decoded.get(a.id)!.equals(text)).toBe(true);
    expect(decoded.get(b.id)!.equals(noise)).toBe(true);

    // Without the zstd flag a block must hold its raw bytes.
    mixedPack[5] = 0;
    expect(() => new DecodedFlatePack(mixedPack).get(a.id)).toThrow(/invalid stored length/);
  });

  test.each(['longer than', 'as long as'])('NZFP v2 reads an older block whose zstd frame is %s its data', (kind) => {
    // A few repeated bytes offset the frame header, so some padding gives an equal length
    const candidates = kind === 'longer than' ? [0] : Array.from({ length: 200 }, (_, i) => i);
    const base = randomBytes(300);
    const noise = candidates
      .map((n) => Buffer.concat([base, Buffer.alloc(n, 7)]))
      .find((data) => {
        const length = zstdCompressSync(data).length;
        return kind === 'longer than' ? length > data.length : length === data.length;
      })!;
    expect(noise).toBeDefined();
    const id = createHash('sha256').update(noise).digest();
    const frame = zstdCompressSync(noise);
    const w = new ByteWriter();
    w.bytes(Buffer.from('NZFP')).u8(2).u8(1).varint(1).varint(noise.length).varint(frame.length);
    w.varint(1).bytes(id).varint(noise.length).varint(0).varint(0).bytes(frame);
    expect(new DecodedFlatePack(w.finish()).get(id)!.equals(noise)).toBe(true);
  });

  test('zlib-exact finds a reproducing preset for every preset output', () => {
    const inflated = Buffer.from('stock zlib payload '.repeat(80));
    for (const preset of ZLIB_EXACT_PRESETS) {
      const raw = rawDeflateWithPreset(inflated, preset.id);
      const match = matchRawDeflate(raw);
      expect(match).not.toBeNull();
      // Short payloads can match an earlier preset; the chosen one must rebuild exactly.
      expect(rawDeflateWithPreset(match!.inflated, match!.presetId).equals(raw)).toBe(true);
      expect(match!.inflated.equals(inflated)).toBe(true);
    }
  });

  test('preflate WASM round-trips when available', () => {
    if (!preflateAvailable()) return;
    const inflated = Buffer.from('office-like content '.repeat(200));
    const raw = deflateRawSync(inflated);
    const decoded = preflateDecode(raw);
    expect(decoded.inflated.equals(inflated)).toBe(true);
    expect(decoded.reconBlob.length).toBeGreaterThan(0);
  });
});
