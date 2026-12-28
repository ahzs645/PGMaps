import type { Campus, Floor } from './campus'

// The embedded GeoToolkit renderer reads the full drawing. The host needs only
// the searchable entries, their sheet coordinates and the source credit.
export interface GuideEntry {
  id: string
  kind: 'building' | 'place' | 'theatre'
  code: string
  lines: string[]
  point: [number, number]
}
export type GuideSheet = { entries: GuideEntry[]; credit: string }
export type GuidePacket = { directory: GuideSheet; site: GuideSheet }
export type GuideOptions = { interactive?: boolean; selected?: string; portrait?: boolean; frame?: number[] }

export const entryName = (e: GuideEntry) => e.lines.join(' ')
export const entryType = (e: GuideEntry) =>
  ({ building: 'Building', place: 'Service', theatre: 'Lecture theatre' })[e.kind]
export function findEntries(entries: GuideEntry[], query: string) {
  const q = query
    .trim()
    .toLowerCase()
    .replace(/^0(?=\d-)/, '')
  if (!q) return entries
  const words = q.split(/\s+/)
  return entries.filter((e) => {
    const text = (entryType(e) + ' ' + e.code + ' ' + entryName(e)).toLowerCase()
    return e.code.toLowerCase() === q || (q.length > 1 && words.every((w) => text.includes(w)))
  })
}

// Approved crosswalk to visitor drawing labels. Some 200-series rooms are
// displayed on Floor 1. A diagram dot never defines a route endpoint itself.
const links: Record<string, [string, Floor]> = {
  p2: ['03-1079', '2'],
  p6: ['07-240', '1'],
  p15: ['07-204', '1'],
  pA: ['06-213', '2'],
  pB: ['07-238', '1'],
  pC: ['07-212', '1'],
  pD: ['07-150', '1'],
  pE: ['07-152', '1'],
  pF: ['07-158', '1'],
  pG: ['09-200', '1'],
  pH: ['08-164', '1'],
  pI: ['08-166', '1'],
}
export function guidePlace(entry: GuideEntry, directory: Campus['directory']) {
  const match = links[entry.id]
  return match ? directory.pick(...match) : undefined
}
