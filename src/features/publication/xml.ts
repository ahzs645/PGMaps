export function xml(value: unknown) {
  return String(value)
    .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

// QGIS expands embedded expressions in both layout labels and legend text.
// Strip invalid XML controls first so removal cannot assemble a new token.
export function qgisLiteral(value: string) {
  return xml(value).replace(/\[%/g, '[\u200b%')
}
