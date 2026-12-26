import { execFileSync, spawnSync } from 'child_process';
import { randomBytes } from 'crypto';
import fs, { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { syncBuiltinESMExports } from 'module';
import { tmpdir } from 'os';
import { join } from 'path';
import { ZipReaderNode } from 'neozipkit/node';
import { appendStoredEntry, removeTrailingEntries, writeProofSidecars } from '../../src/blockchain';
import { buildZip } from 'neozip-test-kit';

const hasUnzip = spawnSync('unzip', ['-v']).status === 0;
const big = randomBytes(300_000);

function names(file: string): string[] {
  const reader = ZipReaderNode.open(file);
  try {
    return reader.entries().map((e) => e.name);
  } finally {
    reader.close();
  }
}

function read(file: string, name: string): Buffer {
  const reader = ZipReaderNode.open(file);
  try {
    return reader.readEntry(reader.getEntry(name)!);
  } finally {
    reader.close();
  }
}

function unzipTest(file: string): void {
  if (!hasUnzip) return;
  expect(execFileSync('unzip', ['-t', file], { encoding: 'utf8' })).toMatch(/No errors detected/);
}

describe('in-place sidecar append', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'nzd-append-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function makeZip(name: string, opts: { zip64?: boolean; comment?: string } = {}): string {
    const file = join(dir, name);
    writeFileSync(
      file,
      buildZip(
        [
          { name: 'one.txt', data: Buffer.from('first file'), method: 0 },
          { name: 'folder/big.bin', data: big, method: 0 },
        ],
        opts
      ).data
    );
    return file;
  }

  test('adds an entry and leaves every earlier byte in place', () => {
    const file = makeZip('add.zip');
    const before = readFileSync(file);
    const cdOffset = before.readUInt32LE(before.length - 22 + 16);

    appendStoredEntry(file, 'META-INF/TOKEN.NZIP', Buffer.from('{"tokenId":"7"}'));

    expect(names(file)).toEqual(['one.txt', 'folder/big.bin', 'META-INF/TOKEN.NZIP']);
    expect(read(file, 'META-INF/TOKEN.NZIP').toString()).toBe('{"tokenId":"7"}');
    expect(read(file, 'folder/big.bin').equals(big)).toBe(true);
    expect(readFileSync(file).subarray(0, cdOffset).equals(before.subarray(0, cdOffset))).toBe(
      true
    );
    unzipTest(file);
  });

  test('replaces trailing sidecars in place', () => {
    const file = makeZip('replace.zip');
    appendStoredEntry(file, 'META-INF/TS-SUBMIT.NZIP', Buffer.from('pending'));
    appendStoredEntry(file, 'META-INF/TIMESTAMP.NZIP', Buffer.from('confirmed'), [
      'META-INF/TS-SUBMIT.NZIP',
    ]);
    expect(names(file)).toEqual(['one.txt', 'folder/big.bin', 'META-INF/TIMESTAMP.NZIP']);

    appendStoredEntry(file, 'META-INF/TIMESTAMP.NZIP', Buffer.from('again'));
    expect(names(file).filter((n) => n === 'META-INF/TIMESTAMP.NZIP')).toHaveLength(1);
    expect(read(file, 'META-INF/TIMESTAMP.NZIP').toString()).toBe('again');
    unzipTest(file);
  });

  test('refuses to replace an entry that is not at the end and leaves the file untouched', () => {
    const file = makeZip('middle.zip');
    const before = readFileSync(file);
    expect(() => appendStoredEntry(file, 'new.txt', Buffer.from('x'), ['one.txt'])).toThrow(
      /not at the end/
    );
    expect(readFileSync(file).equals(before)).toBe(true);
  });

  test('keeps the archive comment and the central-directory records byte-for-byte', () => {
    const file = makeZip('comment.zip', { comment: 'archive comment' });
    const before = readFileSync(file);
    const cdOffset = before.readUInt32LE(before.length - 22 - 'archive comment'.length + 16);
    const cdSize = before.readUInt32LE(before.length - 22 - 'archive comment'.length + 12);
    const records = before.subarray(cdOffset, cdOffset + cdSize);

    appendStoredEntry(file, 'META-INF/TOKEN.NZIP', Buffer.from('{}'));

    const after = readFileSync(file);
    expect(after.includes(records)).toBe(true);
    expect(after.subarray(after.length - 'archive comment'.length).toString()).toBe(
      'archive comment'
    );
  });

  test('works on ZIP64 archives and keeps them ZIP64', () => {
    const file = makeZip('zip64.zip', { zip64: true });
    appendStoredEntry(file, 'META-INF/TS-SUBMIT.NZIP', Buffer.from('zip64 ok'));
    expect(names(file)).toEqual(['one.txt', 'folder/big.bin', 'META-INF/TS-SUBMIT.NZIP']);
    expect(read(file, 'META-INF/TS-SUBMIT.NZIP').toString()).toBe('zip64 ok');
    const bytes = readFileSync(file);
    expect(bytes.readUInt32LE(bytes.length - 22 - 20)).toBe(0x07064b50);

    appendStoredEntry(file, 'META-INF/TIMESTAMP.NZIP', Buffer.from('upgraded'), [
      'META-INF/TS-SUBMIT.NZIP',
    ]);
    expect(names(file)).toEqual(['one.txt', 'folder/big.bin', 'META-INF/TIMESTAMP.NZIP']);
    unzipTest(file);
  });

  test('rolls the tail back when the write fails', () => {
    const file = makeZip('rollback.zip');
    appendStoredEntry(file, 'META-INF/TS-SUBMIT.NZIP', Buffer.from('pending'));
    const before = readFileSync(file);

    const spy = vi.spyOn(fs, 'fsyncSync').mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    syncBuiltinESMExports();
    try {
      expect(() =>
        appendStoredEntry(file, 'META-INF/TIMESTAMP.NZIP', Buffer.from('confirmed'), [
          'META-INF/TS-SUBMIT.NZIP',
        ])
      ).toThrow(/disk full/);
    } finally {
      spy.mockRestore();
      syncBuiltinESMExports();
    }
    expect(readFileSync(file).equals(before)).toBe(true);
    expect(names(file)).toEqual(['one.txt', 'folder/big.bin', 'META-INF/TS-SUBMIT.NZIP']);
  });

  test('rejects files that are not ZIP archives without changing them', () => {
    const file = join(dir, 'not-a-zip.bin');
    writeFileSync(file, randomBytes(4096));
    const before = readFileSync(file);
    expect(() => appendStoredEntry(file, 'x', Buffer.from('x'))).toThrow(/Not a ZIP/);
    expect(readFileSync(file).equals(before)).toBe(true);
  });

  test('removeTrailingEntries drops trailing entries and ignores missing names', () => {
    const file = makeZip('remove.zip');
    appendStoredEntry(file, 'META-INF/TS-SUBMIT.NZIP', Buffer.from('pending'));
    removeTrailingEntries(file, ['META-INF/ts-submit.nzip', 'META-INF/NOPE.NZIP']);
    expect(names(file)).toEqual(['one.txt', 'folder/big.bin']);
    const before = readFileSync(file);
    removeTrailingEntries(file, ['META-INF/NOPE.NZIP']);
    expect(readFileSync(file).equals(before)).toBe(true);
    unzipTest(file);
  });
});

