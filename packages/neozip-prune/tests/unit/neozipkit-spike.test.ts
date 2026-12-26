import { createHash } from 'crypto';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { crc32 } from 'zlib';
import { ZipReaderNode, applyMetaSidecars, writeZipFileSync } from 'neozipkit/node';

// Guards the neozipkit capabilities neozip-prune depends on: raw members with a
// custom compression method, caller-supplied 0x014E, and META-INF sidecars that
// leave other members byte-identical.
describe('neozipkit capabilities', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'nzd-spike-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test('custom method 0xD0 entry plus META-INF sidecar round-trips', async () => {
    const original = Buffer.from('original file bytes '.repeat(50));
    const recipe = Buffer.from('NZP1 payload');
    const digest = createHash('sha256').update(original).digest();
    const extra = Buffer.alloc(4 + 32);
    extra.writeUInt16LE(0x014e, 0);
    extra.writeUInt16LE(32, 2);
    digest.copy(extra, 4);

    const path = join(dir, 'spike.nzip');
    writeZipFileSync(path, [
      {
        name: 'doc.pdf',
        precompressed: {
          method: 0xd0,
          data: recipe,
          crc32: crc32(original) >>> 0,
          uncompressedSize: original.length,
          extra,
        },
      },
    ]);
    await applyMetaSidecars(path, {
      add: [{ name: 'META-INF/PRUNE.NZIP', bytes: Buffer.from('{"format":"neozip-prune"}') }],
    });

    const reader = ZipReaderNode.open(path);
    try {
      const names = reader.entries().map((e) => e.name);
      expect(names).toEqual(['doc.pdf', 'META-INF/PRUNE.NZIP']);
      const entry = reader.getEntry('doc.pdf')!;
      expect(entry.method).toBe(0xd0);
      expect(entry.uncompressedSize).toBe(original.length);
      const raw = reader.readRaw(entry);
      expect(raw.compressed.equals(recipe)).toBe(true);
      expect(raw.crc32 >>> 0).toBe(crc32(original) >>> 0);
      expect(reader.readEntry('META-INF/PRUNE.NZIP').toString()).toContain('neozip-prune');
      expect(() => reader.readEntry(entry)).toThrow();
    } finally {
      reader.close();
    }
  });
});
