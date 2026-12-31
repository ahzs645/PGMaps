import { readFileSync } from 'node:fs'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { describe, expect, it } from 'vitest'
import { HISTORY_ID, parserUrl, recoverParserRows, SourceFormatError } from '@/lib/airQuality/source'
import { areaId, pstTime, STATION_COLUMNS, toArea, toHistory, toStation } from '@/lib/airQuality/records'
import { aqhiIndex, aqhiLabel } from '@/lib/airQuality/aqhi'
import { classify, viewById, VIEWS } from './views'
import { areaRecords, classCounts, classMatches, recordsCsv, startFrame, stationRecords, summarize } from './dashboard'
import { legendValue } from './Legend'

// The parser's answer as observed on 18 December 2026: PHP notices, then the rows, then an empty row.
const notices =
  '<br />\n<b>Deprecated</b>:  Creation of dynamic property CSV_To_API::$header_row is deprecated in <b>/usr/src/app/csv-to-api/class.csv-to-api.php</b> on line <b>37</b><br />\n'
const stationRow = {
  SERIAL_CODE: '428',
  EMS_ID: 'E289309',
  STATION_NAME: 'Abbotsford A Columbia Street',
  CITY: 'Abbotsford',
  STATION_OWNER: 'MVRD',
  LATITUDE: '49.0215',
  LONGITUDE: '-122.3265',
  STATUS: 'ON',
  PM25: '4.8',
  PM25_UNIT: 'ug/m3',
  PM25_24: '25',
  NO2: '0',
  NO2_UNIT: 'ppb',
  SO2: '',
  SO2_UNIT: '',
  WSPD_SCLR: '2.09',
  WSPD_UNIT: 'm/s',
  DATE: 'Friday 18 December 2026 1PM (PCT)',
  DATE_PST: '2026-12-18 12:00',
  URL: 'https://envistaweb.env.gov.bc.ca/StationReportFast.aspx?ST_ID=428',
}
const areaRow = {
  AQHI_AREA: 'Central Fraser Valley',
  LATITUDE: '49.05833333',
  LONGITUDE: '-122.25',
  DATE_LOCAL: '2026-12-18 13:00',
  VALUE: '2.5',
  FIRST_FORECAST: '3',
  SECOND_FORECAST: '',
  THIRD_FORECAST: '11',
  FOURTH_FORECAST: '2',
  DATE_PST: '2026-12-18 12:00',
  URL: 'https://www.env.gov.bc.ca/epd/bcairquality/data/aqhi.html?id=AQHI-CENTRAL_FRASER_VALLEY',
  FIRST_FORECAST_CHAR: '3',
  SECOND_FORECAST_CHAR: '',
  THIRD_FORECAST_CHAR: '10+',
  FOURTH_FORECAST_CHAR: '2',
  AQHICURRENT_Text1: 'Low Risk',
  AQHICURRENT_Text2: 'Enjoy your usual outdoor activities.',
  AQHICURRENT_Text3: 'Ideal air quality for outdoor activities.',
  AQHIPLUS_Text: '',
  VALUE_CHAR: '3',
  FIRST_FORECAST_LABEL: 'Today',
  SECOND_FORECAST_LABEL: 'Tonight',
  THIRD_FORECAST_LABEL: 'Tomorrow',
  FOURTH_FORECAST_LABEL: 'Tomorrow Night',
}

