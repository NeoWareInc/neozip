import { FormatError } from '../core/varint';
import type { PrunePartType } from '../zip/classify';
import { FLATE_PACK_NAME } from './flate-pack';

export const MANIFEST_NAME = 'META-INF/PRUNE.NZIP';
export const PRUNED_ITEMS_PREFIX = 'META-INF/PRUNE/ITEMS/';
/** NZP1 document skeleton + Restoration Table (rebuilt file CRC/size). */
export const PRUNE_METHOD = 0xd0;
/**
 * Shared part under `META-INF/PRUNE/ITEMS/*.PRN`. Payload encoding is in Extra
 * Field `0x034E` (`realMethod`); LO/CEN method stays `0xD1` so the entry is not
 * mistaken for a regular content file.
 */
export const PRUNE_ITEM_METHOD = 0xd1;
export const SHA256_EXTRA_ID = 0x014e;
/**
 * Extra Field carrying the real compression method of a PRUNE / PRUNE-ITEM
 * payload (NeoZip "N" family). LO/CEN method stays 0xD0 or 0xD1; this field
 * records how the stored bytes are encoded (0 / 8 / 93 today) so future codecs
 * and list tools do not have to parse NZP1.
 *
 *   version u8 (= 1)
 *   reserved u8 (= 0)
 *   realMethod u16LE
 */
export const PRUNE_METHOD_EXTRA_ID = 0x034e;
export const PRUNE_METHOD_EXTRA_VERSION = 1;
export const MANIFEST_FORMAT = 'neozip-prune';
/** Office-only archives. Readers from 0.1.0 accept this version. */
export const MANIFEST_VERSION = 1;
/** Archives that store a PDF Flate pack. Older readers reject this version. */
export const MANIFEST_VERSION_FLATE = 2;
/** Archives that unpack Deflate/Flate members into a solid pack (`matchMode` 0x04). */
export const MANIFEST_VERSION_V3 = 3;

/** Matching mode stored in `META-INF/PRUNE.NZIP` and `NZP1` headers. */
export const MATCH_MODE = {
  /**
   * Part pruning by `(partType, crc32)`: ZIP members (CRC-32 from the Central
   * Directory) and PDF stream bodies (CRC-32 of the stored bytes).
   */
  PART_CRC32: 0x01,
  /** Reserved: container-part pruning keyed by a cryptographic digest. */
  PART_DIGEST: 0x02,
  /**
   * PDF Flate bodies whose raw deflate the preset reproduces are stored
   * inflated in `META-INF/PRUNE/FLATE.NZFP` and rebuilt on extract. ZIP
   * members in the same archive still use `PART_CRC32`.
   */
  FLATE_PACK: 0x03,
  /**
   * Deflate/Flate members unpacked into inflated pieces in a solid pack, with
   * zlib-exact or preflate reconstruction recipes. Manifest and NZP1 version 3.
   */
  UNPACKED_SOLID: 0x04,
} as const;

export type MatchMode = (typeof MATCH_MODE)[keyof typeof MATCH_MODE];

/** Containers whose parts are matched: ZIP members, or PDF stream bodies. */
export type PartContainer = 'zip' | 'pdf';

/** Duplicate-part statistics for one document. */
export interface PartStats {
  container: PartContainer;
  /** ZIP members, or PDF streams of at least the minimum part size. */
  parts: number;
  /** Parts removed from this document because an earlier one stored the same part. */
  duplicateParts: number;
  /** Stored bytes of those parts. */
  duplicateBytes: number;
  /** Parts with a known `(partType, crc32)` that were kept because their stored bytes differ. */
  keptDuplicates: number;
}

/**
 * One row in the archive's Pruned Data Table (`manifest.prunedItems`),
 * describing a shared part saved under `META-INF/PRUNE/ITEMS/`.
 */
export interface PrunedDataItem {
  type: PrunePartType;
  crc32: number;
  storeName: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  refCount: number;
}

/**
 * One row in a document's Restoration Table, noting a member that was removed
 * from the document ZIP and must be restored on extraction.
 */
