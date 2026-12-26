import * as fs from 'node:fs';
import { join } from 'node:path';
import { useTempDir } from 'neozip-test-kit';

const state = vi.hoisted(() => ({ crossDevicePrefix: '' }));

vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs')>();
  const renameSync: typeof actual.renameSync = (from, to) => {
    if (state.crossDevicePrefix && String(from).startsWith(state.crossDevicePrefix)) {
      throw Object.assign(new Error('EXDEV: cross-device link not permitted'), { code: 'EXDEV' });
    }
    actual.renameSync(from, to);
  };
  return { ...actual, renameSync, default: { ...actual, renameSync } };
});

import { moveFileSync } from '../../src/neozip/utils';

describe('moveFileSync', () => {
  const makeDir = useTempDir('neozip-move-');

  it('replaces the destination when the temp dir is on another filesystem', () => {
    const dir = makeDir();
    fs.mkdirSync(join(dir, 'tmp'));
    fs.mkdirSync(join(dir, 'out'));
    const src = join(dir, 'tmp', 'a.nzip.tmp');
    const dest = join(dir, 'out', 'a.nzip');
    fs.writeFileSync(src, 'new');
    fs.writeFileSync(dest, 'old');
    state.crossDevicePrefix = join(dir, 'tmp');

    moveFileSync(src, dest);

    expect(fs.readFileSync(dest, 'utf8')).toBe('new');
    expect(fs.existsSync(src)).toBe(false);
    expect(fs.readdirSync(join(dir, 'out'))).toEqual(['a.nzip']);
  });

  it('rethrows other errors', () => {
    const dir = makeDir();
    state.crossDevicePrefix = '';
    expect(() => moveFileSync(join(dir, 'missing'), join(dir, 'x'))).toThrow(/ENOENT/);
  });
});
