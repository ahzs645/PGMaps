import { median } from '@/lib/median'
import type { FigureTarget } from '../campusStatsLink'
import type { CampusStats, StatPlace, StatProfile } from '../campusStatsTypes'
import { reached, roomId } from '../campusStatsView'

// Map labels often show the number alone, even for a classroom or an office. Use the directory's
// purpose words, in order for mixed uses (e.g. Lab Office). Never put a raw title in a legend.
const uses = [
  ['Offices', /\boffices?\b/i],
  ['Labs', /\b(?:labs?|laboratory|laboratories)\b/i],
  ['Teaching', /\b(?:classrooms?|lecture|seminar|tutor)\b/i],
  ['Study', /\bstudy\b/i],
  ['Meetings', /\b(?:meeting|board ?room|breakout)\b/i],
  ['Food & lounges', /\b(?:lounge|coffee|dining|food|lunch)\b/i],
] as const

export function roomUse(name: string) {
  const purpose = name.split(' · ')[0]
  return uses.find(([, words]) => words.test(purpose))?.[0] ?? 'Other'
}

type Pair = { room: StatPlace; washroom: number; exit: number }
export interface RoomUseRow {
  label: string
  total: number
  count: number
  washroom: number
  exit: number
  example: StatPlace
}

/** Both medians use exactly the same rooms. A missing walk is never a zero. */
export function roomUsesData(
  stats: Pick<CampusStats, 'rooms' | 'field'>,
  target: FigureTarget,
  profile: StatProfile,
  building = '',
) {
  const field = (kind: FigureTarget) =>
    new Map(
      stats
        .field(kind, profile)
        .filter(reached)
        .map((row) => [roomId(row.room), row]),
    )
  const washrooms = field('washroom')
  const exits = field('exit')
  const groups = new Map<string, { total: number; pairs: Pair[] }>()
  let total = 0
  let paired = 0
  let unconfirmed = 0
  for (const room of stats.rooms) {
    if (building && room.building !== building) continue
    const use = roomUse(room.name)
    const group = groups.get(use) ?? { total: 0, pairs: [] }
    groups.set(use, group)
    group.total++
    total++
    const washroom = washrooms.get(roomId(room))
    const exit = exits.get(roomId(room))
    if (!washroom || !exit || !Number.isFinite(washroom.metres) || !Number.isFinite(exit.metres)) continue
    paired++
    if (washroom.unconfirmedLift || exit.unconfirmedLift) unconfirmed++
    group.pairs.push({ room, washroom: washroom.metres, exit: exit.metres })
  }

  const rows: RoomUseRow[] = []
  for (const [label, { total, pairs }] of groups) {
    if (!pairs.length) continue
    const washroom = median(pairs.map((pair) => pair.washroom))!
    const exit = median(pairs.map((pair) => pair.exit))!
    const selected = target === 'washroom' ? washroom : exit
    const gap = (pair: Pair) => Math.abs(pair[target] - selected)
    const example = pairs.reduce((best, pair) => (gap(pair) < gap(best) ? pair : best)).room
    rows.push({ label, total, count: pairs.length, washroom, exit, example })
  }
  rows.sort((a, b) => b[target] - a[target] || a.label.localeCompare(b.label))
  return { total, paired, unconfirmed, rows }
}
