import { createHash, randomBytes } from 'crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { basename, join } from 'path';
import { computeMerkleRootV1FromContents } from 'neozipkit';
import {
  IntegrityError,
  PRUNE_ITEM_METHOD,
  createPrunedArchive,
  openPrunedArchive,
  scanZipLayoutFromFile,
  verifyPrunedArchive,
} from '../../src';
import {
  appendStoredEntry,
  isPrunedArchive,
  pruneMerkleLeaves,
  pruneMerkleRoot,
} from '../../src/blockchain';
import { buildZip, fixture } from 'neozip-test-kit';

const list = (sub: string, ext: string) =>
  readdirSync(fixture(sub))
    .filter((f) => f.endsWith(ext))
    .sort()
    .map((f) => fixture(`${sub}/${f}`));
const DOCX = list('office', '.docx');
const PDF = list('pdf', '.pdf');

function standardRoot(paths: string[]): string | null {
  return computeMerkleRootV1FromContents(
    paths.map((p) => ({ path: basename(p), content: readFileSync(p) }))
  );
}

describe('pruned archive Merkle root', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'nzd-merkle-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test('docx root equals the v1 root of the original files', async () => {
    const archive = join(dir, 'docx.nzip');
    const created = await createPrunedArchive(archive, DOCX, { unpack: false });
    expect(created.prunedItems).toBeGreaterThan(0);

    const { root, leaves } = await pruneMerkleRoot(archive);
    expect(root).toBe(standardRoot(DOCX));
    expect(leaves.map((l) => l.path).sort()).toEqual(DOCX.map((p) => basename(p)).sort());
    for (const leaf of leaves) {
      const original = readFileSync(DOCX.find((p) => basename(p) === leaf.path)!);
      expect(leaf.size).toBe(original.length);
      expect(leaf.sha256).toBe(createHash('sha256').update(original).digest('hex'));
      expect(leaf.merkleLeafV1).toBe(
        createHash('sha256')
          .update(Buffer.from([0]))
          .update(original)
          .digest('hex')
      );
    }
  });

  test('mixed docx, pdf and plain files give the same root as a standard archive', async () => {
    const note = join(dir, 'note.txt');
    writeFileSync(note, 'plain note\n'.repeat(200));
    const inputs = [...DOCX.slice(0, 3), PDF[0], note];
    const archive = join(dir, 'mixed.nzip');
    await createPrunedArchive(archive, inputs);
    expect((await pruneMerkleRoot(archive)).root).toBe(standardRoot(inputs));
  });

  test('the root does not depend on how entries are stored', async () => {
    const data = Buffer.from('<w:document>'.repeat(500));
    const deflated = join(dir, 'deflated.zip');
    const stored = join(dir, 'stored.zip');
    writeFileSync(deflated, buildZip([{ name: 'word/document.xml', data, method: 8 }]).data);
    writeFileSync(stored, buildZip([{ name: 'word/document.xml', data, method: 0 }]).data);
    const a = await pruneMerkleRoot(deflated);
    const b = await pruneMerkleRoot(stored);
    expect(a.root).toBe(b.root);
    expect(a.root).toBe(
      computeMerkleRootV1FromContents([{ path: 'word/document.xml', content: data }])
    );
  });

  test('the root changes with the rebuilt bytes, not the stored bytes', async () => {
    const one = join(dir, 'one.zip');
    const two = join(dir, 'two.zip');
    writeFileSync(one, buildZip([{ name: 'a.txt', data: Buffer.from('first'), method: 0 }]).data);
    writeFileSync(two, buildZip([{ name: 'a.txt', data: Buffer.from('other'), method: 0 }]).data);
    expect((await pruneMerkleRoot(one)).root).not.toBe((await pruneMerkleRoot(two)).root);
  });

  test('sidecars and the prune table are not leaves', async () => {
    const archive = join(dir, 'docx.nzip');
    await createPrunedArchive(archive, DOCX);
    const before = await pruneMerkleRoot(archive);
    appendStoredEntry(archive, 'META-INF/TS-SUBMIT.NZIP', Buffer.from('{"digest":"x"}'));
    const after = await pruneMerkleRoot(archive);
    expect(after.root).toBe(before.root);
    expect(after.leaves.some((l) => l.path.toUpperCase().startsWith('META-INF/'))).toBe(false);
    expect((await verifyPrunedArchive(archive)).ok).toBe(true);
  });

  test('a damaged shared part raises an integrity error instead of a root', async () => {
    const archive = join(dir, 'docx.nzip');
    await createPrunedArchive(archive, DOCX, { unpack: false });
    const opened = openPrunedArchive(archive);
    const item = opened.reader.entries().find((e) => e.method === PRUNE_ITEM_METHOD)!;
    opened.close();
    const layout = scanZipLayoutFromFile(archive);
    const member = layout.members.find((m) => m.name === item.name)!;

    const bytes = readFileSync(archive);
    bytes[member.dataStart + Math.floor(member.compressedSize / 2)] ^= 0xff;
    writeFileSync(archive, bytes);

    await expect(pruneMerkleLeaves(archive)).rejects.toBeInstanceOf(IntegrityError);
  });

  test('an archive with no content entries has a null root', async () => {
    const archive = join(dir, 'meta.zip');
    writeFileSync(
      archive,
      buildZip([{ name: 'META-INF/X.NZIP', data: Buffer.from('{}'), method: 0 }]).data
    );
    expect(await pruneMerkleRoot(archive)).toEqual({ root: null, leaves: [] });
  });
});

describe('isPrunedArchive', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'nzd-ispruned-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test('detects prune layouts and rejects everything else', async () => {
    const pruned = join(dir, 'p.nzip');
    await createPrunedArchive(pruned, DOCX.slice(0, 2));
    const plainZip = join(dir, 'plain.zip');
    writeFileSync(plainZip, buildZip([{ name: 'a.txt', data: Buffer.from('a') }]).data);
    const notZip = join(dir, 'x.bin');
    writeFileSync(notZip, randomBytes(512));

    expect(isPrunedArchive(pruned)).toBe(true);
    expect(isPrunedArchive(plainZip)).toBe(false);
    expect(isPrunedArchive(notZip)).toBe(false);
    expect(isPrunedArchive(join(dir, 'missing.nzip'))).toBe(false);
  });
});
