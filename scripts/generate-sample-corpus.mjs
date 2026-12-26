#!/usr/bin/env node
// Write the synthetic sample set in test-corpus/sample/: text, source code and
// binary data of different sizes and compressibility. Output is deterministic,
// so a rerun reproduces the committed files byte for byte.
//
//   node scripts/generate-sample-corpus.mjs
//   node scripts/test-corpus.mjs snapshot     (after changing this script)

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { corpusDir } from '../packages/neozip-test-kit/src/core.mjs';

const outDir = join(corpusDir(), 'sample');

/** mulberry32: small seeded generator, integer arithmetic only. */
function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  const int = (n) => next() % n;
  return { int, pick: (list) => list[int(list.length)] };
}

const NAMES = ['Avery', 'Blake', 'Casey', 'Devon', 'Ellis', 'Frankie', 'Harper', 'Jordan', 'Morgan', 'Quinn', 'Riley', 'Rowan'];
const SURNAMES = ['Alder', 'Birch', 'Cedar', 'Elm', 'Hazel', 'Linden', 'Maple', 'Oakes', 'Rowe', 'Thorne', 'Willow', 'Yew'];
const ADJECTIVES = ['quiet', 'narrow', 'bright', 'early', 'distant', 'careful', 'heavy', 'sudden', 'patient', 'ordinary', 'cold', 'familiar', 'uneven', 'hollow', 'steady', 'pale'];
const NOUNS = ['harbor', 'letter', 'garden', 'engine', 'window', 'river', 'ledger', 'station', 'orchard', 'lantern', 'bridge', 'market', 'signal', 'archive', 'valley', 'workshop', 'stairway', 'notebook', 'meadow', 'clock'];
const VERBS = ['crossed', 'watched', 'repaired', 'opened', 'described', 'followed', 'measured', 'carried', 'remembered', 'counted', 'painted', 'searched', 'closed', 'borrowed'];
const PLACES = ['before sunrise', 'near the old mill', 'after the rain', 'beyond the hill', 'by the north gate', 'at the end of the road', 'in the empty hall', 'under the clock'];
const TOPICS = ['archive integrity', 'block sorting', 'dictionary coding', 'entropy estimates', 'file recovery', 'hash trees', 'incremental backup', 'stream parsing', 'table lookup', 'window sizes'];

const cap = (s) => s[0].toUpperCase() + s.slice(1);

function sentence(r) {
  const np = () => `the ${r.pick(ADJECTIVES)} ${r.pick(NOUNS)}`;
  switch (r.int(4)) {
    case 0:
      return `${r.pick(NAMES)} ${r.pick(VERBS)} ${np()} ${r.pick(PLACES)}.`;
    case 1:
      return `${cap(np())} stood ${r.pick(PLACES)}, and ${r.pick(NAMES)} ${r.pick(VERBS)} it twice.`;
    case 2:
      return `"I never ${r.pick(VERBS)} ${np()}," said ${r.pick(NAMES)}.`;
    default:
      return `${cap(r.pick(PLACES))}, ${r.pick(NAMES)} ${r.pick(VERBS)} ${np()} and ${np()}.`;
  }
}

function wrap(text, width = 72) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines.join('\n');
}

const paragraph = (r) => wrap(Array.from({ length: 3 + r.int(5) }, () => sentence(r)).join(' '));

/** Repeat `part` until the text is at least `size` characters. */
function fill(size, part) {
  let out = '';
  for (let i = 1; out.length < size; i++) out += part(i);
  return out;
}

/** Bibliography in Unix refer format (`%A` author, `%T` title, …). */
function references() {
  const r = rng(1);
  return fill(110_000, () =>
    [
      ...Array.from({ length: 1 + r.int(3) }, () => `%A ${r.pick(NAMES)} ${r.pick(SURNAMES)}`),
      `%T Notes on ${r.pick(TOPICS)} and ${r.pick(TOPICS)}`,
      `%J Journal of Invented ${cap(r.pick(NOUNS))} Studies`,
      `%V ${1 + r.int(40)}`,
      `%N ${1 + r.int(12)}`,
      `%P ${100 + r.int(400)}-${501 + r.int(400)}`,
      `%D ${1980 + r.int(45)}`,
      `%K ${r.pick(TOPICS)}, ${r.pick(NOUNS)}`,
    ].join('\n') + '\n\n'
  );
}

