/**
 * What kind of font file some bytes are, by their signature. Its own module so a theme can be checked
 * and listed without loading the font reader (opentype.js, `letteringFont.ts`), which loads only when
 * a theme's fonts are read. No DOM or network access.
 */
/** What kind of font file the bytes are, by their signature. */
export function fontFormat(bytes: Uint8Array): 'truetype' | 'opentype' | 'woff' | 'woff2' | null {
  if (bytes.length < 4) return null
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3])
  if (tag === '\0\x01\0\0' || tag === 'true') return 'truetype'
  if (tag === 'OTTO') return 'opentype'
  if (tag === 'wOFF') return 'woff'
  if (tag === 'wOF2') return 'woff2'
  return null
}
