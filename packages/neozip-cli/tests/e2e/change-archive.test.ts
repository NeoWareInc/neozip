import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ZipReaderNode, buildZipBufferSync } from 'neozipkit/node';
import { runCli, useTempDir } from 'neozip-test-kit';
import { setupSuiteIsolation } from './_helpers';

const PROOFS = ['META-INF/TOKEN.NZIP', 'META-INF/TIMESTAMP.NZIP'];
const OLD = new Date(2020, 0, 2, 3, 4, 5);

/** name -> text of every entry, read independently of the CLI. */
function contents(archive: string): Record<string, string> {
  const reader = ZipReaderNode.open(archive);
  try {
    return Object.fromEntries(reader.entries().map((e) => [e.name, reader.readEntry(e.name).toString()]));
  } finally {
    reader.close();
  }
}

describe('changing an archive keeps the entries that are not named', () => {
  setupSuiteIsolation();
  const makeDir = useTempDir('neozip-change-');
  let dir: string;
  let archive: string;
  const put = (name: string, data: string | Buffer, mtime = OLD): string => {
    const file = join(dir, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
    utimesSync(file, mtime, mtime);
    return name;
  };
  const neozip = (...args: string[]) => runCli('neozip', args, { cwd: dir });
  const big = 'big payload '.repeat(100_000);
  const files = { 'a.txt': 'alpha', 'big.bin': big, 'sub/é.txt': 'accent', 'empty.txt': '' };

  beforeEach(() => {
    dir = makeDir();
    archive = join(dir, 'x.nzip');
    for (const [name, data] of Object.entries(files)) put(name, data);
    expect(neozip('-z', 'my comment', archive, ...Object.keys(files)).code).toBe(0);
    expect(contents(archive)).toEqual(files);
  });

  /** Add entries the CLI does not write by itself. */
  function addMembers(...members: Parameters<typeof buildZipBufferSync>[0]): void {
    const old = contents(archive);
    writeFileSync(
      archive,
      buildZipBufferSync([...Object.entries(old).map(([name, data]) => ({ name, data: Buffer.from(data) })), ...members]),
    );
  }

  it('-0 stores files larger than the buffer', () => {
    expect(neozip('-0', join(dir, 's.zip'), 'big.bin', 'a.txt').code).toBe(0);
    expect(contents(join(dir, 's.zip'))).toEqual({ 'big.bin': big, 'a.txt': 'alpha' });
  });

  it.each(['a.txt', 'big.bin', 'empty.txt'])('-d %s leaves every other entry readable', (name) => {
    chmodSync(archive, 0o600);
    const res = neozip('-d', archive, name);
    expect(res.code).toBe(0);
    const { [name as 'a.txt']: _gone, ...rest } = files;
    expect(contents(archive)).toEqual(rest);
    expect(statSync(archive).mode & 0o777).toBe(0o600);
    expect(readFileSync(archive).includes('my comment')).toBe(true);
    expect(neozip('extract', '-o', archive, '-d', join(dir, 'out')).code).toBe(0);
    expect(readFileSync(join(dir, 'out/sub/é.txt'), 'utf8')).toBe('accent');
  });

  it('-d keeps encrypted entries as they are, without the password', () => {
    expect(neozip('-P', 'pw', archive, ...Object.keys(files)).code).toBe(0);
    expect(neozip('-d', archive, 'a.txt').code).toBe(0);
    expect(neozip('extract', '-o', '-P', 'pw', archive, '-d', join(dir, 'out')).code).toBe(0);
    expect(readFileSync(join(dir, 'out/big.bin'), 'utf8')).toBe(big);
  });

  it('-u updates newer files, adds new ones, and keeps the rest', () => {
    put('a.txt', 'alpha 2', new Date(2021, 0, 1));
    put('big.bin', 'changed, but older than the entry', new Date(2019, 0, 1));
    put('new.txt', 'new');
    expect(neozip('-u', archive, 'a.txt', 'big.bin', 'new.txt').code).toBe(0);
    expect(contents(archive)).toEqual({ ...files, 'a.txt': 'alpha 2', 'new.txt': 'new' });
    expect(Object.keys(contents(archive))).toEqual([...Object.keys(files), 'new.txt']);
    expect(readFileSync(archive).includes('my comment')).toBe(true);
  });

  it('-f updates existing entries only, and keeps the rest', () => {
    put('a.txt', 'alpha 2', new Date(2021, 0, 1));
    put('new.txt', 'new');
    expect(neozip('-f', archive, 'a.txt', 'new.txt').code).toBe(0);
    expect(contents(archive)).toEqual({ ...files, 'a.txt': 'alpha 2' });
  });

  it('-u without anything newer leaves the archive untouched', () => {
    const before = readFileSync(archive);
    expect(neozip('-u', archive, ...Object.keys(files)).code).toBe(0);
    expect(readFileSync(archive).equals(before)).toBe(true);
  });

  it('-m deletes only the files that were written to the archive', () => {
    put('a.txt', 'alpha 2', new Date(2021, 0, 1));
    put('new.txt', 'new');
    expect(neozip('-f', '-m', archive, 'a.txt', 'big.bin', 'new.txt').code).toBe(0);
    expect(existsSync(join(dir, 'a.txt'))).toBe(false);
    expect(existsSync(join(dir, 'big.bin'))).toBe(true);
    expect(readFileSync(join(dir, 'new.txt'), 'utf8')).toBe('new');

    put('tree/keep.log', 'log');
    put('tree/deep/t.txt', 'text');
    expect(neozip('-r', '-m', '-x', '*.log', join(dir, 't.zip'), 'tree').code).toBe(0);
    expect(readdirSync(join(dir, 'tree'))).toEqual(['keep.log']);
  });

  it('drops timestamps and tokens when the content changes, not otherwise', () => {
    const meta = PROOFS.map((name) => ({ name, data: Buffer.from('{}'), method: 0 as const }));
    addMembers(...meta, { name: 'META-INF/notes.json', data: Buffer.from('{}') });
    expect(neozip('-d', archive, 'META-INF/notes.json').code).toBe(0);
    expect(Object.keys(contents(archive))).toEqual([...Object.keys(files), ...PROOFS]);
    expect(neozip('-d', archive, 'a.txt').code).toBe(0);
    expect(Object.keys(contents(archive)).filter((n) => n.startsWith('META-INF/'))).toEqual([]);

    addMembers(...meta);
    put('new.txt', 'new');
    expect(neozip('-u', archive, 'new.txt').code).toBe(0);
    expect(Object.keys(contents(archive)).filter((n) => n.startsWith('META-INF/'))).toEqual([]);
    expect(contents(archive)['big.bin']).toBe(big);
  });

  it('refuses an archive it cannot read instead of replacing it', () => {
    const junk = join(dir, 'junk.zip');
    writeFileSync(junk, 'not a zip');
    for (const option of ['-u', '-f', '-d']) {
      expect(neozip(option, junk, 'a.txt').code).not.toBe(0);
      expect(readFileSync(junk, 'utf8')).toBe('not a zip');
    }
  });

  it('refuses pruned archives', () => {
    const pruned = join(dir, 'p.zip');
    const bytes = buildZipBufferSync([{ name: 'a.txt', data: Buffer.from('alpha'), method: 0 }]);
    bytes.writeUInt16LE(208, 8);
    bytes.writeUInt16LE(208, bytes.indexOf(Buffer.from('504b0102', 'hex')) + 10);
    writeFileSync(pruned, bytes);
    for (const option of ['-u', '-d']) {
      const res = neozip(option, pruned, 'a.txt');
      expect(res.code).not.toBe(0);
      expect(res.stderr).toContain('pruned');
      expect(readFileSync(pruned).equals(bytes)).toBe(true);
    }
  });

  it('keeps all entries of an archive with a large central directory', () => {
    const members = Array.from({ length: 12_000 }, (_, i) => ({ name: `d/${i}-${'n'.repeat(40)}`, data: Buffer.from(String(i)), method: 0 as const }));
    writeFileSync(archive, buildZipBufferSync(members));
    expect(neozip('-d', archive, members[5].name).code).toBe(0);
    const names = Object.keys(contents(archive));
    expect(names).toHaveLength(11_999);
    expect(neozip('-u', archive, 'a.txt').code).toBe(0);
    expect(Object.keys(contents(archive))).toEqual([...names, 'a.txt']);
  });
});
