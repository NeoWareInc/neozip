import {
  findReservedMetaEntry,
  asciiPathEqualsIgnoreCase,
  isMetaInfPath,
  isReservedMetaPath,
  META_TOKEN_NZIP,
  META_TIMESTAMP_NZIP,
  META_TS_SUBMIT_NZIP,
} from '../../../../src/core/constants/MetaPaths';

describe('MetaPaths reserved ACCESS / PRUNE and obsolete OTS', () => {
  it('treats ACCESS.NZIP and PRUNE.NZIP as reserved', async () => {
    const m = await import('../../../../src/core/constants/MetaPaths');
    expect(m.isReservedMetaPath('META-INF/ACCESS.NZIP')).toBe(true);
    expect(m.isReservedMetaPath('meta-inf/prune.nzip')).toBe(true);
    expect(m.canonicalReservedMetaName('meta-inf/access.nzip')).toBe(m.META_ACCESS_NZIP);
    expect(() =>
      m.validateReservedMeta([{ filename: 'META-INF/PRUNE.NZIP' }, { filename: 'meta-inf/Prune.nzip' }])
    ).toThrow(/malformed archive/);
  });

  it('flags obsolete OTS sidecars without reserving them', async () => {
    const m = await import('../../../../src/core/constants/MetaPaths');
    expect(m.isObsoleteOtsMetaPath('META-INF/TIMESTAMP.OTS')).toBe(true);
    expect(m.isObsoleteOtsMetaPath('meta-inf/ts-submit.ots')).toBe(true);
    expect(m.isObsoleteOtsMetaPath('META-INF/TIMESTAMP.NZIP')).toBe(false);
    expect(m.isReservedMetaPath('META-INF/TIMESTAMP.OTS')).toBe(false);
  });
});

describe('MetaPaths (NEOZIP_APPNOTE §2.3)', () => {
  it('folds ASCII case for reserved paths', () => {
    expect(asciiPathEqualsIgnoreCase('META-INF/TOKEN.NZIP', 'meta-inf/token.nzip')).toBe(true);
    expect(isReservedMetaPath('meta-inf/Timestamp.NZIP')).toBe(true);
    expect(isMetaInfPath('Meta-Inf/foo.txt')).toBe(true);
    expect(isMetaInfPath('content/foo.txt')).toBe(false);
  });

  it('folds only A-Z, and treats \\ as /', () => {
    expect(isReservedMetaPath('META-INF/TO\u212AEN.NZIP')).toBe(false); // Kelvin sign
    expect(isReservedMetaPath('META-INF\\token.nzip')).toBe(true);
    expect(isMetaInfPath('meta-inf\\x')).toBe(true);
    expect(isReservedMetaPath('meta-inf/prune/flate.nzfp')).toBe(true);
  });

  it('rejects two entries for the same reserved name', () => {
    const entries = [
      { filename: 'meta-inf/token.nzip' },
      { filename: META_TOKEN_NZIP },
    ];
    expect(() => findReservedMetaEntry(entries, META_TOKEN_NZIP)).toThrow(/malformed archive/);
    // TOKEN.NZIP next to the legacy spelling is two different names
    const both = [{ filename: 'META-INF/NZIP.TOKEN' }, { filename: META_TOKEN_NZIP }];
    expect(findReservedMetaEntry(both, [META_TOKEN_NZIP, 'META-INF/NZIP.TOKEN'])?.filename).toBe(
      META_TOKEN_NZIP
    );
  });

  it('finds timestamp entries case-insensitively with preference order', () => {
    const entries = [{ filename: 'META-INF/ts-submit.nzip' }];
    const hit = findReservedMetaEntry(entries, [META_TIMESTAMP_NZIP, META_TS_SUBMIT_NZIP]);
    expect(hit?.filename).toBe('META-INF/ts-submit.nzip');
  });
});
