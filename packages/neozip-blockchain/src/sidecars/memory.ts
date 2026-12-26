/**
 * In-memory sidecar writer for browsers (APPNOTE §8.4 / §8.6).
 *
 * Same semantics as {@link writeSidecars} but operates on a `Uint8Array`
 * holding the whole archive: only `META-INF/**` members change, every other
 * member (local header + data + data descriptor) is copied byte-for-byte.
 * Replaced sidecars keep their position; new sidecars are appended.
 *
 * No Node built-ins, no `Buffer`, no neozipkit import — safe for any bundler.
 * Zip64 archives are rejected (browser archives are capped well below 4 GiB).
 */

import { TIMESTAMP_NZIP, TOKEN_NZIP, TOKEN_NZIP_LEGACY, TS_SUBMIT_NZIP } from '../constants/metadata';
import {
  PROFILE_TIMESTAMPED,
  PROFILE_TOKENIZED,
  conflictingSidecars,
  hasSidecarName,
  sameSidecarName,
} from './conflicts';

export { conflictingSidecars, PROFILE_TIMESTAMPED, PROFILE_TOKENIZED };

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const MANIFEST = 'META-INF/manifest.json';

/** A sidecar to write (bytes are stored uncompressed). */
export interface MemorySidecar {
  name: string;
  bytes: Uint8Array;
}

export interface MemoryCentralEntry {
  name: string;
  method: number;
  flags: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
  /** Raw central-directory record (46 + name + extra + comment bytes). */
  record: Uint8Array;
}

