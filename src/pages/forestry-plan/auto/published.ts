/** Names and measures for what others have published or treated on a block. DOM- and network-free. */

/** Stands for published blocks where ground to take out of a block is named (`Answer.closed`). */
export const PUBLISHED = 'published-blocks'
/** Overlaps smaller than this are the two maps disagreeing about a line. */
export const LEAST_OVERLAP_HA = 0.05

const BCTS = 'BC Timber Sales'
/** A timber sales office's own published block. Once a permit is issued it has been sold, so it is someone else's. */
export const isUnsoldBcts = ({ company, permit }: { company?: string; permit?: string }) =>
  !permit && !!company?.startsWith(BCTS)
/** "CANADIAN FOREST PRODUCTS LTD." as it is said: "Canadian Forest Products". */
export function companyName(raw: string) {
  const name = raw
    .replace(/\s+(?:LTD|LIMITED(?! PARTNERSHIP)|INC|CORP|CORPORATION|CO)\b\.?/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s,.]+$/, '')
  const said = name
    .toLowerCase()
    .replace(/(^|[\s(/-])([a-z])/g, (_, gap: string, letter: string) => gap + letter.toUpperCase())
    .replace(/\s(?:And|Of|The)\b/g, (word) => word.toLowerCase())
    .replace(/\bB\.?c\b/gi, 'BC')
  // Each timber sales office publishes under its manager's title.
  const [, office] = said.match(/^Timber Sales Manager (.+)$/) ?? []
  return office ? `${BCTS}, ${office}` : said
}
