/**
 * ZipWiki-shaped test archive built with neozipkit's `buildZipBufferSync`:
 *
 *   META-INF/manifest.json        (stored; createManifest + `ai` stub)
 *   wiki/parsed/doc.txt.md        (zstd, with Extra Field 0x014F)
 *   doc.txt                       (zstd)
 *
 * No 0x014E digests are written (the Merkle root comes from the payloads).
 *
 * `neozipkit` and `ethers` are loaded from the package under test (its own
 * dependencies), so the kit itself stays dependency-free and `vi.mock`
 * of those modules in a test file does not affect these helpers.
 */

import { createRequire } from 'node:module';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { makeTempDir } from './tmp.js';

const requireFromPackage = createRequire(join(process.cwd(), 'package.json'));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

function kit(): Any {
  return requireFromPackage('neozipkit/node');
}

export const DOC_TEXT = Buffer.from('ZipWiki fixture document.\n'.repeat(200), 'utf8');
export const PARSED_TEXT = Buffer.from('# doc.txt\n\n' + 'Parsed ZipWiki fixture line.\n'.repeat(200), 'utf8');

export interface ZipwikiFixtureOptions {
  /** Replace the body of `doc.txt` (changes the Merkle root). */
  docText?: Buffer;
  /** Leave out manifest.json. */
  noManifest?: boolean;
  /** Store content uncompressed instead of zstd. */
  stored?: boolean;
}

export function buildZipwikiFixture(opts: ZipwikiFixtureOptions = {}): Buffer {
  const { buildZipBufferSync, createManifest, serializeManifest, makeOriginExtra } = kit();
  const method = opts.stored ? 0 : 93;
  const members: Any[] = [];

  if (!opts.noManifest) {
    const manifest = {
      ...createManifest({ specVersion: '0.3.0', profiles: ['zipwiki'] }),
      ai: {
        root: 'wiki',
        parsedDir: 'parsed',
        primaries: [{ path: 'doc.txt', sourceIncluded: true }],
      },
    };
    members.push({
      name: 'META-INF/manifest.json',
      data: Buffer.from(serializeManifest(manifest), 'utf8'),
      method: 0,
    });
  }

  const doc = opts.docText ?? DOC_TEXT;
  members.push({
    name: 'wiki/parsed/doc.txt.md',
    data: PARSED_TEXT,
    method,
    additionalExtra: makeOriginExtra({ uri: 'file:///fixture/doc.txt', size: doc.length }),
  });
  members.push({ name: 'doc.txt', data: doc, method });

  return buildZipBufferSync(members);
}

/**
 * Two-leaf batch tree (OpenZeppelin sorted-pair keccak256) so `merkleProof`
 * verifies with `verifyMerkleProofLocal`.
 */
export function makeBatchProof(digest: string): { batchMerkleRoot: string; merkleProof: string[] } {
  const { ethers } = requireFromPackage('ethers') as Any;
  const leaf = '0x' + digest;
  const sibling = ethers.keccak256(ethers.toUtf8Bytes('sibling:' + digest));
  const [a, b] =
    Buffer.compare(Buffer.from(ethers.getBytes(leaf)), Buffer.from(ethers.getBytes(sibling))) <= 0
      ? [leaf, sibling]
      : [sibling, leaf];
  const batchMerkleRoot = ethers.keccak256(ethers.concat([a, b]));
  return { batchMerkleRoot, merkleProof: [sibling] };
}

/** Write `buf` into a new temp dir. Remove `dir` when done. */
export function tmpArchive(buf: Buffer, name = 'fixture.zipwiki'): { dir: string; file: string } {
  const dir = makeTempDir('neozip-archive-');
  const file = join(dir, name);
  writeFileSync(file, buf);
  return { dir, file };
}

function withReader<T>(file: string, fn: (r: Any) => T): T {
  const reader = kit().ZipReaderNode.open(file);
  try {
    return fn(reader);
  } finally {
    reader.close();
  }
}

/** v1 Merkle root of the archive at `file`. */
export async function rootOf(file: string): Promise<string> {
  const reader = kit().ZipReaderNode.open(file);
  try {
    const root = await kit().computeMerkleRootFromReader(reader);
    if (!root) throw new Error('no merkle root');
    return root;
  } finally {
    reader.close();
  }
}

export function entryNames(file: string): string[] {
  return withReader(file, (r) => r.entries().map((e: Any) => e.name));
}

export function readText(file: string, name: string): string {
  return withReader(file, (r) => r.readEntry(name).toString('utf8'));
}
