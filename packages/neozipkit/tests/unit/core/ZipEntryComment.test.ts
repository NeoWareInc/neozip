import ZipEntry from '../../../src/core/ZipEntry';
import { CENTRAL_DIR } from '../../../src/core/constants/Headers';
import { makeOriginExtra } from '../../../src/core/origin/OriginExtra';

describe('ZipEntry central-directory comment layout (APPNOTE 4.3.12)', () => {
  function entryWithCommentAndExtra(): ZipEntry {
    const entry = new ZipEntry('docs/readme.txt', 'entry comment ✓', false);
    entry.uncompressedSize = 10;
    entry.compressedSize = 10;
    entry.crc = 0x1234;
    entry.cmpMethod = 0;
    entry.localHdrOffset = 0;
    entry.isUpdated = true;
    entry.additionalExtra = makeOriginExtra({ uri: 'https://example.org/a.pdf', size: 3 });
    return entry;
  }

  test('writes name, then extra field, then comment', () => {
    const central = entryWithCommentAndExtra().centralDirEntry();
    const fnameLen = central.readUInt16LE(CENTRAL_DIR.FNAME_LEN);
    const extraLen = central.readUInt16LE(CENTRAL_DIR.EXTRA_LEN);
    const comLen = central.readUInt16LE(CENTRAL_DIR.COMMENT_LEN);
    expect(extraLen).toBeGreaterThan(0);
    const commentStart = CENTRAL_DIR.SIZE + fnameLen + extraLen;
    expect(central.toString('utf8', commentStart, commentStart + comLen)).toBe('entry comment ✓');
    expect(central.length).toBe(commentStart + comLen);
  });

  test('round-trips comment and extra through readZipEntry', () => {
    const central = entryWithCommentAndExtra().centralDirEntry();
    const parsed = new ZipEntry(null, null, false);
    const rest = parsed.readZipEntry(central);
    expect(parsed.comment).toBe('entry comment ✓');
    expect(parsed.filename).toBe('docs/readme.txt');
    expect(rest.length).toBe(0);
  });
});
