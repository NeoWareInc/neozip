/**
 * In-memory sidecar writer: parity with the Node writeSidecars path.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ZipReaderNode } from 'neozipkit/node';
import { buildZipwikiFixture, DOC_TEXT } from 'neozip-test-kit';
import {
  applyMetaSidecarsInMemory,
  encodeSidecarJson,
  parseMemoryZip,
  readMemberInMemory,
  writeSidecarsInMemory,
} from '../../src/sidecars/memory';

const SUBMIT = 'META-INF/TS-SUBMIT.NZIP';
const TIMESTAMP = 'META-INF/TIMESTAMP.NZIP';
const TOKEN = 'META-INF/TOKEN.NZIP';

function withReader<T>(zip: Uint8Array, fn: (r: ZipReaderNode, file: string) => T): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nz-mem-'));
  const file = path.join(dir, 'a.zipwiki');
  fs.writeFileSync(file, zip);
  const r = ZipReaderNode.open(file);
  try {
    return fn(r, file);
  } finally {
    r.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function toBytes(b: Buffer): Uint8Array {
  return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
}

async function profiles(zip: Uint8Array): Promise<string[]> {
  const m = await readMemberInMemory(zip, 'META-INF/manifest.json');
  return (JSON.parse(new TextDecoder().decode(m!)) as { profiles?: string[] }).profiles ?? [];
}

describe('applyMetaSidecarsInMemory', () => {
  it('adds a sidecar that ZipReaderNode reads back, leaving other members intact', () => {
    const src = toBytes(buildZipwikiFixture());
    const before = parseMemoryZip(src).entries.map((e) => e.name);
    const meta = { digest: 'cd'.repeat(32), status: 'pending' };
    const out = applyMetaSidecarsInMemory(src, { add: [{ name: SUBMIT, bytes: encodeSidecarJson(meta) }] });
    const after = parseMemoryZip(out).entries.map((e) => e.name);
    expect(after).toEqual([...before, SUBMIT]);
    withReader(out, (r) => {
      for (const name of after) expect(() => r.readEntry(name)).not.toThrow();
      expect(JSON.parse(r.readEntry(SUBMIT).toString('utf8'))).toEqual(meta);
    });
  });

  it('replaces in place (case-insensitive) and removes', () => {
    const src = toBytes(buildZipwikiFixture());
    const one = applyMetaSidecarsInMemory(src, {
      add: [{ name: TOKEN, bytes: encodeSidecarJson({ tokenId: '1' }) }],
    });
    const two = applyMetaSidecarsInMemory(one, {
      add: [{ name: 'meta-inf/token.nzip', bytes: encodeSidecarJson({ tokenId: '2' }) }],
    });
    const names = parseMemoryZip(two).entries.map((e) => e.name);
    expect(names.filter((n) => n.toLowerCase() === TOKEN.toLowerCase())).toHaveLength(1);
    const three = applyMetaSidecarsInMemory(two, { remove: [TOKEN] });
    expect(parseMemoryZip(three).entries.map((e) => e.name.toLowerCase())).not.toContain(TOKEN.toLowerCase());
  });

  it('rejects non META-INF paths', () => {
    const src = toBytes(buildZipwikiFixture());
    expect(() =>
      applyMetaSidecarsInMemory(src, { add: [{ name: 'evil.txt', bytes: new Uint8Array(1) }] })
    ).toThrow(/not a META-INF/);
  });
});

describe('writeSidecarsInMemory', () => {
  it('drops conflicting sidecars and syncs manifest profiles', async () => {
    const src = toBytes(buildZipwikiFixture());
    const submitted = await writeSidecarsInMemory(src, {
      add: [{ name: SUBMIT, bytes: encodeSidecarJson({ digest: 'aa'.repeat(32) }) }],
    });
    const confirmed = await writeSidecarsInMemory(submitted, {
      add: [{ name: TIMESTAMP, bytes: encodeSidecarJson({ digest: 'aa'.repeat(32), status: 'confirmed' }) }],
    });
    const names = parseMemoryZip(confirmed).entries.map((e) => e.name);
    expect(names).toContain(TIMESTAMP);
    expect(names).not.toContain(SUBMIT);
    expect(await profiles(confirmed)).toContain('timestamped');

    const resubmitted = await writeSidecarsInMemory(confirmed, {
      add: [{ name: SUBMIT, bytes: encodeSidecarJson({ digest: 'bb'.repeat(32) }) }],
    });
    const n2 = parseMemoryZip(resubmitted).entries.map((e) => e.name);
    expect(n2).not.toContain(TIMESTAMP);
    expect(await profiles(resubmitted)).not.toContain('timestamped');
    expect(await profiles(resubmitted)).toContain('zipwiki');
  });

  it('readMemberInMemory reads stored members', async () => {
    const src = toBytes(buildZipwikiFixture({ stored: true }));
    const names = parseMemoryZip(src).entries.map((e) => e.name);
    const doc = names.find((n) => !n.startsWith('META-INF/') && !n.endsWith('/'));
    expect(doc).toBeDefined();
    const bytes = await readMemberInMemory(src, doc!);
    expect(bytes).not.toBeNull();
    withReader(src, (r) => {
      expect(Buffer.from(bytes!).equals(r.readEntry(doc!))).toBe(true);
    });
    const docBytes = await readMemberInMemory(src, 'doc.txt');
    expect(Buffer.from(docBytes!).equals(Buffer.from(DOC_TEXT))).toBe(true);
  });
});