/** Long prose; the largest file, so readers see several chunks. */
function novel() {
  const r = rng(2);
  return fill(760_000, (i) => (i % 40 === 1 ? `CHAPTER ${(i - 1) / 40 + 1}\n\n` : '') + paragraph(r) + '\n\n');
}

/** Message archive with headers and quoted replies. */
function messages() {
  const r = rng(3);
  return fill(300_000, (i) => {
    const from = r.pick(NAMES);
    return [
      `From: ${from.toLowerCase()}.${r.pick(SURNAMES).toLowerCase()}@example.com`,
      `Message-ID: <${i}.${r.int(1_000_000)}@example.com>`,
      `Subject: ${r.int(2) ? 'Re: ' : ''}${r.pick(TOPICS)}`,
      '',
      paragraph(r).replace(/^/gm, '> '),
      '',
      paragraph(r),
      '',
      `-- `,
      from,
      '',
      '',
    ].join('\n');
  });
}

/** Structured report with sections and tables. */
function report() {
  const r = rng(4);
  return fill(52_000, (i) => {
    const rows = Array.from({ length: 6 }, () => `| ${r.pick(NOUNS)} | ${r.int(10_000)} | ${r.int(100)}% |`);
    return `## ${i}. ${cap(r.pick(TOPICS))}\n\n${paragraph(r)}\n\n| Item | Count | Share |\n| --- | --- | --- |\n${rows.join('\n')}\n\n`;
  });
}

/** C source: a run-length compressor followed by generated table functions. */
function source() {
  const r = rng(5);
  const head = `/* Synthetic sample program for NeoZip tests. */
#include <stddef.h>

/* Compress src into dst as (count, byte) pairs. Returns bytes written, or 0. */
size_t CompressRuns(const unsigned char *src, size_t n, unsigned char *dst, size_t cap)
{
    size_t in = 0, out = 0;
    while (in < n) {
        size_t run = 1;
        while (in + run < n && run < 255 && src[in + run] == src[in])
            run++;
        if (out + 2 > cap)
            return 0;
        dst[out++] = (unsigned char)run;
        dst[out++] = src[in];
        in += run;
    }
    return out;
}
`;
  return head + fill(38_000, (i) => {
    const values = Array.from({ length: 16 }, () => String(r.int(256)).padStart(3)).join(', ');
    return `
/* ${cap(r.pick(TOPICS))}: table ${i}. */
static const unsigned char ${r.pick(NOUNS)}_${i}[16] = {
    ${values}
};

int lookup_${i}(int key)
{
    int index = (key + ${r.int(16)}) & 15;
    return ${r.int(2) ? 'index' : 'key'} * ${1 + r.int(9)};
}
`;
  });
}

/** 32-bit little-endian samples with noise: compresses poorly. */
function readings() {
  const r = rng(6);
  const buf = Buffer.alloc(102_400);
  let level = 0;
  for (let i = 0; i < buf.length; i += 4) {
    level += r.int(4001) - 2000;
    buf.writeInt32LE(level, i);
  }
  return buf;
}

/** 1-bit page image (1728 x 2376) of boxes on white: compresses very well. */
function bitmap() {
  const r = rng(7);
  const stride = 216;
  const height = 2376;
  const buf = Buffer.alloc(stride * height);
  for (let n = 0; n < 400; n++) {
    const x = r.int(stride - 24);
    const y = r.int(height - 40);
    const w = 1 + r.int(24);
    const h = 1 + r.int(40);
    const fillByte = r.pick([0xff, 0xaa, 0x81, 0x3c]);
    for (let row = y; row < y + h; row++) buf.fill(fillByte, row * stride + x, row * stride + x + w);
  }
  return buf;
}

const files = {
  'bitmap.bin': bitmap(),
  'compress.c': source(),
  'messages.txt': messages(),
  'novel.txt': novel(),
  'readings.bin': readings(),
  'references.txt': references(),
  'report.md': report(),
};

mkdirSync(outDir, { recursive: true });
for (const [name, data] of Object.entries(files)) {
  writeFileSync(join(outDir, name), data);
  console.log(`${name.padEnd(16)} ${Buffer.byteLength(data)}`);
}
