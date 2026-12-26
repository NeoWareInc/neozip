import {
  asciiFoldMetaPath,
  entryFilenameEquals,
  findEntryByMetaPaths,
  isMetaInfPath,
  metaPathsEqual,
  TIMESTAMP_NZIP,
  TOKEN_NZIP,
  TOKEN_NZIP_LEGACY,
  TS_SUBMIT_NZIP,
} from '../../src/archive/meta-paths';

describe('META-INF ASCII case-insensitive discovery (replaces test-meta-paths.ts)', () => {
  it('normalizes ASCII case and Windows backslashes in asciiFoldMetaPath', () => {
    expect(asciiFoldMetaPath('META-INF\\TOKEN.NZIP')).toBe('meta-inf/token.nzip');
    expect(asciiFoldMetaPath('Meta-Inf/Timestamp.Nzip')).toBe('meta-inf/timestamp.nzip');
  });

  it('compares canonical and folded metadata paths accurately', () => {
    expect(metaPathsEqual(TOKEN_NZIP, 'meta-inf/token.nzip')).toBe(true);
    expect(entryFilenameEquals('META-INF/Token.NZIP', TOKEN_NZIP)).toBe(true);
    expect(entryFilenameEquals('META-INF/nzip.token', TOKEN_NZIP_LEGACY)).toBe(true);
    expect(entryFilenameEquals('content/TOKEN.NZIP', TOKEN_NZIP)).toBe(false);
  });

  it('detects META-INF prefixes while rejecting regular content paths', () => {
    expect(isMetaInfPath('meta-inf/')).toBe(true);
    expect(isMetaInfPath('Meta-Inf/foo')).toBe(true);
    expect(isMetaInfPath('META-INF/TOKEN.NZIP')).toBe(true);
    expect(isMetaInfPath('content/file.txt')).toBe(false);
    expect(isMetaInfPath('meta-info/file.txt')).toBe(false);
  });

  it('finds folded names and rejects two case variants of one reserved name', () => {
    const folded = { filename: 'meta-inf/timestamp.nzip' };
    const canonical = { filename: TIMESTAMP_NZIP };
    expect(findEntryByMetaPaths([canonical], TIMESTAMP_NZIP, TS_SUBMIT_NZIP)).toBe(canonical);
    expect(() =>
      findEntryByMetaPaths([folded, canonical], TIMESTAMP_NZIP, TS_SUBMIT_NZIP),
    ).toThrow(/malformed archive/);

    const pending = { filename: 'META-INF/ts-submit.nzip' };
    expect(findEntryByMetaPaths([pending], TIMESTAMP_NZIP, TS_SUBMIT_NZIP)).toBe(pending);
    expect(findEntryByMetaPaths([{ filename: 'docs/readme.md' }], TIMESTAMP_NZIP)).toBeNull();
  });
});
