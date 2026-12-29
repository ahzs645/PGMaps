import type { Database } from 'sql.js'
import { query } from './database'
import { directions, type Study, type Turn } from './model'

export type Mode = 'walk' | 'cycle'
export type ActiveStudy = Study & { count: number; periods: number }
export type ActiveRow = Pick<Turn, 'minute' | 'approach'> & { count: number }

const modes = {
  walk: ['pedestrian_crossings', 'pedestrians'],
  cycle: ['bicycle_turns', 'turn_left+through+turn_right'],
} as const

export function activeStudies(db: Database, mode: Mode) {
  const [table, measure] = modes[mode]
  return query<ActiveStudy>(
    db,
    `SELECT s.*,sum(${measure}) AS count,count(distinct minute) AS periods
    FROM studies s JOIN ${table} a ON s.id=a.study GROUP BY s.id ORDER BY s.title, s.day DESC`,
  )
}

export function activeRows(db: Database, mode: Mode, study: string) {
  const [table, measure] = modes[mode]
  return query<ActiveRow>(
    db,
    `SELECT minute,approach,${measure} AS count FROM ${table} WHERE study=? ORDER BY minute`,
    [study],
  )
}

// A survey can cover several disjoint shifts. Never join across a break.
export function observedWindows(rows: ActiveRow[], minutes: number) {
  const periods = new Map<number, number>()
  for (const row of rows) periods.set(row.minute, (periods.get(row.minute) ?? 0) + row.count)
  const result: { start: number; count: number }[] = []
  for (const start of periods.keys()) {
    let count = 0
    let m = start
    while (m < start + minutes && periods.has(m)) {
      count += periods.get(m)!
      m += 15
    }
    if (m === start + minutes) result.push({ start, count })
  }
  return result
}
export function byApproach(rows: ActiveRow[], start: number, minutes: number) {
  return directions.map((approach) => ({
    approach,
    count: rows.reduce(
      (sum, r) =>
        sum +
        (r.approach === approach && (!minutes || (r.minute >= start && r.minute < start + minutes)) ? r.count : 0),
      0,
    ),
  }))
}
