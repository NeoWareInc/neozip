import { ByteReader, ByteWriter, FormatError } from '../../src/core/varint';

describe('varint', () => {
  const values = [
    0,
    1,
    127,
    128,
    255,
    300,
    16383,
    16384,
    2 ** 31,
    2 ** 32 + 5,
    Number.MAX_SAFE_INTEGER,
  ];

  test.each(values)('round-trips %d', (v) => {
    const buf = new ByteWriter().varint(v).finish();
    const r = new ByteReader(buf);
    expect(r.varint()).toBe(v);
    expect(r.eof).toBe(true);
  });

  test('uses one byte below 128 and two at 128', () => {
    expect(new ByteWriter().varint(127).finish()).toHaveLength(1);
    expect(new ByteWriter().varint(128).finish()).toHaveLength(2);
  });

  test('rejects negative and unsafe values', () => {
    expect(() => new ByteWriter().varint(-1)).toThrow(RangeError);
    expect(() => new ByteWriter().varint(2 ** 60)).toThrow(RangeError);
    expect(() => new ByteWriter().varint(1.5)).toThrow(RangeError);
  });

  test('detects truncation', () => {
    expect(() => new ByteReader(Buffer.from([0x80])).varint()).toThrow(FormatError);
    expect(() => new ByteReader(Buffer.from([5, 1])).lenBytes()).toThrow(FormatError);
  });

  test('writer grows past its initial size', () => {
    const w = new ByteWriter(2);
    const data = Buffer.alloc(1000, 7);
    w.lenBytes(data).u8(9);
    const r = new ByteReader(w.finish());
    expect(r.lenBytes().equals(data)).toBe(true);
    expect(r.u8()).toBe(9);
  });
});