describe('the CSV parser answer', () => {
  it('recovers the rows behind the notices and drops the empty row', () => {
    const empty = Object.fromEntries(Object.keys(stationRow).map((key) => [key, '']))
    const rows = recoverParserRows(notices + JSON.stringify([stationRow, empty]), STATION_COLUMNS)
    expect(rows).toHaveLength(1)
    expect(rows[0].EMS_ID).toBe('E289309')
  })

  it('fails loudly when a column the page reads is gone or the body is not rows', () => {
    const renamed: Record<string, string> = { ...stationRow }
    delete renamed.EMS_ID
    expect(() => recoverParserRows(notices + JSON.stringify([renamed]), STATION_COLUMNS)).toThrow(/EMS_ID/)
    expect(() => recoverParserRows(notices + '<b>Bad data source</b>', STATION_COLUMNS)).toThrow(SourceFormatError)
    expect(() => recoverParserRows(notices + '[{"a": ', STATION_COLUMNS)).toThrow(/not valid JSON/)
  })

  it('asks the parser for JSON of an HTTPS source', () => {
    const url = new URL(parserUrl('https://www.env.gov.bc.ca/x.csv'))
    expect(url.origin).toBe('https://csv-parser.api.gov.bc.ca')
    expect(url.searchParams.get('source')).toBe('https://www.env.gov.bc.ca/x.csv')
    expect(url.searchParams.get('format')).toBe('json')
  })

  it('accepts station and AQHI IDs only, never a path', () => {
    for (const id of ['E315110', 'M108006', '0450307', '310', 'AQHI-CENTRAL_FRASER_VALLEY'])
      expect(HISTORY_ID.test(id)).toBe(true)
    for (const id of ['../x', 'e315110', 'AQHI-Smithers', 'E315110.csv', '']) expect(HISTORY_ID.test(id)).toBe(false)
  })
})

describe('records', () => {
  it('reads fixed PST as UTC−8 all year', () => {
    expect(pstTime('2026-12-18 12:00')).toBe(Date.UTC(2026, 11, 18, 20))
    expect(pstTime('2026-07-01 00:00')).toBe(Date.UTC(2026, 6, 1, 8))
    expect(pstTime('Friday 18 December')).toBeNull()
  })

  it('keeps blanks null and zero a reading, with the source unit', () => {
    const station = toStation(stationRow)!
    expect(station.values.NO2).toBe(0)
    expect(station.values.SO2).toBeNull()
    expect(station.units.PM25).toBe('ug/m3')
    expect(station.units.PM25_24).toBe('ug/m3')
    expect(station.values.WSPD_SCLR).toBe(2.09)
    expect(toStation({ ...stationRow, LATITUDE: '' })).toBeNull()
  })

  it('takes the area ID from its link and forecast labels from the row', () => {
    const area = toArea(areaRow)!
    expect(area.id).toBe('AQHI-CENTRAL_FRASER_VALLEY')
    expect(areaId({ AQHI_AREA: 'West Shore' })).toBe('AQHI-WEST_SHORE')
    expect(area.forecasts.map((f) => f.label)).toEqual(['Today', 'Tonight', 'Tomorrow', 'Tomorrow Night'])
    expect(area.forecasts[1].value).toBeNull()
    expect(area.forecasts[2].text).toBe('10+')
    expect(area.atRisk).toBe('Enjoy your usual outdoor activities.')
    expect(area.general).toBe('Ideal air quality for outdoor activities.')
  })

  it('orders a history oldest first, one row per hour, listing fields with values', () => {
    const history = toHistory('E315110', [
      { DATE_PST: '2026-12-18 13:00', STATION: 'Smithers', PM25: '0.5', O3: '' },
      { DATE_PST: '2026-12-18 12:00', STATION: 'Smithers', PM25: '2.8', O3: '' },
      { DATE_PST: '2026-12-18 12:00', STATION: 'Smithers', PM25: '9', O3: '' },
    ])
    expect(history.name).toBe('Smithers')
    expect(history.records.map((r) => r.values.PM25)).toEqual([2.8, 0.5])
    expect(history.fields).toEqual(['PM25'])
  })
})

