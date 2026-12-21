export const categories = {
  render: 'Screen could not be displayed',
  table: 'Map table could not be displayed',
  open: 'Library could not be opened',
  save: 'Library edit failed',
  recovery: 'Previous save recovered',
  incoming: 'Incoming item could not be opened',
} as const

export type Category = keyof typeof categories
export type Incident = { at: number; category: Category }
export const limit = 20

// Reconstruct only the allowlisted fields. Raw errors can contain paths, notes and locations.
export function incidents(raw: string | null): Incident[] {
  if (!raw) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  return parsed
    .slice(0, limit)
    .flatMap((item) =>
      item &&
      typeof item.category === 'string' &&
      Object.hasOwn(categories, item.category) &&
      Number.isSafeInteger(item.at) &&
      item.at > 0 &&
      item.at < 8640000000000000
        ? [{ at: item.at, category: item.category as Category }]
        : [],
    )
}
export function report(items: Incident[], build: string) {
  return [
    'PGMaps Field ' + build,
    ...items.map((i) => new Date(i.at).toISOString() + ' · ' + categories[i.category]),
  ].join('\n')
}
