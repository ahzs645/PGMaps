import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import initSqlJs, { type Database } from 'sql.js'
import { activeRows, activeStudies, byApproach, observedWindows } from './active'
import { features, historyBySite, readCorridors, query } from './database'
import { intervals, movements, typicalWeek, studies, type Turn } from './model'
import type { Corridor } from './princeGeorge'
import { describe, expect, it, beforeAll, afterAll } from 'vitest'
import {
  bands,
  colorFor,
  filterRows,
  mapPoints,
  noVolume,
  normalize,
  recordsAtPoint,
  roadWidth,
  scopeRows,
  yearOptions,
} from './data'

let db: Database
let corridors: Record<string, Corridor>
beforeAll(async () => {
  const SQL = await initSqlJs({
    wasmBinary: Uint8Array.from(
      readFileSync(new URL('../../../node_modules/sql.js/dist/sql-wasm.wasm', import.meta.url)),
    ).buffer,
  })
  db = new SQL.Database(
    gunzipSync(readFileSync(new URL('../../../public/data/traffic/traffic.sqlite.gz', import.meta.url))),
  )
  corridors = readCorridors(db)
})
afterAll(() => db?.close())

const point = (properties: Record<string, unknown>, coordinates = [-122.77, 53.9]) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates },
  properties,
})

describe('Traffic volumes', () => {
  it('keeps dated Prince George report readings separate from the undated map value', () => {
    const coordinates = [
      [
        [-122.78, 53.9],
        [-122.78, 53.92],
      ],
    ]
    const data = normalize('roads', {
      features: [
        {
          geometry: { type: 'MultiLineString', coordinates },
          properties: {
            SEGMENT_NUMBER: '544',
            MAP_RENDERING_AADT: 19706.87,
            LAST_UPDATE_DATETIME: '2012-12-13T08:00:00Z',
          },
        },
      ],
    })
    const province = scopeRows(data, 'roads', 'bc', corridors)
    expect(province[0].volume).toBe(19707)
    expect(yearOptions(province)).toEqual([])
    const pg = scopeRows(data, 'roads', 'pg', corridors)
    const rows = filterRows(pg, 'P-42-1NS', 0, 'annual')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: '544', volume: 23390, year: 2025 })
    expect(mapPoints(rows[0])).toEqual(coordinates.flat())
    expect(filterRows(pg, 'Hwy 97', 2020, 'summer').find((r) => r.id === '544')?.volume).toBe(23508)
    expect(filterRows(pg, '544', 2017, 'annual')).toEqual([])
  })

  it('retains the reviewed labels without the geometry service and never fills blank years', () => {
    const rows = scopeRows([], 'roads', 'pg', corridors)
    expect(rows).toHaveLength(13)
    expect(filterRows(rows, '', 2017, 'annual')).toHaveLength(9)
    expect(filterRows(rows, '', 2025, 'summer').map((r) => r.volume)).toEqual([23619])
    expect(filterRows(rows, '', 0, 'annual')[0].year).toBe(2017)
    for (const r of rows) {
      expect(r.url).toContain('SEGMENT_NUMBER=' + r.id)
      expect(r.stationUrl).toMatch(/pdbSiteId=\d+$/)
      expect(yearOptions([r]).reverse()).toEqual(r.readings?.map(([year]) => year))
    }
  })

  it('keeps repeated City count IDs distinct and locations unmeasured', () => {
    const fields = { StreetName1: 'Patricia Blvd ', StreetName2: 'Dominion St ', CountID: 'ac27' }
    const rows = normalize('city', { features: [point({ ...fields, gisuid: 1 }), point({ ...fields, gisuid: 2 })] })
    expect(filterRows(rows, 'dominion patricia', 0, 'annual').map((r) => r.id)).toEqual(['1', '2'])
    expect(rows[0].volume).toBeUndefined()
    expect(yearOptions(rows)).toEqual([])
  })

  it('links co-located surveys by survey ID and filters on survey date', () => {
    const survey = { START_DATE: 'OCT 02 2006', SURVEY_ID: 912, SURVEY_NUMBER: 100911 }
    const rows = normalize('surveys', {
      features: [
        point(survey),
        point({ ...survey, START_DATE: 'MAY 05 2005', SURVEY_ID: 947 }),
        point({ ...survey, SURVEY_ID: 918 }, [-123.1, 49.3]),
      ],
    })
    expect(scopeRows(rows, 'surveys', 'pg', corridors)).toHaveLength(2)
    expect(recordsAtPoint(rows, rows[0]).map((r) => r.id)).toEqual(['912', '947'])
    expect(filterRows(rows, '', 2005, 'annual')).toEqual([rows[1]])
    expect(rows[0].url).toContain('tsgCheckBox.1=912')
  })

  it('distinguishes station reports and skips links with no PDB identifier', () => {
    const rows = normalize('stations', {
      features: [16595, 24563, null].map((PDB_SITE_ID) => point({ TMS_EXT_ID: 642, PDB_SITE_ID })),
    })
    expect(new Set(rows.map((r) => r.id)).size).toBe(3)
    expect(rows[0].url).toContain('pdbSiteId=16595')
    expect(rows[2].url).toBeUndefined()
  })

  it('uses the same TRADAS code for a monitoring station and its local highway section', () => {
    const [station] = normalize('stations', { features: [point({ SITE_CODE: ' P-42-1NS ' })] })
    const section = scopeRows([], 'roads', 'pg', corridors).find((row) => row.id === '544')
    expect(station.station).toBe('P-42-1NS')
    expect(section?.station).toBe(station.station)
    expect(station.url).toBeUndefined()
  })

  it('does not add opposite directions or turn a missing AADT into zero', () => {
    const rows = normalize('history', {
      features: [
        point({ TMP_ID: '42-015E', AADT: 9640, LAST_YEAR: 2002 }),
        point({ TMP_ID: '42-015W', AADT: 12679, LAST_YEAR: 2002 }),
        point({ TMP_ID: 'other', AADT: null, LAST_YEAR: 2000 }),
      ],
    })
    expect(filterRows(rows, '', 2002, 'annual').map((r) => r.volume)).toEqual([12679, 9640])
    expect(rows[2].volume).toBeUndefined()
    expect(colorFor('history', rows[2].volume)).toBe(noVolume)
    for (const band of bands) expect(colorFor('roads', band.min)).toBe(band.color)
  })
})