describe('writeProofSidecars conflict rules', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'nzd-sidecars-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const sidecar = (name: string) => ({
    name: `META-INF/${name}`,
    bytes: Buffer.from(`{"n":"${name}"}`),
  });
  function fresh(): string {
    const file = join(dir, `${Math.random().toString(36).slice(2)}.zip`);
    writeFileSync(file, buildZip([{ name: 'a.txt', data: Buffer.from('a'), method: 0 }]).data);
    return file;
  }

  test('submit, then timestamp, then token follow the lifecycle rules', () => {
    const file = fresh();
    writeProofSidecars(file, { add: [sidecar('TS-SUBMIT.NZIP')] });
    expect(names(file)).toEqual(['a.txt', 'META-INF/TS-SUBMIT.NZIP']);

    writeProofSidecars(file, { add: [sidecar('TIMESTAMP.NZIP')] });
    expect(names(file)).toEqual(['a.txt', 'META-INF/TIMESTAMP.NZIP']);

    writeProofSidecars(file, { add: [sidecar('TOKEN.NZIP')] });
    expect(names(file)).toEqual(['a.txt', 'META-INF/TIMESTAMP.NZIP', 'META-INF/TOKEN.NZIP']);

    writeProofSidecars(file, { add: [sidecar('TS-SUBMIT.NZIP')] });
    expect(names(file)).toEqual(['a.txt', 'META-INF/TS-SUBMIT.NZIP']);
  });

  test('remove only', () => {
    const file = fresh();
    writeProofSidecars(file, { add: [sidecar('TS-SUBMIT.NZIP')] });
    writeProofSidecars(file, { remove: ['META-INF/TS-SUBMIT.NZIP'] });
    expect(names(file)).toEqual(['a.txt']);
  });
});
