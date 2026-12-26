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
import { deflateRawSync } from 'zlib';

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
