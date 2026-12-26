import { spawnSync } from 'child_process';
import { existsSync, readFileSync, rmSync, statSync } from 'fs';
import { join } from 'path';

const pkg = join(__dirname, '..', '..');
const examples = join(pkg, 'examples');
const outputZip = join(examples, 'output', 'example.zip');
const extracted = join(examples, 'extracted');
const inputs = ['file1.txt', 'file2.txt', 'document.md', 'data.json'];

function runExample(file: string, args: string[] = []) {
  const r = spawnSync(process.execPath, ['--import', 'tsx', join(examples, file), ...args], {
    cwd: examples,
    encoding: 'utf8',
    timeout: 60_000,
  });
  if (r.status !== 0) throw new Error(`${file} exited ${r.status}\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}

describe('examples', () => {
  beforeAll(() => {
    rmSync(join(examples, 'output'), { recursive: true, force: true });
    rmSync(extracted, { recursive: true, force: true });
  });
  afterAll(() => {
    rmSync(join(examples, 'output'), { recursive: true, force: true });
    rmSync(extracted, { recursive: true, force: true });
  });

  it('create-zip.ts writes examples/output/example.zip', () => {
    runExample('create-zip.ts');
    expect(existsSync(outputZip)).toBe(true);
    expect(statSync(outputZip).size).toBeGreaterThan(0);
  });

  it('list-zip.ts lists every input', () => {
    const out = runExample('list-zip.ts', [outputZip]);
    for (const name of inputs) expect(out).toContain(name);
  });

  it('extract-zip.ts restores every input byte-for-byte', () => {
    runExample('extract-zip.ts');
    for (const name of inputs) {
      expect(readFileSync(join(extracted, name))).toEqual(readFileSync(join(examples, 'test-files', name)));
    }
  });

  it('create-zip64.ts runs', () => {
    runExample('create-zip64.ts');
  });
});