/** One inflated piece of a rebuilt Flate body. Exactly one of `id` or `inline` is set. */
export interface FlatePiece {
  /** SHA-256 of the inflated bytes stored in the Flate pack. */
  id?: Buffer;
  /** Inflated bytes stored in the NZP1 entry (shorter than 256 bytes). */
  inline?: Buffer;
}

export interface RestorationTableEntry {
  name: string;
  type: PrunePartType;
  crc32: number;
  skeletonOffset: number;
  compressedSize: number;
  uncompressedSize: number;
  method: number;
  /**
   * NZP1 v3 restoration kind: 0 stored part, 1 zlib-exact, 2 preflate.
   * Absent on version 1; version 2 uses pieces presence instead.
   */
  kind?: number;
  /** Zlib-exact preset index (NZP1 v3 kind 1). */
  presetId?: number;
  /** Preflate reconstruction blob (NZP1 v3 kind 2). The manifest copy omits it. */
  reconBlob?: Buffer;
  /** Manifest copy of a preflate rebuild: byte length of `reconBlob`. */
  reconBytes?: number;
  /**
   * Inflated pieces that rebuild a Flate body. Present on an NZP1 entry;
   * the manifest copy omits the bytes and records `flatePieces` instead.
   */
  pieces?: FlatePiece[];
  /** Manifest copy of a Flate rebuild: how many pieces it concatenates. */
  flatePieces?: number;
}

/** The archive's solid pack of inflated PDF pieces. */
export interface FlatePackInfo {
  storeName: string;
  /** ZIP method of the pack entry. The reference writer stores it (0); the payload inside is zstd. */
  method: number;
  /** Bytes the pack entry occupies in the archive. */
  compressedSize: number;
  /** Sum of the inflated chunk bytes before the pack's zstd. */
  uncompressedSize: number;
  chunks: number;
}

/** `parts`: an `NZP1` entry rebuilt from its skeleton; `plain`: a normal zstd entry. */
export type EntryMode = 'parts' | 'plain';

export interface ManifestEntry {
  name: string;
  size: number;
  /** Present when the writer was asked to record SHA-256, or a Merkle root needs it. */
  sha256?: string;
  mode: EntryMode;
  /** Bytes the entry's own payload occupies in the archive. */
  storedSize: number;
  stats?: PartStats;
  restoredParts?: RestorationTableEntry[];
  /** Why a `plain` entry was not part-pruned. */
  reason?: string;
}

export interface PruneManifest {
  format: typeof MANIFEST_FORMAT;
  version: number;
  tool: string;
  createdAt: string;
  method: number;
  matchMode: MatchMode;
  /** Set when entry SHA-256 values are stored. */
  hash?: 'sha256';
  prunedItems: PrunedDataItem[];
  /** Present on version 2 archives that recompress PDF Flate streams. */
  flatePack?: FlatePackInfo;
  entries: ManifestEntry[];
}

