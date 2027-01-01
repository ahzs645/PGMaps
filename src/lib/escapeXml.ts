/**
 * Escape a value for the text or an attribute of an XML file: LandXML, KML, GPX, SVG, SLD, VRT,
 * GeoTIFF metadata. The five marks are written as entities, and characters XML 1.0 cannot hold at all
 * (most control characters, unpaired surrogates) are left out: one of them, pasted with a name from
 * another program, makes the whole file unreadable. For an HTML string, `escapeHtml.ts`. Portable.
 */
export const NOT_XML = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu

const XML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }

export function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(NOT_XML, '')
    .replace(/[&<>"']/g, (char) => XML_ESCAPES[char])
}