describe('Traffic database', () => {
  it('retains the five indexed map layers and scales width by traffic', () => {
    expect(features(db, 'city').features.length).toBe(169)
    expect(features(db, 'roads').features.length).toBe(641)
    expect(roadWidth(23000)).toBeGreaterThan(roadWidth(5000))
    expect(roadWidth(undefined)).toBeLessThan(roadWidth(1000))
    expect(db.exec('PRAGMA integrity_check')[0].values[0][0]).toBe('ok')
  })
  it('keeps annual profiles separate from measured months and missing dates', () => {
    const profile = typicalWeek(db, 2025, 'annual')
    expect(profile).toHaveLength(168)
    expect(profile.find((r) => r.weekday === 5 && r.hour === 16)).toMatchObject({ vehicles: 2170, days: 46 })
    expect(typicalWeek(db, 2025, '2025-09').reduce((n, v) => n + v.days, 0)).toBe(25 * 24)
    expect(typicalWeek(db, 2026, '2026-07')).toEqual([])
    expect(db.exec("select count(*) from hourly where day like '2025-%' and channel='Road'")[0].values[0][0]).toBe(8184)
  })
  it('reconciles classes, approach directions and continuous hour windows', () => {
    const rows = query<Turn>(db, "SELECT * FROM turns WHERE study='912'")
    expect(intervals(rows, 60)).toHaveLength(93)
    expect(intervals(rows, 60).find((r) => r.start === 960)?.vehicles).toBe(3386)
    const north = movements(rows, 0, 15)[0]
    expect(north).toEqual({ approach: 'N', turn_left: 1, through: 11, turn_right: 16 })
    expect(movements(rows, 0, 15)[2].turn_left).toBe(1)
    expect(db.exec("SELECT sum(vehicles) FROM vehicle_classes WHERE study='912'")[0].values[0][0]).toBe(39690)
    const city = query<Turn>(db, "select * from turns where study='pg-106-2008-04-07'")
    expect(intervals(city, 60).some((i) => i.start === 900)).toBe(false)
    expect(studies(db, true).length).toBeGreaterThan(60)
  })
  it('restricts safety overlays to the same year and proximity without summing sources', () => {
    expect(
      db.exec("SELECT sum(amount) FROM matched_safety WHERE source='ICBC' AND year=2024 AND segment='544'")[0]
        .values[0][0],
    ).toBe(115)
    expect(
      db.exec("SELECT count(*) FROM matched_safety WHERE source='WARS' AND year=2024 AND segment='544'")[0]
        .values[0][0],
    ).toBe(2)
    expect(db.exec("SELECT count(*) FROM matched_safety WHERE year=2024 AND segment='332'")[0].values[0][0]).toBe(0)
  })
})

