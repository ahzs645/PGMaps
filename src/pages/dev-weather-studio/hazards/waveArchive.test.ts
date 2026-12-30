import { expect, it } from 'vitest'
import { utc, type HazardRecord } from './records'
import { waveArchive } from './waveArchive'

const at = (day: number, hour: number, minute = 0) => Date.UTC(2024, 9, day, hour, minute)
const analyses = (records: HazardRecord[]) => records.filter((r) => r.subtitle === 'Atlantic · NHC analysis')
const trails = (records: HazardRecord[]) => records.filter((r) => r.title === 'Wave history')
const paths = (records: HazardRecord[]) => records.filter((r) => r.motionEstimate && r.geometry.type === 'LineString')
const row = (record: HazardRecord, label: string) => record.rows.find(([name]) => name === label)?.[1]

it('uses only available discussions at the nine Milton times and keeps analysis times separate', () => {
  // Frame DDHH, nominal discussion DDHH (+5 min), surface analysis DDHH, limits, motion paths.
  const cases = [
    [815, 812, 806, 2, 2],
    [900, 818, 812, 1, 1],
    [912, 906, 900, 2, 2],
    [1000, 918, 912, 2, 2],
    [1012, 1006, 1000, 1, 1],
    [1100, 1018, 1012, 3, 2],
    [1112, 1106, 1100, 2, 2],
    [1212, 1206, 1206, 2, 0],
    [1312, 1306, 1300, 3, 3],
  ]
  const time = (ddhh: number, minute = 0) => at(Math.floor(ddhh / 100), ddhh % 100, minute)
  for (const [frame, nominal, base, count, estimates] of cases) {
    const current = time(frame)
    const original = waveArchive(current)
    const projected = waveArchive(current, true)
    expect(analyses(original)).toHaveLength(count)
    expect(paths(projected)).toHaveLength(estimates)
    expect(original.some((record) => record.motionEstimate || row(record, 'Reported at +6 h'))).toBe(false)
    for (const record of analyses(projected)) {
      expect(record.url).toContain('202410' + String(nominal).padStart(4, '0') + '05-KNHC-AXNT20-TWDAT')
      expect(record.from).toBe(time(base))
      expect(row(record, 'Nominal discussion')).toBe(utc(time(nominal, 5)))
      expect(record.note).toContain('moving ' + row(record, 'Reported motion'))
    }
  }
})

it('leaves open-ended waves as northern limits and skips imprecise positions', () => {
  const first = analyses(waveArchive(at(8, 15)))
  expect(first.map((r) => r.geometry)).toEqual([
    { type: 'Point', coordinates: [-30.5, 18] },
    { type: 'Point', coordinates: [-55, 17] },
  ])
  expect(row(first[0], 'Southern limit')).toBe('Unspecified')
  expect(row(first[0], 'Reported motion')).toBe('westward around 10 kt')
  // The next discussion gives 55W/56W for the second wave. No midpoint.
  expect(analyses(waveArchive(at(8, 18, 5))).map((r) => r.geometry.coordinates)).toEqual([[-31, 18]])
  // A paired coordinate for a nearby low is not a wave axis.
  expect(analyses(waveArchive(at(11, 0, 5))).map((r) => r.geometry.coordinates)).toEqual([
    [
      [-43, 3],
      [-43, 13],
    ],
  ])
  // "From the Windward Islands" specifies no northern latitude.
  expect(analyses(waveArchive(at(10, 12))).map((r) => r.geometry.coordinates)).toEqual([[-39, 14]])
})

it('links only consecutive northern limits and compares a prior estimate with the next report', () => {
  const records = waveArchive(at(9, 12), true)
  // The Antilles wave moved from 58W back to 57W in successive analyses.
  expect(trails(records).map((r) => r.geometry.coordinates)).toEqual([
    [
      [-30.5, 18],
      [-31, 18],
      [-32, 18],
      [-34, 17],
    ],
  ])
  const first = analyses(records)[0]
  expect(row(first, 'Previous analysis')).toBe('2024-10-08 18:00 UTC')
  expect(row(first, 'PGMaps prior +6 h estimate')).toBe('33.1°W')
  expect(row(first, 'Reported at +6 h')).toBe('34°W')
  expect(trails(waveArchive(at(11, 12)))[0].rows).toHaveLength(5)
  // 56W/57W is ambiguous. No track to the 58W analysis after the gap.
  expect(trails(waveArchive(at(13, 12))).map((r) => r.geometry.coordinates)).toEqual([
    [
      [-30, 23],
      [-31, 23],
    ],
    [
      [-75, 18],
      [-76, 18],
    ],
  ])
})

it('plots the speed endpoints from the analysis only and keeps latitude fixed', () => {
  const records = waveArchive(at(9, 12), true)
  const path = paths(records)[0]
  expect(path.line).toBe('dashed')
  expect(path.geometry.coordinates).toEqual([
    [-34, 17],
    [expect.closeTo(-35.044987, 5), 17],
    [expect.closeTo(-35.567481, 5), 17],
  ])
  expect(row(path, 'Reported motion')).toBe('westward at 10 to 15 kt')
  expect(row(path, 'Estimate at')).toBe('2024-10-09 06:00 UTC')
  expect(row(path, 'Nominal discussion')).toBe('2024-10-09 06:05 UTC')
  expect(records.filter((r) => r.motionEstimate && r.geometry.type === 'Point').map((r) => row(r, 'This dot'))).toEqual(
    ['10 kt', '15 kt', '5 kt', '10 kt'],
  )
  expect(paths(waveArchive(at(8, 15), true))[0].geometry.coordinates).toEqual([
    [-30.5, 18],
    [expect.closeTo(-31.550754, 5), 18],
  ])
})

it('refuses ambiguous motion, conflicting analysis clocks and dates outside the replay', () => {
  expect(paths(waveArchive(at(11, 0), true)).map((r) => row(r, 'Start'))).toEqual(['41°W · 16°N', '63°W · 17°N'])
  expect(paths(waveArchive(at(12, 18, 5), true)).map((r) => row(r, 'Start'))).toEqual(['30°W · 22°N', '56°W · 15°N'])
  const ambiguous = waveArchive(at(12, 12), true)
  expect(ambiguous).toHaveLength(2)
  expect(ambiguous.every((r) => r.note?.includes('Timing is uncertain'))).toBe(true)
  expect(trails(waveArchive(at(12, 12, 5)))).toEqual([])
  for (const time of [NaN, Infinity, at(8, 15) - 1, at(13, 12) + 1]) {
    expect(waveArchive(time, true)).toEqual([])
  }
})
