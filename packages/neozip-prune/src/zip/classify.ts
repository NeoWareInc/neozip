export type PrunePartType =
  'font' | 'image' | 'style' | 'theme' | 'metadata' | 'structure' | 'content';

/** Index in this list is the `partType` code stored in `NZP1` Restoration Tables. */
export const PRUNE_PART_TYPES: readonly PrunePartType[] = [
  'font',
  'image',
  'style',
  'theme',
  'metadata',
  'structure',
  'content',
];

const CONTENT = [
  /^word\/document\.xml$/,
  /^word\/(header|footer|footnotes|endnotes|comments)\d*\.xml$/,
  /^xl\/worksheets\//,
  /^xl\/sharedstrings\.xml$/,
  /^ppt\/slides\//,
  /^ppt\/notesslides\//,
  /^content\.xml$/,
  /^index\.xml$/,
  // EPUB
  /^oebps\/.*\.(xhtml|html|htm)$/,
  /^ops\/.*\.(xhtml|html|htm)$/,
  // Software packages
  /\.(class|dex|so|js|mjs|cjs)$/,
  /^lib\/.*\.so$/,
];
const IMAGE = [
  /(^|\/)media\//,
  /^pictures\//,
  /^thumbnails\//,
  /(^|\/)thumbnail\.[a-z]+$/,
  /\.(png|jpe?g|gif|tiff?|bmp|emf|wmf|svg)$/,
  // Android / browser
  /^res\/drawable/,
  /^res\/mipmap/,
  /(^|\/)icons?\//,
];
const FONT = [
  /(^|\/)fonts\//,
  /\.(ttf|otf|odttf|woff2?)$/,
  /^res\/font\//,
  /^assets\/fonts\//,
];
const STYLE = [
  /(^|\/)(styles|numbering|fonttable)\.xml$/,
  // ODF / EPUB
  /^styles\.xml$/,
  /\.css$/,
];
const THEME = [/(^|\/)theme\/[^/]+\.xml$/];
const METADATA = [
  /^docprops\//,
  /^meta\.xml$/,
  /^manifest\.rdf$/,
  // EPUB package docs
  /\.opf$/,
  /\.ncx$/,
];
const STRUCTURE = [
  /^mimetype$/,
  /^meta-inf\//,
  /^\[content_types\]\.xml$/,
  /^_rels\//,
  /^androidmanifest\.xml$/,
  /^resources\.arsc$/,
  /^manifest\.json$/,
  /^web-inf\//,
  /^configurations2\//,
  /^settings\.xml$/,
];

/** Part type of a ZIP member, from its name. Part of the `(partType, crc32)` match key. */
export function classifyPrunePartType(name: string): PrunePartType {
  const n = name.toLowerCase();
  if (FONT.some((r) => r.test(n))) return 'font';
  if (IMAGE.some((r) => r.test(n))) return 'image';
  if (STYLE.some((r) => r.test(n))) return 'style';
  if (THEME.some((r) => r.test(n))) return 'theme';
  if (METADATA.some((r) => r.test(n))) return 'metadata';
  if (CONTENT.some((r) => r.test(n))) return 'content';
  if (STRUCTURE.some((r) => r.test(n))) return 'structure';
  return 'structure';
}