describe('Observed traffic history and active travel', () => {
  it('preserves individual annual and summer values and gaps', () => {
    const series = historyBySite(db)
    expect(series.size).toBe(3229)
    const id = '42-005N'
    const site = { id, title: id, detail: '', anchor: [0, 0] as [number, number], readings: series.get(id) }
    expect(filterRows([site], '', 1995, 'annual')[0].volume).toBe(4401)
    expect(filterRows([site], '', 1995, 'summer')[0].volume).toBe(4988)
    expect(filterRows([site], '', 1996, 'annual')).toEqual([])
    expect(filterRows([{ ...site, readings: series.get('11-001N') }], '', 1993, 'summer')).toEqual([])
  })
  it('distinguishes walking across a leg from cycling into the intersection', () => {
    const rows = activeRows(db, 'walk', '912')
    expect(byApproach(rows, 0, 0).map((r) => r.count)).toEqual([7, 11, 18, 63])
    expect(observedWindows(rows, 60)).toHaveLength(93)
    expect(activeStudies(db, 'cycle').find((r) => r.id === '933')).toMatchObject({ count: 24, periods: 28 })
    expect(activeStudies(db, 'walk').find((r) => r.id === '933')).toMatchObject({ count: 6, periods: 28 })
  })
  it('keeps the supplied survey observations without treating unused PED sheets as counts', () => {
    const walks = activeStudies(db, 'walk')
    expect(walks.find((s) => s.id === '65')).toMatchObject({ count: 245, periods: 32 })
    expect(walks.find((s) => s.id === '69')).toMatchObject({ count: 151, periods: 32 })
    expect(walks.some((s) => ['73', '78'].includes(s.id))).toBe(false)
    expect(studies(db, true).some((s) => s.id === '78')).toBe(true)
    expect(byApproach(activeRows(db, 'walk', '50'), 0, 0).map((r) => r.count)).toEqual([3, 0, 7, 4])
  })
  it('keeps the extra hour of vehicle counts in Houston separate from the walking survey', () => {
    const rows = query<Turn>(db, "SELECT * FROM turns WHERE study='86'")
    expect(intervals(rows, 15)).toHaveLength(36)
    expect(intervals(rows, 60).find((r) => r.start === 840)?.vehicles).toBe(731)
    expect(movements(rows, 900, 15)[1].turn_left).toBe(6)
    expect(movements(rows, 900, 15)[3].through).toBe(64)
    expect(activeStudies(db, 'walk').find((s) => s.id === '86')).toMatchObject({ count: 54, periods: 32 })
    expect(observedWindows(activeRows(db, 'walk', '86'), 60).some((r) => r.start === 840)).toBe(false)
  })
  it('uses the original Burns Lake crossing times and omits the empty vehicle sheets', () => {
    const rows = activeRows(db, 'walk', '131')
    expect(activeStudies(db, 'walk').find((s) => s.id === '131')).toMatchObject({ count: 389, periods: 17 })
    expect(byApproach(rows, 0, 0).map((r) => r.count)).toEqual([21, 218, 140, 10])
    expect(observedWindows(rows, 60).find((r) => r.start === 870)?.count).toBe(157)
    expect(studies(db).some((s) => s.id === '131')).toBe(false)
    expect(studies(db, true).some((s) => s.id === '131')).toBe(false)
  })
  it('maps the checked Nelson scans and keeps the separate Salmo sites apart', () => {
    const walks = activeStudies(db, 'walk')
    expect(walks.find((s) => s.id === '493')).toMatchObject({ count: 1826, periods: 48 })
    expect(byApproach(activeRows(db, 'walk', '493'), 0, 0).map((r) => r.count)).toEqual([239, 556, 558, 473])
    const rows = query<Turn>(db, "SELECT * FROM turns WHERE study='492'")
    expect(intervals(rows, 60)).toEqual([{ start: 975, vehicles: 1546 }])
    expect(walks.some((s) => s.id === '1510')).toBe(false)
    expect(db.exec("SELECT count(*) FROM reviewed_counts WHERE survey='1510'")[0].values[0][0]).toBe(160)
  })
  it('keeps walking-only observations, bicycle turns and partial shift boundaries separate', () => {
    expect(activeStudies(db, 'walk').find((s) => s.id === '731')).toMatchObject({ count: 503, periods: 28 })
    expect(activeStudies(db, 'cycle').find((s) => s.id === '1489')).toMatchObject({ count: 45, periods: 24 })
    expect(studies(db).some((s) => ['731', '1251', '1372'].includes(s.id))).toBe(false)
    const rows = query<Turn>(db, "SELECT * FROM turns WHERE study='1925'")
    expect(intervals(rows, 15)).toHaveLength(32)
    expect(intervals(rows, 60).some((r) => r.start === 555)).toBe(false)
  })
  it('does not join morning and afternoon, or infer a missing quarter-hour', () => {
    const rows = activeRows(db, 'walk', 'pg-106-2008-04-07')
    expect(observedWindows(rows, 60).map((o) => o.start)).not.toContain(900)
    expect(observedWindows(rows, 15)).toHaveLength(22)
  })
})
