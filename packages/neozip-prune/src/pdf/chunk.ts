/**
 * FastCDC (Xia et al., 2016) with the gear table fixed in the original pruner.
 * Used only on inflated font programs, whose subsetted bodies share pieces
 * but almost never the whole stream. Content streams are one piece each:
 * page text from this producer barely repeats inside a stream.
 */

const FINE = { minSize: 256, avgSize: 1024, maxSize: 8192 };

const GEAR: Uint32Array = (() => {
  const table = new Uint32Array(256);
  let state = 0x9e3779b9;
  for (let i = 0; i < 256; i++) {
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    table[i] = (z ^ (z >>> 16)) >>> 0;
  }
  return table;
})();

function highMask(bits: number): number {
  if (bits <= 0) return 0;
  if (bits >= 32) return 0xffffffff;
  return (((1 << bits) - 1) << (32 - bits)) >>> 0;
}

function cdcCut(data: Uint8Array, start: number, end: number): number {
  const n = end - start;
  if (n <= FINE.minSize) return n;
  const bits = Math.round(Math.log2(FINE.avgSize));
  const maskS = highMask(bits + 2);
  const maskL = highMask(bits - 2);
  const limit = Math.min(n, FINE.maxSize);
  const normal = Math.min(FINE.avgSize, limit);
  let h = 0;
  let i = FINE.minSize;
  for (; i < normal; i++) {
    h = ((h << 1) + GEAR[data[start + i]]) >>> 0;
    if ((h & maskS) === 0) return i + 1;
  }
  for (; i < limit; i++) {
    h = ((h << 1) + GEAR[data[start + i]]) >>> 0;
    if ((h & maskL) === 0) return i + 1;
  }
  return limit;
}

/** End offsets of each fine chunk in `data`, covering the whole buffer. */
export function fineChunkEnds(data: Uint8Array): number[] {
  const ends: number[] = [];
  let pos = 0;
  while (pos < data.length) {
    pos += cdcCut(data, pos, data.length);
    ends.push(pos);
  }
  return ends;
}