export interface ParsedMemoryZip {
  entries: MemoryCentralEntry[];
  centralOffset: number;
  comment: Uint8Array;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function view(b: Uint8Array): DataView {
  return new DataView(b.buffer, b.byteOffset, b.byteLength);
}

const utf8 = new TextEncoder();
const utf8d = new TextDecoder();

/** Parse the central directory of an in-memory ZIP (non-Zip64). */
export function parseMemoryZip(zip: Uint8Array): ParsedMemoryZip {
  const dv = view(zip);
  const min = Math.max(0, zip.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = zip.length - 22; i >= min; i--) {
    if (dv.getUint32(i, true) === SIG_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a ZIP archive: end of central directory not found');
  if (eocd >= 20 && dv.getUint32(eocd - 20, true) === SIG_ZIP64_LOCATOR) {
    throw new Error('Zip64 archives are not supported by the in-memory sidecar writer');
  }
  const count = dv.getUint16(eocd + 10, true);
  const cdSize = dv.getUint32(eocd + 12, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  const commentLen = dv.getUint16(eocd + 20, true);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error('Zip64 archives are not supported by the in-memory sidecar writer');
  }

  const entries: MemoryCentralEntry[] = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== SIG_CENTRAL) {
      throw new Error(`Malformed central directory at offset ${p}`);
    }
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const comLen = dv.getUint16(p + 32, true);
    const len = 46 + nameLen + extraLen + comLen;
    entries.push({
      name: utf8d.decode(zip.subarray(p + 46, p + 46 + nameLen)),
      flags: dv.getUint16(p + 8, true),
      method: dv.getUint16(p + 10, true),
      crc32: dv.getUint32(p + 16, true),
      compressedSize: dv.getUint32(p + 20, true),
      uncompressedSize: dv.getUint32(p + 24, true),
      localOffset: dv.getUint32(p + 42, true),
      record: zip.subarray(p, p + len),
    });
    p += len;
  }
  return {
    entries,
    centralOffset: cdOffset,
    comment: zip.subarray(eocd + 22, eocd + 22 + commentLen),
  };
}

/** Local record (header + data + optional descriptor) for each entry, by local offset. */
function localRecords(zip: Uint8Array, parsed: ParsedMemoryZip): Map<MemoryCentralEntry, Uint8Array> {
  const sorted = [...parsed.entries].sort((a, b) => a.localOffset - b.localOffset);
  const out = new Map<MemoryCentralEntry, Uint8Array>();
  const dv = view(zip);
  sorted.forEach((e, i) => {
    if (dv.getUint32(e.localOffset, true) !== SIG_LOCAL) {
      throw new Error(`Missing local header for "${e.name}"`);
    }
    const end = i + 1 < sorted.length ? sorted[i + 1].localOffset : parsed.centralOffset;
    out.set(e, zip.subarray(e.localOffset, end));
  });
  return out;
}

function dosDateTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

function storedMember(name: string, data: Uint8Array, now: Date): { local: Uint8Array; central: Uint8Array } {
  const nameBytes = utf8.encode(name);
  const crc = crc32(data);
  const { time, date } = dosDateTime(now);
  const flags = 0x0800; // EFS: UTF-8 name

  const local = new Uint8Array(30 + nameBytes.length + data.length);
  const lv = view(local);
  lv.setUint32(0, SIG_LOCAL, true);
  lv.setUint16(4, 20, true);
  lv.setUint16(6, flags, true);
  lv.setUint16(8, 0, true);
  lv.setUint16(10, time, true);
  lv.setUint16(12, date, true);
  lv.setUint32(14, crc, true);
  lv.setUint32(18, data.length, true);
  lv.setUint32(22, data.length, true);
  lv.setUint16(26, nameBytes.length, true);
  lv.setUint16(28, 0, true);
  local.set(nameBytes, 30);
  local.set(data, 30 + nameBytes.length);

  const central = new Uint8Array(46 + nameBytes.length);
  const cv = view(central);
  cv.setUint32(0, SIG_CENTRAL, true);
  cv.setUint16(4, 20, true);
  cv.setUint16(6, 20, true);
  cv.setUint16(8, flags, true);
  cv.setUint16(10, 0, true);
  cv.setUint16(12, time, true);
  cv.setUint16(14, date, true);
  cv.setUint32(16, crc, true);
  cv.setUint32(20, data.length, true);
  cv.setUint32(24, data.length, true);
  cv.setUint16(28, nameBytes.length, true);
  central.set(nameBytes, 46);
  return { local, central };
}

function assertMetaInf(name: string): void {
  if (!name.toLowerCase().startsWith('meta-inf/')) {
    throw new Error(`applyMetaSidecarsInMemory: not a META-INF/ path: ${name}`);
  }
}

/**
 * Add / replace / remove `META-INF/` members. Replacements match existing
 * names ASCII case-insensitively and keep the member's position.
 */
export function applyMetaSidecarsInMemory(
  zip: Uint8Array,
  opts: { add?: MemorySidecar[]; remove?: string[]; now?: Date }
): Uint8Array {
  const add = opts.add ?? [];
  const remove = opts.remove ?? [];
  for (const n of [...add.map((a) => a.name), ...remove]) assertMetaInf(n);

  const parsed = parseMemoryZip(zip);
  const records = localRecords(zip, parsed);
  const now = opts.now ?? new Date();

  const pending = new Map(add.map((a) => [a.name, a]));
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  const pushMember = (local: Uint8Array, central: Uint8Array) => {
    const c = central.slice();
    view(c).setUint32(42, offset, true);
    locals.push(local);
    centrals.push(c);
    offset += local.length;
  };

  for (const e of parsed.entries) {
    if (remove.some((r) => sameSidecarName(r, e.name))) continue;
    const replacement = add.find((a) => sameSidecarName(a.name, e.name));
    if (replacement && pending.has(replacement.name)) {
      pending.delete(replacement.name);
      const m = storedMember(replacement.name, replacement.bytes, now);
      pushMember(m.local, m.central);
      continue;
    }
    if (replacement) continue; // duplicate casing of an already-replaced name
    pushMember(records.get(e)!, e.record);
  }
  for (const a of pending.values()) {
    const m = storedMember(a.name, a.bytes, now);
    pushMember(m.local, m.central);
  }

  const cdOffset = offset;
  const cdSize = centrals.reduce((s, c) => s + c.length, 0);
  if (centrals.length > 0xfffe || cdOffset + cdSize > 0xfffffffe) {
    throw new Error('Archive too large for the in-memory sidecar writer (Zip64 required)');
  }
  const eocd = new Uint8Array(22 + parsed.comment.length);
  const ev = view(eocd);
  ev.setUint32(0, SIG_EOCD, true);
  ev.setUint16(8, centrals.length, true);
  ev.setUint16(10, centrals.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdOffset, true);
  ev.setUint16(20, parsed.comment.length, true);
  eocd.set(parsed.comment, 22);

  const out = new Uint8Array(cdOffset + cdSize + eocd.length);
  let p = 0;
  for (const l of locals) {
    out.set(l, p);
    p += l.length;
  }
  for (const c of centrals) {
    out.set(c, p);
    p += c.length;
  }
  out.set(eocd, p);
  return out;
}

/** Read a member's uncompressed bytes (Store, or Deflate via DecompressionStream). */
export async function readMemberInMemory(zip: Uint8Array, name: string): Promise<Uint8Array | null> {
  const parsed = parseMemoryZip(zip);
  const e = parsed.entries.find((x) => sameSidecarName(x.name, name));
  if (!e) return null;
  const dv = view(zip);
  const nameLen = dv.getUint16(e.localOffset + 26, true);
  const extraLen = dv.getUint16(e.localOffset + 28, true);
  const start = e.localOffset + 30 + nameLen + extraLen;
  const raw = zip.subarray(start, start + e.compressedSize);
  if (e.flags & 0x1) throw new Error(`Member "${name}" is encrypted`);
  if (e.method === 0) return raw.slice();
  if (e.method === 8 && typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([raw as BlobPart]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  throw new Error(`Member "${name}" uses unsupported method ${e.method}`);
}

export interface WriteSidecarsInMemoryOptions {
  add?: MemorySidecar[];
  remove?: string[];
  /** Keep `manifest.json` `profiles` in sync (default true; no-op without a manifest). */
  updateProfiles?: boolean;
  now?: Date;
}

/**
 * Browser equivalent of {@link writeSidecars}: drops stale conflicting sidecars,
 * writes `add`, then syncs `manifest.json` `profiles` (`timestamped` / `tokenized`).
 */
export async function writeSidecarsInMemory(
  zip: Uint8Array,
  opts: WriteSidecarsInMemoryOptions
): Promise<Uint8Array> {
  const add = opts.add ?? [];
  const addNames = add.map((a) => a.name);
  const existing = parseMemoryZip(zip).entries.map((e) => e.name);
  const wanted = [...new Set([...(opts.remove ?? []), ...conflictingSidecars(addNames)])];
  const remove = wanted.filter(
    (n) => !hasSidecarName(addNames, n) && hasSidecarName(existing, n)
  );

  let out = add.length > 0 || remove.length > 0
    ? applyMetaSidecarsInMemory(zip, { add, remove, now: opts.now })
    : zip;

  if (opts.updateProfiles === false) return out;
  const touched = [...addNames, ...remove];
  const timestampTouched = hasSidecarName(touched, TS_SUBMIT_NZIP) || hasSidecarName(touched, TIMESTAMP_NZIP);
  const tokenTouched = hasSidecarName(touched, TOKEN_NZIP) || hasSidecarName(touched, TOKEN_NZIP_LEGACY);
  if (!timestampTouched && !tokenTouched) return out;

  const manifestBytes = await readMemberInMemory(out, MANIFEST);
  if (!manifestBytes) return out;
  const names = parseMemoryZip(out).entries.map((e) => e.name);
  const manifest = JSON.parse(utf8d.decode(manifestBytes)) as { profiles?: string[] } & Record<string, unknown>;
  const set = new Set(manifest.profiles ?? []);
  if (timestampTouched) {
    if (hasSidecarName(names, TIMESTAMP_NZIP)) set.add(PROFILE_TIMESTAMPED);
    else set.delete(PROFILE_TIMESTAMPED);
  }
  if (tokenTouched) {
    if (hasSidecarName(names, TOKEN_NZIP) || hasSidecarName(names, TOKEN_NZIP_LEGACY)) set.add(PROFILE_TOKENIZED);
    else set.delete(PROFILE_TOKENIZED);
  }
  const { profiles: _drop, ...rest } = manifest;
  void _drop;
  const next = set.size > 0 ? { ...rest, profiles: [...set] } : rest;
  out = applyMetaSidecarsInMemory(out, {
    add: [{ name: MANIFEST, bytes: utf8.encode(JSON.stringify(next, null, 2) + '\n') }],
    now: opts.now,
  });
  return out;
}

/** JSON sidecar bytes (two-space indent + newline, matching the Node builders). */
export function encodeSidecarJson(meta: object): Uint8Array {
  if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) {
    throw new Error('sidecar metadata must be a JSON object');
  }
  return utf8.encode(JSON.stringify(meta, null, 2) + '\n');
}