describe('views', () => {
  it('keeps the B.C. mainland, Vancouver Island and Haida Gwaii in the overview without air-zone seams', () => {
    const file = readFileSync(new URL('./bc-overview.geojson', import.meta.url), 'utf8')
    const { features } = JSON.parse(file) as GeoJSON.FeatureCollection<GeoJSON.MultiPolygon>
    expect(features).toHaveLength(1)
    const [bc] = features
    expect(bc.geometry.coordinates.every((polygon) => polygon.length === 1)).toBe(true)
    const covers = (coordinates: [number, number]) => booleanPointInPolygon({ type: 'Point', coordinates }, bc)
    expect(covers([-122.75, 53.92])).toBe(true)
    expect(covers([-125.4, 49.5])).toBe(true)
    expect(covers([-132.5, 53.7])).toBe(true)
    expect(covers([-117, 55])).toBe(false)
    expect(covers([-122.3, 47.6])).toBe(false)
  })

  it('has the twelve source maps as eleven views plus the northeast region', () => {
    expect(VIEWS).toHaveLength(11)
    expect(new Set(VIEWS.map((v) => v.id)).size).toBe(11)
  })

  it('puts a boundary value in the higher class, as the source renderers do', () => {
    const pm25 = viewById('pm25')
    expect(classify(pm25, 25)?.color).toBe('#ffff00')
    expect(classify(pm25, 24.9)?.color).toBe('#A18A14')
    expect(classify(pm25, 0)?.color).toBe('#00ccff')
    expect(classify(pm25, 900)?.color).toBe('#660000')
    expect(classify(pm25, null)).toBeNull()
    expect(classify(viewById('pm25-24hr'), 25)?.label).toMatch(/High/)
  })

  it('rounds the AQHI half up and calls 11 and above 10+', () => {
    expect(aqhiIndex(1.49)).toBe(1)
    expect(aqhiIndex(1.5)).toBe(2)
    expect(aqhiIndex(14)).toBe(11)
    expect(aqhiLabel(11)).toBe('10+')
    expect(aqhiIndex(null)).toBeNull()
  })

  it('places a value inside its equal-width legend class', () => {
    const pm25 = viewById('pm25')
    expect(legendValue(pm25, 0)).toBe(0)
    expect(legendValue(pm25, 10)).toBeCloseTo(1.5)
    expect(legendValue(pm25, 600)).toBe(9.5)
    expect(legendValue(viewById('aqhi'), 2.4)).toBe(1.5)
    expect(legendValue(pm25, null)).toBeNull()
  })
})

describe('dashboard rows', () => {
  const now = Date.UTC(2026, 11, 18, 21)
  const station = toStation(stationRow)!
  const quiet = toStation({ ...stationRow, EMS_ID: 'E1', STATION_NAME: 'Quiet', PM25: '', PM25_24: '' })!

  it('colours a station by the view field and counts classes, no-data last', () => {
    const view = viewById('pm25-24hr')
    const records = stationRecords(view, [station, quiet], now)
    expect(records[0].color).toBe('#ff0000')
    expect(records[1].color).toBeNull()
    const counts = classCounts(view, records)
    expect(counts.map((c) => c.count)).toEqual([1, 0, 0, 1])
    expect(counts.at(-1)?.id).toBe('none')
    expect(records.filter((r) => classMatches(r, 'none')).map((r) => r.id)).toEqual(['E1'])
    expect(summarize(view, records)).toMatchObject({ total: 2, reporting: 1, aboveObjective: 1 })
  })

  it('marks a reading older than three hours stale', () => {
    const [fresh] = stationRecords(viewById('pm25'), [station], now)
    const [old] = stationRecords(viewById('pm25'), [station], now + 4 * 3_600_000)
    expect(fresh.stale).toBe(false)
    expect(old.stale).toBe(true)
  })

  it('shows a forecast period and writes the source identity to CSV', () => {
    const area = toArea(areaRow)!
    const [tomorrow] = areaRecords([area], '2', now)
    expect(tomorrow.text).toBe('10+')
    expect(tomorrow.color).toBe('#660000')
    const [tonight] = areaRecords([area], '1', now)
    expect(tonight.color).toBeNull()
    const csv = recordsCsv(viewById('aqhi'), [tomorrow])
    expect(csv.split('\n')[1]).toContain('AQHI-CENTRAL_FRASER_VALLEY')
    expect(csv).toContain('2026-12-18 12:00')
  })
})

describe('the PM2.5 forecast hours', () => {
  const times = ['2026-12-18T12:00:00Z', '2026-12-18T13:00:00Z', '2026-12-18T14:00:00Z']
  it('opens on the latest hour at or before now, or the first when the forecast starts later', () => {
    expect(startFrame(times, Date.parse('2026-12-18T13:30:00Z'))).toBe(1)
    expect(startFrame(times, Date.parse('2026-12-19T00:00:00Z'))).toBe(2)
    expect(startFrame(times, Date.parse('2026-12-18T09:00:00Z'))).toBe(0)
    expect(startFrame([], 0)).toBe(0)
  })
})
