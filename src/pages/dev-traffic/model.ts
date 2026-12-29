import type { Database } from 'sql.js'
import { query } from './database'
export type Study = { id: string; title: string; day: string; lon: number; lat: number; url: string; source: string }
export type Weekly = { weekday: number; hour: number; vehicles: number; days: number }
export type Turn = {
  minute: number
  approach: 'N' | 'S' | 'E' | 'W'
  turn_left: number
  through: number
  turn_right: number
}
export type Movement = Pick<Turn, 'turn_left' | 'through' | 'turn_right'>
export const directions = ['N', 'S', 'E', 'W'] as const
export const maneuvers = ['turn_left', 'through', 'turn_right'] as const
export const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export function time(m: number) {
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
}
export function span(m: number, duration = 60) {
  return time(m) + '–' + time(m + duration)
}
export function studies(db: Database, classified = false) {
  const table = classified ? 'vehicle_classes' : 'turns'
  return query<Study>(
    db,
    'SELECT * FROM studies WHERE id IN (SELECT study FROM ' + table + ') ORDER BY title, day DESC',
  )
}
export function intervals(rows: Turn[], duration: number) {
  const minutes = new Set(rows.map((r) => r.minute))
  const starts = Array.from(minutes)
    .sort((a, b) => a - b)
    .filter((m) => duration === 15 || [15, 30, 45].every((delta) => minutes.has(m + delta)))
  return starts.map((start) => ({
    start,
    vehicles: rows
      .filter((r) => r.minute >= start && r.minute < start + duration)
      .reduce((n, r) => n + r.turn_left + r.through + r.turn_right, 0),
  }))
}
export function movements(rows: Turn[], start: number, duration: number) {
  return directions.map((approach) => {
    const total: Movement = { turn_left: 0, through: 0, turn_right: 0 }
    for (const r of rows) {
      if (r.approach === approach && r.minute >= start && r.minute < start + duration) {
        for (const key of maneuvers) total[key] += r[key]
      }
    }
    return { approach, ...total }
  })
}
export function typicalWeek(db: Database, year: number, month: string) {
  if (month === 'annual')
    return query<Weekly>(db, 'SELECT weekday,hour,vehicles,days FROM weekly WHERE year=? ORDER BY weekday,hour', [year])
  return query<Weekly>(
    db,
    `SELECT CAST(strftime('%w',day) AS INTEGER) weekday,hour,round(avg(vehicles)) vehicles,count(*) days
 FROM hourly WHERE channel='Road' AND day BETWEEN ? AND ? GROUP BY weekday,hour ORDER BY weekday,hour`,
    [month + '-01', month + '-31'],
  )
}
export const months = (db: Database) =>
  query<{ month: string }>(
    db,
    "SELECT DISTINCT substr(day,1,7) month FROM hourly WHERE channel='Road' ORDER BY month DESC",
  )
export const years = (db: Database) =>
  query<{ year: number }>(db, 'SELECT DISTINCT year FROM weekly ORDER BY year DESC')
