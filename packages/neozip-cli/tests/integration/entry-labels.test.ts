import { encryptionLabel, readPruneRealMethod } from '../../src/archive/entry-labels';

describe('encryptionLabel', () => {
  it.each([
    [{ isEncrypted: false }, null],
    [{ isEncrypted: true }, 'PKZIP'],
    [{ isEncrypted: true, aesVersion: 2 }, 'WinZip AES-256'],
    [{ isEncrypted: true, cmpMethod: 99 }, 'WinZip AES-256'],
    [{ isEncrypted: true, neoCryptoAlgorithm: 1, cmpMethod: 93 }, 'NeoEncrypt AES-256'],
  ])('%j -> %s', (entry, label) => {
    expect(encryptionLabel(entry)).toBe(label);
  });
});

describe('readPruneRealMethod', () => {
  const field = (id: number, data: number[]) => {
    const head = Buffer.alloc(4);
    head.writeUInt16LE(id, 0);
    head.writeUInt16LE(data.length, 2);
    return Buffer.concat([head, Buffer.from(data)]);
  };

  it('finds Extra Field 0x034E after other fields', () => {
    expect(readPruneRealMethod(Buffer.concat([field(0x5455, [0]), field(0x034e, [1, 0, 93, 0])]))).toBe(93);
  });

  it('returns null without the field or for a truncated one', () => {
    expect(readPruneRealMethod(null)).toBeNull();
    expect(readPruneRealMethod(field(0x5455, [0]))).toBeNull();
    expect(readPruneRealMethod(field(0x034e, [1, 0, 93, 0]).subarray(0, 6))).toBeNull();
  });
});
