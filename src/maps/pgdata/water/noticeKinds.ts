/**
 * Kinds of drinking water notice, most severe first. HealthSpace writes "Boil Water
 * Notice" and WaterToday "Boil Water", so the map reads one kind from either wording.
 * Kept free of DOM and network access.
 */
export type WaterNoticeKind =
  | 'doNotConsume'
  | 'boilWater'
  | 'qualityAdvisory'
  | 'cyanobacteria'
  | 'shortage'
  | 'spill'
  | 'other'

export const WATER_NOTICE_KINDS: ReadonlyArray<{ kind: WaterNoticeKind; label: string; color: string }> = [
  { kind: 'doNotConsume', label: 'Do not consume', color: '#7c3aed' },
  { kind: 'boilWater', label: 'Boil water', color: '#dc2626' },
  { kind: 'qualityAdvisory', label: 'Water quality advisory', color: '#f97316' },
  { kind: 'cyanobacteria', label: 'Cyanobacteria bloom', color: '#16a34a' },
  { kind: 'shortage', label: 'Water shortage', color: '#0284c7' },
  { kind: 'spill', label: 'Spill', color: '#475569' },
  { kind: 'other', label: 'Other notice', color: '#6b7280' },
]

const KIND_INFO = new Map(WATER_NOTICE_KINDS.map((entry, rank) => [entry.kind, { ...entry, rank }]))

export function noticeKindOf(type: string): WaterNoticeKind {
  const text = type.toLowerCase()
  if (/do not (consume|use|drink)/.test(text)) return 'doNotConsume'
  if (text.includes('boil')) return 'boilWater'
  if (text.includes('quality')) return 'qualityAdvisory'
  if (text.includes('cyanobacteria') || text.includes('algae')) return 'cyanobacteria'
  if (text.includes('shortage') || text.includes('conservation')) return 'shortage'
  if (text.includes('spill')) return 'spill'
  return 'other'
}

export function noticeKindLabel(kind: WaterNoticeKind): string {
  return KIND_INFO.get(kind)?.label ?? 'Other notice'
}

export function noticeKindColor(kind: WaterNoticeKind): string {
  return KIND_INFO.get(kind)?.color ?? '#6b7280'
}

/** The most severe of a facility's notices, which is the colour its point takes. */
export function mostSevereNoticeKind(kinds: readonly WaterNoticeKind[]): WaterNoticeKind | null {
  let best: WaterNoticeKind | null = null
  for (const kind of kinds) {
    if (best === null || (KIND_INFO.get(kind)?.rank ?? 99) < (KIND_INFO.get(best)?.rank ?? 99)) best = kind
  }
  return best
}

/**
 * Gives every notice an id of its own. The combined notices file truncates its ids,
 * so all 151 HealthSpace notices once shared one, and every facility listed all 151.
 * A repeated id takes the notice's source address, which is stable across reloads.
 */
export function withUniqueNoticeIds<T extends { id: string }>(rows: T[], sourceKey: (row: T) => string): T[] {
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.id, (counts.get(row.id) ?? 0) + 1)
  if (rows.every((row) => counts.get(row.id) === 1)) return rows
  const used = new Set<string>()
  return rows.map((row, index) => {
    if (counts.get(row.id) === 1) {
      used.add(row.id)
      return row
    }
    const base = `${row.id}|${sourceKey(row) || index}`
    let id = base
    for (let n = 2; used.has(id) || counts.has(id); n += 1) id = `${base}#${n}`
    used.add(id)
    return { ...row, id }
  })
}

/** The latest of the records' `scraped_at` stamps, read as the date the extract was taken. */
export function latestScrapedAt(values: Iterable<unknown>): Date | null {
  let latest: Date | null = null
  for (const value of values) {
    if (typeof value !== 'string') continue
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) continue
    if (!latest || date > latest) latest = date
  }
  return latest
}
