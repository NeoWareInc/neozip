/** Upper half (0x80-0xFF) of IBM code page 437, the ZIP default for names without bit 11. */
const CP437_HIGH =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»' +
  '░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀' +
  'αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00A0';

/**
 * Decode the bytes of an entry name or comment (NEOZIP_APPNOTE §9.5). Well-formed
 * UTF-8 is read as UTF-8 even without bit 11, because many tools omit the flag; other
 * bytes are code page 437 unless bit 11 (`utf8Flag`) says they were meant to be UTF-8.
 */
export function decodeZipText(bytes: Uint8Array, utf8Flag: boolean): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    if (utf8Flag) return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  }
  let text = '';
  for (const byte of bytes) {
    text += byte < 0x80 ? String.fromCharCode(byte) : CP437_HIGH[byte - 0x80];
  }
  return text;
}
