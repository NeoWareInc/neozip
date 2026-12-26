import {
  formatDeprecatedZipstampMessage,
  isDeprecatedZipstampServerUrl,
} from '../../src/connection/bootstrap';

describe('Deprecated zipstamp* Token Service host helpers (replaces test-deprecated-zipstamp.ts)', () => {
  it('identifies legacy zipstamp* hostnames while allowing current token-service hosts', () => {
    expect(isDeprecatedZipstampServerUrl('https://zipstamp-git-dev-neoware.vercel.app')).toBe(true);
    expect(isDeprecatedZipstampServerUrl('https://zipstamp.example.com/verify')).toBe(true);
    expect(isDeprecatedZipstampServerUrl('https://zipstamp-dev.neozip.io')).toBe(true);

    expect(isDeprecatedZipstampServerUrl('https://token-service-dev.neozip.io')).toBe(false);
    expect(isDeprecatedZipstampServerUrl('https://testnet.token-service.neozip.io')).toBe(false);
    expect(isDeprecatedZipstampServerUrl('https://token-service.neozip.io')).toBe(false);
    expect(isDeprecatedZipstampServerUrl('')).toBe(false);
    expect(isDeprecatedZipstampServerUrl(undefined)).toBe(false);
  });

  it('formats clear deprecation guidance referencing neozip -ts and --skip-blockchain', () => {
    const url = 'https://zipstamp-git-dev-neoware.vercel.app';
    const msg = formatDeprecatedZipstampMessage(url);
    expect(msg).toContain('deprecated');
    expect(msg).toContain(url);
    expect(msg).toContain('neozip -ts');
    expect(msg).toContain('--skip-blockchain');
  });
});