export function prunedItemEntryName(type: PrunePartType, crc32: number): string {
  const hex = (crc32 >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return `${PRUNED_ITEMS_PREFIX}${type.toUpperCase()}-${hex}.PRN`;
}

export function encodeManifest(m: PruneManifest): Buffer {
  return Buffer.from(JSON.stringify(m, null, 1) + '\n', 'utf8');
}

export function parseManifest(bytes: Buffer): PruneManifest {
  let m: PruneManifest;
  try {
    m = JSON.parse(bytes.toString('utf8')) as PruneManifest;
  } catch (err) {
    throw new FormatError(`${MANIFEST_NAME} is not valid JSON: ${(err as Error).message}`);
  }
  if (m?.format !== MANIFEST_FORMAT) throw new FormatError(`${MANIFEST_NAME}: unknown format`);
  if (
    m.version !== MANIFEST_VERSION &&
    m.version !== MANIFEST_VERSION_FLATE &&
    m.version !== MANIFEST_VERSION_V3
  ) {
    throw new FormatError(`${MANIFEST_NAME}: unsupported version ${m.version}`);
  }
  const flate = m.version === MANIFEST_VERSION_FLATE;
  const unpacked = m.version === MANIFEST_VERSION_V3;
  if (flate && m.matchMode !== MATCH_MODE.FLATE_PACK) {
    throw new FormatError(`${MANIFEST_NAME}: unsupported matchMode ${String(m.matchMode)}`);
  }
  if (unpacked && m.matchMode !== MATCH_MODE.UNPACKED_SOLID) {
    throw new FormatError(`${MANIFEST_NAME}: unsupported matchMode ${String(m.matchMode)}`);
  }
  if (!flate && !unpacked && m.matchMode !== MATCH_MODE.PART_CRC32) {
    throw new FormatError(`${MANIFEST_NAME}: unsupported matchMode ${String(m.matchMode)}`);
  }
  if (flate || unpacked) {
    const pack = m.flatePack;
    if (
      !pack ||
      pack.storeName !== FLATE_PACK_NAME ||
      !Number.isInteger(pack.chunks) ||
      pack.chunks < 1
    ) {
      throw new FormatError(`${MANIFEST_NAME}: missing Flate pack`);
    }
  }
  if (!Array.isArray(m.prunedItems) || !Array.isArray(m.entries)) {
    throw new FormatError(`${MANIFEST_NAME}: missing pruned item or entry lists`);
  }
  for (const item of m.prunedItems) {
    if (typeof item.storeName !== 'string' || !item.storeName.startsWith(PRUNED_ITEMS_PREFIX)) {
      throw new FormatError(`${MANIFEST_NAME}: invalid pruned item name ${String(item.storeName)}`);
    }
  }
  return m;
}

export function sha256Extra(digest: Buffer): Buffer {
  const extra = Buffer.alloc(4 + digest.length);
  extra.writeUInt16LE(SHA256_EXTRA_ID, 0);
  extra.writeUInt16LE(digest.length, 2);
  digest.copy(extra, 4);
  return extra;
}

export function readSha256Extra(extra: Buffer): Buffer | null {
  for (let i = 0; i + 4 <= extra.length;) {
    const id = extra.readUInt16LE(i);
    const len = extra.readUInt16LE(i + 2);
    if (id === SHA256_EXTRA_ID && len === 32 && i + 4 + len <= extra.length) {
      return Buffer.from(extra.subarray(i + 4, i + 4 + len));
    }
    i += 4 + len;
  }
  return null;
}

/** Extra Field `0x034E`: real compression method of a 0xD0 / 0xD1 payload. */
export function pruneMethodExtra(realMethod: number): Buffer {
  const body = Buffer.alloc(4);
  body.writeUInt8(PRUNE_METHOD_EXTRA_VERSION, 0);
  body.writeUInt8(0, 1);
  body.writeUInt16LE(realMethod & 0xffff, 2);
  const extra = Buffer.alloc(4 + body.length);
  extra.writeUInt16LE(PRUNE_METHOD_EXTRA_ID, 0);
  extra.writeUInt16LE(body.length, 2);
  body.copy(extra, 4);
  return extra;
}

export function readPruneMethodExtra(extra: Buffer | null | undefined): number | null {
  if (!extra || extra.length < 4) return null;
  for (let i = 0; i + 4 <= extra.length;) {
    const id = extra.readUInt16LE(i);
    const len = extra.readUInt16LE(i + 2);
    if (id === PRUNE_METHOD_EXTRA_ID && len >= 4 && i + 4 + len <= extra.length) {
      const version = extra.readUInt8(i + 4);
      if (version === PRUNE_METHOD_EXTRA_VERSION) {
        return extra.readUInt16LE(i + 6);
      }
    }
    i += 4 + len;
  }
  return null;
}

/** Concatenate Extra Field blocks (e.g. 0x034E + optional 0x014E). */
export function concatExtras(...parts: (Buffer | undefined | null)[]): Buffer {
  const present = parts.filter((p): p is Buffer => !!p && p.length > 0);
  return present.length === 0 ? Buffer.alloc(0) : Buffer.concat(present);
}
