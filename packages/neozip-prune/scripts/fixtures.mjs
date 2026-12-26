// The small shared corpus: five Florida Laws chapters, once as ZIP containers
// (.docx, test-corpus/office) and once as PDFs (test-corpus/pdf). The large
// sets are the external corpus (test-corpus/external/MANIFEST.json).

import { fixture } from 'neozip-test-kit/core';

/** ZIP containers first, then PDFs. Only top-level files are used (not office/cli-variants/). */
export function fixtureSets() {
  return [
    {
      title: 'ZIP (.docx)',
      dir: fixture('office'),
      ext: '.docx',
      out: 'zip.nzip',
    },
    {
      title: 'PDF',
      dir: fixture('pdf'),
      ext: '.pdf',
      out: 'pdf.nzip',
    },
  ];
}
