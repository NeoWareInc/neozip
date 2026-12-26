import { fstatSync } from 'fs';
import type { ZipReaderNode } from 'neozipkit/node';
import { FormatError } from '../core/varint';
import { scanZipLayoutFromFd } from '../zip/scan-cd';
import { readPruneMethodExtra } from './manifest';
import { isMetaEntry } from './open';
import type { MemberLocation } from './restore';

/** `META-INF/` names compare ASCII case-insensitively; content names compare exactly. */
function memberKey(name: string): string {
  return isMetaEntry(name) ? name.replace(/[a-z]/g, (c) => c.toUpperCase()) : name;
}

/** Stored-data locations of an archive's entries, looked up by name. */
export class MemberIndex {
  private readonly byKey = new Map<string, MemberLocation>();

  /** Throws {@link FormatError} when a second entry has the same name. */
  add(loc: MemberLocation): void {
    const key = memberKey(loc.name);
    const other = this.byKey.get(key);
    if (other) {
      throw new FormatError(
        other.name === loc.name
          ? `malformed archive: ${loc.name} appears more than once`
          : `malformed archive: ${other.name} and ${loc.name} are the same META-INF entry`
      );
    }
    this.byKey.set(key, loc);
  }

  get(name: string): MemberLocation | undefined {
    return this.byKey.get(memberKey(name));
  }
}

/** Index every entry of an open archive, rejecting ambiguous names. */
export function loadMemberIndex(fd: number, reader: ZipReaderNode): MemberIndex {
  const realMethods = new Map(
    reader.entries().map((e) => [e.name, readPruneMethodExtra(e.centralExtra)] as const)
  );
  const index = new MemberIndex();
  for (const m of scanZipLayoutFromFd(fd, fstatSync(fd).size).members) {
    index.add({
      name: m.name,
      dataStart: m.dataStart,
      compressedSize: m.compressedSize,
      method: m.method,
      crc32: m.crc32,
      realMethod: realMethods.get(m.name) ?? null,
    });
  }
  return index;
}
