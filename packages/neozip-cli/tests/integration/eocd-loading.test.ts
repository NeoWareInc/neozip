import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildZip, fixture, useTempDir } from 'neozip-test-kit';
import { loadExistingArchiveLarge } from '../../src/neozip/file-operations';

interface CentralDirectoryHeader {
  filename: string;
  compressionMethod: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
}

function parseCentralDirectoryHeaders(inBuffer: Buffer): CentralDirectoryHeader[] {
  const CD_SIGNATURE = 0x02014b50;
  const entries: CentralDirectoryHeader[] = [];
  let offset = 0;

  while (offset <= inBuffer.length - 46) {
    if (inBuffer.readUInt32LE(offset) === CD_SIGNATURE) {
      const compressionMethod = inBuffer.readUInt16LE(offset + 10);
      const crc32 = inBuffer.readUInt32LE(offset + 16);
      const compressedSize = inBuffer.readUInt32LE(offset + 20);
      const uncompressedSize = inBuffer.readUInt32LE(offset + 24);
      const filenameLength = inBuffer.readUInt16LE(offset + 28);
      const extraFieldLength = inBuffer.readUInt16LE(offset + 30);
      const commentLength = inBuffer.readUInt16LE(offset + 32);
      const filename = inBuffer.subarray(offset + 46, offset + 46 + filenameLength).toString('utf8');

      entries.push({
        filename,
        compressionMethod,
        crc32,
        compressedSize,
        uncompressedSize,
      });

      offset += 46 + filenameLength + extraFieldLength + commentLength;
    } else {
      offset += 1;
    }
  }

  return entries;
}

describe('EOCD loading via loadExistingArchiveLarge (replaces test-eocd-loading.ts)', () => {
  const makeDir = useTempDir('neozip-eocd-loading-');

  it('locates EOCD and loads central directory buffer from a sample corpus ZIP built in a temp dir', () => {
    const dir = makeDir();
    const zipPath = join(dir, 'test-sample.zip');
    const names = ['references.txt', 'novel.txt', 'readings.bin', 'messages.txt', 'report.md', 'bitmap.bin'];
    const built = buildZip(
      names.map((name) => ({
        name,
        data: readFileSync(fixture(`sample/${name}`)),
        method: 8 as const,
      })),
    );
    writeFileSync(zipPath, built.data);

    const zip = loadExistingArchiveLarge(zipPath);
    expect(zip).not.toBeNull();

    const inBuffer = (zip as unknown as { inBuffer?: Buffer }).inBuffer;
    expect(Buffer.isBuffer(inBuffer)).toBe(true);
    expect(inBuffer!.readUInt32LE(0)).toBe(0x02014b50);

    const parsed = parseCentralDirectoryHeaders(inBuffer!);
    expect(parsed.length).toBe(names.length);
    expect(parsed.map((e) => e.filename)).toEqual(names);

    const refsEntry = parsed.find((e) => e.filename === 'references.txt')!;
    expect(refsEntry.uncompressedSize).toBe(readFileSync(fixture('sample/references.txt')).length);
    expect(refsEntry.compressedSize).toBeGreaterThan(0);
    expect(refsEntry.compressionMethod).toBe(8);
  });

  it('loads Info-ZIP standard and ZIP64 interop fixtures via loadExistingArchiveLarge', () => {
    const stdZip = loadExistingArchiveLarge(fixture('zip-interop/infozip-test.zip'));
    expect(stdZip).not.toBeNull();
    const stdHeaders = parseCentralDirectoryHeaders(
      (stdZip as unknown as { inBuffer: Buffer }).inBuffer,
    );
    expect(stdHeaders.length).toBeGreaterThan(0);

    const commentZip = loadExistingArchiveLarge(fixture('zip-interop/infozip-archive-comment.zip'));
    expect(commentZip).not.toBeNull();
    const commentHeaders = parseCentralDirectoryHeaders(
      (commentZip as unknown as { inBuffer: Buffer }).inBuffer,
    );
    expect(commentHeaders.length).toBeGreaterThan(0);
  });

  it('loads a freshly created Info-ZIP archive when system zip binary is present', (ctx) => {
    const probe = spawnSync('zip', ['--version'], { stdio: 'pipe' });
    if (probe.error) {
      ctx.skip('Info-ZIP zip binary is not installed on PATH');
      return;
    }

    const dir = makeDir();
    const zipPath = join(dir, 'test-infozip.zip');
    const inputs = [fixture('sample/references.txt'), fixture('sample/report.md'), fixture('sample/compress.c')];
    const created = spawnSync('zip', ['-j', zipPath, ...inputs], {
      cwd: dir,
      encoding: 'utf8',
    });
    expect(created.status).toBe(0);

    const zip = loadExistingArchiveLarge(zipPath);
    expect(zip).not.toBeNull();
    const entries = parseCentralDirectoryHeaders((zip as unknown as { inBuffer: Buffer }).inBuffer);
    expect(entries.length).toBe(3);
    expect(entries.map((e) => e.filename).sort()).toEqual(['compress.c', 'references.txt', 'report.md']);
  });

  it('returns null gracefully when archive does not exist or has no EOCD signature', () => {
    const dir = makeDir();
    expect(loadExistingArchiveLarge(join(dir, 'missing.zip'))).toBeNull();

    const invalidZip = join(dir, 'not-a-zip.zip');
    writeFileSync(invalidZip, 'definitely not a zip file');
    expect(loadExistingArchiveLarge(invalidZip)).toBeNull();
  });
});
