/** PG civic-address keys shared by parcel records and the corridor address labels. */
export type Address = { number: number; street: string; unit?: string }

export const streetWords: Record<string, string> = {
  STREET: 'ST',
  ROAD: 'RD',
  AVENUE: 'AVE',
  DRIVE: 'DR',
  CRESCENT: 'CRES',
  CR: 'CRES',
  PLACE: 'PL',
  BOULEVARD: 'BLVD',
  HIGHWAY: 'HWY',
  COURT: 'CRT',
  CT: 'CRT',
  LANE: 'LN',
  TERRACE: 'TER',
  CLOSE: 'CL',
  CIRCLE: 'CIR',
  WAY: 'WAY',
  NORTH: 'N',
  SOUTH: 'S',
  EAST: 'E',
  WEST: 'W',
}

export function normalizeStreet(value: string) {
  const words = value.toUpperCase().trim().replace(/\./g, '').split(/\s+/)
  const last = words.length - 1
  for (const i of [last - 1, last]) {
    if (i > 0 && streetWords[words[i]]) words[i] = streetWords[words[i]]
  }
  return words.join(' ')
}

export function parseCivicAddress(value: string): Address | null {
  const match = value
    .toUpperCase()
    .trim()
    .replace(/[, ]+PRINCE GEORGE(?:[, ]+B\.?C\.?)?(?:\s+[A-Z]\d[A-Z] ?\d[A-Z]\d)?$/, '')
    .match(
      /^(?:(?:UNIT|APT|SUITE|STE|#)\s*([A-Z0-9]+)\s*[- ]+|(\d+[A-Z]?)\s*(?:-\s*|\s+(?=\d+\s)))?(\d+)\s+([A-Z0-9][A-Z0-9 .'-]*)$/,
    )
  if (!match || Number(match[3]) === 0) return null
  const unit = match[1] || match[2]
  return { number: Number(match[3]), street: normalizeStreet(match[4]), ...(unit ? { unit } : {}) }
}
