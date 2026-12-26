import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describeCorpus, externalSet } from 'neozip-test-kit';
import { analyzeFiles } from '../../src/archive/analyze';
import { createPrunedArchive } from '../../src/archive/create';
import { extractPrunedArchive } from '../../src/archive/extract';
import { verifyPrunedArchive } from '../../src/archive/verify';

/** Deterministic 2-file samples for every v1 file type, keyed by external corpus set. */
const SETS: Array<{ type: string; set: string }> = [
  { type: 'docx', set: 'napierone-docx' },
  { type: 'xlsx', set: 'napierone-xlsx' },
  { type: 'pptx', set: 'napierone-pptx' },
  { type: 'pdf', set: 'real-public-pdf' },
  { type: 'odt', set: 'zip-containers-odt' },
  { type: 'ods', set: 'zip-containers-ods' },
  { type: 'odp', set: 'zip-containers-odp' },
  { type: 'jar', set: 'zip-containers-jar' },
  { type: 'war', set: 'zip-containers-war' },
  { type: 'apk', set: 'zip-containers-apk' },
  { type: 'xpi', set: 'zip-containers-xpi' },
  { type: 'crx', set: 'zip-containers-crx' },
  { type: 'zip', set: 'zip-containers-zip' },
  { type: 'epub', set: 'zip-containers-epub' },
  { type: 'epub-dickens', set: 'dickens-epub' },
  { type: 'pdf-florida', set: 'florida-laws-2025-pdf' },
  { type: 'pdf-patents', set: 'patents' },
];

const V1_TYPES = SETS.filter((s) => !s.type.includes('-'));

describe.skipIf(V1_TYPES.every(({ set }) => !externalSet(set).available))(
  'NeoZipCorpus per-type samples',
  () => {
    test('corpus exposes every v1 file type', () => {
      const missing = V1_TYPES.filter(({ set }) => externalSet(set).sample(2).length < 2);
      expect(missing.map((s) => s.set)).toEqual([]);
    });
  }
);

for (const { type, set: name } of SETS) {
  describeCorpus(name, (set) => {
    test(`${type}: analyze, create, verify and extract`, async () => {
      const files = set.sample(2);
      expect(files).toHaveLength(2);
      const dir = mkdtempSync(join(tmpdir(), `nzd-corpus-${type}-`));
      try {
        const report = analyzeFiles(files);
        expect(report.files.length).toBe(files.length);
        expect(report.inputBytes).toBeGreaterThan(0);

        const archive = join(dir, `${type}.nzip`);
        const created = await createPrunedArchive(archive, files, {
          verify: true,
          sha256: true,
        });
        expect(created.manifest.entries.length).toBe(files.length);

        const verified = await verifyPrunedArchive(archive);
        expect(verified.ok).toBe(true);
        expect(verified.entries.every((e) => e.ok)).toBe(true);

        const out = join(dir, 'out');
        const extracted = await extractPrunedArchive(archive, out);
        expect(extracted.ok).toBe(true);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });
}
