/**
 * Chunked skeleton framing for NZP1 payloads.
 *
 * When FLAG_SKELETON_CHUNKED is set, skeletonBytes are:
 *   blockSize varint
 *   frameCount varint
 *   compressedFrameLength varint * frameCount
 *   concatenated independent compressed frames
 *
 * Each frame decompresses to at most `blockSize` uncompressed bytes (the last
 * frame may be shorter). Restore streams one frame at a time.
 */

import { inflateRawSync, zstdDecompressSync } from 'zlib';
import { ByteReader, ByteWriter, FormatError } from '../core/varint';
import { compressSync, type Compression } from './compress';
import type { SkeletonCodec } from './nzp1';

/** Uncompressed bytes per frame. Small enough to keep restore memory bounded. */
export const SKELETON_BLOCK_SIZE = 1024 * 1024;

export interface ChunkedSkeleton {
  /** Compressed payload written after the NZP1 header. */
  bytes: Buffer;
  /** Sum of uncompressed frame lengths (equals the original skeleton size). */
  uncompressedSize: number;
  frameCount: number;
}

/**
 * Compress `raw` into independent frames. Returns null when the compressed
 * form (including the frame table) is not smaller than the raw skeleton.
 */
export function encodeChunkedSkeleton(
  raw: Buffer,
  compression: Compression,
  level: number,
  blockSize = SKELETON_BLOCK_SIZE
): ChunkedSkeleton | null {
  if (raw.length === 0) return null;
  const frames: Buffer[] = [];
  for (let off = 0; off < raw.length; off += blockSize) {
    const slice = raw.subarray(off, Math.min(raw.length, off + blockSize));
    frames.push(compressSync(slice, compression, level));
  }
  const w = new ByteWriter(16 + frames.length * 8 + frames.reduce((n, f) => n + f.length, 0));
  w.varint(blockSize).varint(frames.length);
  for (const frame of frames) w.varint(frame.length);
  for (const frame of frames) w.bytes(frame);
  const bytes = w.finish();
  if (bytes.length >= raw.length) return null;
  return { bytes, uncompressedSize: raw.length, frameCount: frames.length };
}

export interface ChunkedSkeletonIndex {
  blockSize: number;
  frameCount: number;
  /** Absolute offset of each compressed frame in `payload`. */
  frameOffsets: number[];
  frameLengths: number[];
  /** Uncompressed size of every frame except possibly the last. */
  uncompressedSize: number;
}

/** Parse the frame table; does not decompress any frame. */
export function readChunkedSkeletonIndex(
  payload: Buffer,
  uncompressedSize: number
): ChunkedSkeletonIndex {
  const r = new ByteReader(payload);
  const blockSize = r.varint();
  const frameCount = r.varint();
  if (blockSize < 1 || frameCount < 1) {
    throw new FormatError('chunked skeleton has an empty frame table');
  }
  const expectedFrames = Math.ceil(uncompressedSize / blockSize);
  if (frameCount !== expectedFrames) {
    throw new FormatError(
      `chunked skeleton frameCount ${frameCount} does not match size ${uncompressedSize}`
    );
  }
  const frameLengths: number[] = [];
  for (let i = 0; i < frameCount; i++) frameLengths.push(r.varint());
  const frameOffsets: number[] = [];
  let off = r.pos;
  for (const len of frameLengths) {
    frameOffsets.push(off);
    off += len;
  }
  if (off !== payload.length) {
    throw new FormatError('chunked skeleton frame table does not match payload size');
  }
  return { blockSize, frameCount, frameOffsets, frameLengths, uncompressedSize };
}

function decompressFrame(codec: Exclude<SkeletonCodec, 'raw'>, bytes: Buffer): Buffer {
  return codec === 'deflate' ? inflateRawSync(bytes) : zstdDecompressSync(bytes);
}

/**
 * Random-access reader over a chunked skeleton. Keeps at most one decompressed
 * frame in memory.
 */
export class ChunkedSkeletonReader {
  private readonly index: ChunkedSkeletonIndex;
  private cachedIndex = -1;
  private cached: Buffer | null = null;

  constructor(
    private readonly payload: Buffer,
    private readonly codec: Exclude<SkeletonCodec, 'raw'>,
    uncompressedSize: number
  ) {
    this.index = readChunkedSkeletonIndex(payload, uncompressedSize);
  }

  get uncompressedSize(): number {
    return this.index.uncompressedSize;
  }

  private frame(i: number): Buffer {
    if (i === this.cachedIndex && this.cached) return this.cached;
    const start = this.index.frameOffsets[i];
    const len = this.index.frameLengths[i];
    const raw = decompressFrame(this.codec, this.payload.subarray(start, start + len));
    const expected =
      i + 1 === this.index.frameCount
        ? this.index.uncompressedSize - i * this.index.blockSize
        : this.index.blockSize;
    if (raw.length !== expected) {
      throw new FormatError(
        `chunked skeleton frame ${i} expanded to ${raw.length}, expected ${expected}`
      );
    }
    this.cachedIndex = i;
    this.cached = raw;
    return raw;
  }

  /** Emit `[from, to)` of the uncompressed skeleton through `onChunk`. */
  copyRange(from: number, to: number, onChunk: (chunk: Buffer) => void): void {
    if (to <= from) return;
    if (from < 0 || to > this.index.uncompressedSize) {
      throw new FormatError(`chunked skeleton range ${from}..${to} is out of bounds`);
    }
    let pos = from;
    while (pos < to) {
      const frameIndex = Math.floor(pos / this.index.blockSize);
      const frame = this.frame(frameIndex);
      const frameStart = frameIndex * this.index.blockSize;
      const localFrom = pos - frameStart;
      const localTo = Math.min(frame.length, to - frameStart);
      onChunk(frame.subarray(localFrom, localTo));
      pos = frameStart + localTo;
    }
  }
}
