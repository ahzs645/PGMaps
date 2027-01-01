import { greatest, groups } from 'd3'
import type { RoomStat } from '../campusStatsTypes'
import { spreadOf } from '../campusStatsView'
import { storeyElevation, storeyName } from '../mapFloors'

/** Each block is one building, floor label and physical entrance height. A floor can split even within one building. */
export function campusSection(rows: readonly RoomStat[]) {
  const located = rows.flatMap((row) => {
    const { entryHeight, storey } = row.room
    if (entryHeight === undefined) return []
    const elevation = storeyElevation(storey) + entryHeight
    return Number.isFinite(elevation) ? [{ row, elevation }] : []
  })
  const blocks = groups(located, ({ row: { room }, elevation }) => [room.building, room.storey, elevation].join('/'))
    .map(([id, entries]) => {
      const {
        row: { room },
        elevation,
      } = entries[0]
      const { rooms, median } = spreadOf(entries.map(({ row }) => row))
      return {
        id,
        building: room.building,
        storey: room.storey,
        elevation,
        count: entries.length,
        reached: rooms.length,
        median: rooms.length ? median : undefined,
        furthest: rooms.at(0),
        unconfirmed: rooms.some((row) => row.unconfirmedLift),
      }
    })
    .sort((a, b) => a.building.localeCompare(b.building) || b.elevation - a.elevation)
  const floors = groups(blocks, (block) => block.storey).map(([storey, levels]) => {
    const heights = new Set(levels.map((level) => level.elevation))
    return {
      storey,
      count: levels.reduce((n, level) => n + level.count, 0),
      heights: heights.size,
      span: Math.max(...heights) - Math.min(...heights),
    }
  })
  return {
    blocks,
    buildings: groups(blocks, (block) => block.building),
    split: greatest(floors, (floor) => floor.span),
    longestMedian: greatest(blocks, (block) => block.median ?? -1),
    omitted: rows.length - located.length,
  }
}

/** The report has a row at each occupied height. A gap never reads as a zero-metre walk. */
export function elevationMatrix({ blocks, buildings }: ReturnType<typeof campusSection>, title: string) {
  const rows = groups(blocks, (block) => block.storey + '/' + block.elevation)
    .map(([, levels]) => levels)
    .sort((a, b) => b[0].elevation - a[0].elevation)
  return {
    kind: 'matrix' as const,
    version: 1 as const,
    options: {
      title,
      description:
        'Columns are buildings. Rows give the map elevation of room entrances. Gaps mean no room with a mapped walk at that height.',
    },
    rows: rows.map(([level]) => `${level.elevation} m · ${storeyName(level.storey)}`),
    columns: buildings.map(([building]) => building),
    cells: rows.map((levels) =>
      buildings.map(([building]) => levels.find((level) => level.building === building)?.median ?? null),
    ),
    unit: 'm',
    decimals: 0,
  }
}
