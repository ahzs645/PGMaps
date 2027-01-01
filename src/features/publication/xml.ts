import { escapeXml as xml } from '@/lib/escapeXml'

export { xml }

// QGIS expands embedded expressions in both layout labels and legend text.
// Strip invalid XML controls first so removal cannot assemble a new token.
export function qgisLiteral(value: string) {
  return xml(value).replace(/\[%/g, '[\u200b%')
}
