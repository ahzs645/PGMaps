import { afterEach, describe, expect, it, vi } from 'vitest'
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import { HAZARDS } from './catalog'
import { hurricaneCategory, readCyclone } from './cyclones'
import { approximateEnergy, DEPTH_SCALE, energyLabel, readEarthquakes } from './earthquakes'
import { CWFIS_CITATION, fireDanger } from './fireDanger'
import { detectionTime, fireRecord, fires } from './fires'
import { chartDay, fronts } from './fronts'
import { hazardLayers, sourceId } from './layers'
import { milton, miltonAxes, MILTON_WIND_BANDS, TROPICAL_REPLAY_TIMES } from './milton'
import { DAY, features, HOUR, officialLink, type Props } from './records'
import { selectHazards } from './selection'
import { arcFeatures } from './transport'
import { discussionAxes, tropicalAxes } from './tropicalAxes'
import { canadianWarnings, readNorway, readWarning, usBulletin, usWarnings } from './warnings'

const now = Date.UTC(2026, 11, 29, 19)
const feature = (properties: Props, depth = 10): GeoJSON.Feature<GeoJSON.Point, Props> => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [-123, 49, depth] },
  properties,
})
const area = (properties: Props): GeoJSON.Feature<GeoJSON.Polygon, Props> => ({
  type: 'Feature',
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-123, 49],
        [-123, 50],
        [-122, 50],
        [-123, 49],
      ],
    ],
  },
  properties,
})
const signal = () => new AbortController().signal

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('USGS summary', () => {
  it('keeps the source clock, missing impact values and valid zeroes', () => {
    const feed = readEarthquakes(
      {
        metadata: { generated: now },
        features: [
          feature(
            {
              mag: 4.8,
              time: now - HOUR,
              mmi: null,
              felt: 0,
              tsunami: 1,
              alert: 'yellow',
              url: 'https://earthquake.usgs.gov/earthquakes/eventpage/test',
            },
            0,
          ),
          feature({ mag: null, time: now }),
          feature({ mag: 2.6, time: null }),
          feature({ mag: 3, time: now, type: 'quarry blast' }),
        ],
      },
      now + 1,
    )
    expect(feed.asOf).toBe(now)
    expect(feed.records).toHaveLength(1)
    const report = feed.records[0]
    expect(report.depth).toBe(0)
    expect(report.rows).toContainEqual(['Felt reports', 0])
    expect(report.rows).toContainEqual(['PAGER impact', 'yellow'])
    expect(report.rows).toContainEqual(['ShakeMap peak', undefined])
    expect(report.note).toContain('tsunami product')
    expect(report.url).toMatch(/^https:\/\/earthquake\.usgs\.gov\//)
    expect(approximateEnergy(5) / approximateEnergy(4)).toBeCloseTo(31.6228, 4)
    expect(energyLabel(5.8)).toBe('≈ 32 TJ')
  })

  it('filters the weekly snapshot by magnitude and (start, end] without aging out stale or archived events', () => {
    const feed = readEarthquakes(
      {
        metadata: { generated: now },
        features: [1, 0, -HOUR + 1, -HOUR, -DAY, -7 * DAY].map((offset, i) =>
          feature({ time: now + offset, mag: 3 + i }),
        ),
      },
      now + DAY,
    )
    const stale = selectHazards('earthquakes', feed, { time: null, quakeHours: 1, minMagnitude: 5 }, now + DAY)
    expect(stale.records.map((item) => item.magnitude)).toEqual([5])
    expect(stale.status).toMatchObject({
      state: 'stale',
      asOf: now,
      count: 1,
      message: 'Older report · 1 h through 2026-12-29 19:00 UTC',
      credit: 'USGS · M5.0+ · 1 h',
    })
    const archive = { ...feed, archive: true }
    expect(selectHazards('earthquakes', archive, { time: null }, now + 10 * DAY).status).toMatchObject({
      count: 4,
      state: 'ready',
    })
    const day = selectHazards('earthquakes', archive, { time: null, quakeHours: 24 }, now + 10 * DAY)
    expect(day.records.map((item) => item.magnitude)).toEqual([4, 5, 6])
    expect(day.status.message).toBe('24 h through 2026-12-29 19:00 UTC')
  })

  it('distinguishes an empty frame from missing coverage and a clipped historical week', () => {
    const feed = readEarthquakes(
      {
        metadata: { generated: now },
        features: [feature({ time: now - 2 * HOUR, mag: 6 }), feature({ time: now - 3 * DAY, mag: 4 })],
      },
      now,
    )
    const empty = selectHazards('earthquakes', feed, { time: now - DAY, quakeHours: 24 }, now)
    expect(empty.status).toMatchObject({
      state: 'empty',
      count: 0,
      message: 'No matches · 24 h through 2026-12-28 19:00 UTC',
    })
    const linked = selectHazards('earthquakes', feed, { time: now - DAY, quakeHours: 168 }, now)
    expect(linked.status).toMatchObject({
      state: 'stale',
      count: 1,
      asOf: now,
      message: 'Partial 7 d · 2026-12-22 19:00 UTC to 2026-12-28 19:00 UTC',
      credit: 'USGS · M2.5+ · Partial 7 d · 2026-12-22 19:00 UTC to 2026-12-28 19:00 UTC',
    })
    expect(selectHazards('earthquakes', feed, { time: now - 7 * DAY }, now).status.message).toContain(
      'Outside the USGS week',
    )
    expect(selectHazards('earthquakes', feed, { time: now + 1 }, now).status.message).toContain('Observations only')
  })

  it('selects only earthquakes already reported at the shared clock and prevents future forecasts', () => {
    const feed = readEarthquakes(
      {
        features: [
          feature({ mag: 6, time: now }, 450),
          feature({ mag: 2.9, time: now - DAY }, 50),
          feature({ mag: 5, time: now - HOUR }, 70),
        ],
      },
      now,
    )
    expect(feed.records.map((item) => item.color)).toEqual(DEPTH_SCALE.map((d) => d.color))
    expect(
      selectHazards('earthquakes', feed, { time: now - HOUR, minMagnitude: 4 }, now).records.map((r) => r.magnitude),
    ).toEqual([5])
    expect(selectHazards('earthquakes', feed, { time: now + DAY }, now).status.state).toBe('empty')
    expect(selectHazards('earthquakes', feed, { time: null }, now + HOUR).status.state).toBe('stale')
  })
})

describe('Tropical analysis', () => {
  it('keeps cyclone forecast and analysis products distinct, including the empty basin case', () => {
    expect(readCyclone(3, area({ prob2day: '0%', prob7day: '0%' }))).toEqual([])
    const forecast = readCyclone(
      5,
      feature({
        maxwind: 120,
        tau: 12,
        ssnum: 4,
        validtime: '202410090000',
        stormname: 'Test',
        mslp: 0,
        idp_filedate: now,
      }),
    )[0]
    expect(forecast.title).toContain('Forecast position')
    expect(forecast.label).toBe('+12 h')
    expect(forecast.rows).toContainEqual(['Hurricane category', 4])
    expect(forecast.rows).toContainEqual(['Position time', '2024-10-09 00:00 UTC'])
    expect(forecast.rows).toContainEqual(['Pressure', undefined])
    expect(readCyclone(7, area({ stormname: 'Test' }))[0].note).toContain('uncertainty')
    expect([63, 64, 83, 96, 113, 137].map(hurricaneCategory)).toEqual([0, 1, 2, 3, 4, 5])
    expect(
      selectHazards('hurricanes', { source: 'NHC', asOf: now, records: [] }, { time: null }, now).status.state,
    ).toBe('empty')
    expect(
      selectHazards('hurricanes', { source: 'NHC', asOf: now, records: [], partial: true }, { time: null }, now).status
        .state,
    ).toBe('stale')
  })

  it('keeps the NHC advisory wind polygon and respects the wind threshold, units and cycle', () => {
    const p = { stormid: 'AL142024', radii: 50, advnum: '14', idp_filedate: now, ne: 45, se: 25, sw: 10, nw: 0 }
    const source = area(p)
    const [field] = readCyclone(16, source)
    expect(field.title).toBe('AL142024 · 50 kt wind radii')
    expect(field.color).toBe(MILTON_WIND_BANDS[1].color)
    expect(field.geometry).toBe(source.geometry)
    expect(field.rows).toContainEqual(['NE · SE · SW · NW', '45 · 25 · 10 · 0 nmi'])
    expect(field.until).toBe(now + 6 * HOUR)
    expect(readCyclone(16, area({ ...p, radii: 72 }))).toEqual([])
    expect(readCyclone(16, area({ ...p, idp_filedate: undefined }))).toEqual([])
  })

  it('limits a tropical coastal warning to its source advisory cycle', () => {
    const records = readCyclone(8, {
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [
          [-82, 28],
          [-82, 27],
        ],
      },
      properties: { stormname: 'Test', tcww: 'HWR', idp_filedate: now, advisnum: '6' },
    })
    const feed = { records, source: 'NOAA NHC', asOf: now }
    expect(records[0].label).toBe('Hurricane warning')
    expect(selectHazards('hurricanes', feed, { time: now }, now).records).toHaveLength(1)
    expect(selectHazards('hurricanes', feed, { time: now + 6 * HOUR }, now).records).toHaveLength(0)
  })

  it('plots only coordinates stated in an appropriate NHC discussion section', () => {
    const records = discussionAxes(
      `...TROPICAL WAVES...
An Atlantic tropical wave lies along 55W, from 05N to 20N.
A wave is near 40W.
...MONSOON TROUGH/ITCZ...
The monsoon trough runs from 10N86W to 06N95W. The ITCZ
extends from 06N95W to 07.5N110W and to 08N121W. Convection from 15N90W to 20N91W.
...FORECAST...
The ITCZ will move from 11N80W to 12N81W.`,
      '202601010405-KNHC-AXPZ20-TWDEP',
      now,
    )
    expect(records.map((x) => x.title)).toEqual(['Tropical wave', 'Monsoon trough', 'ITCZ'])
    expect(records[0].geometry.coordinates).toEqual([
      [-55, 5],
      [-55, 20],
    ])
    expect(records[2].geometry.coordinates).toEqual([
      [-95, 6],
      [-110, 7.5],
      [-121, 8],
    ])
    const reference = miltonAxes()
    expect(reference.records.filter((r) => r.geometry.type === 'Point')).toHaveLength(2)
    expect(reference.records.filter((r) => r.geometry.type === 'LineString')).toHaveLength(2)
    expect(reference.records.some((r) => r.title === 'ITCZ')).toBe(false)
  })

  it('keeps a recent NHC discussion through midnight when one basin is unavailable', async () => {
    vi.useFakeTimers()
    const issued = Date.UTC(2024, 9, 8, 22, 5)
    vi.setSystemTime(issued + 3 * HOUR)
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          'AXPZ20 KNHC 082203\nTWDEP\nTropical Weather Discussion\n2205 UTC Tue Oct 8 2024\n...MONSOON TROUGH/ITCZ...\nThe ITCZ extends from 05N104W to 08N110W.',
        ),
      )
    vi.stubGlobal('fetch', fetch)
    const result = await tropicalAxes(signal())
    expect(result.asOf).toBe(issued)
    expect(result.partial).toBe(true)
    expect(result.records[0].title).toBe('ITCZ')
    expect(result.records[0].url).toContain('202410082205-KNHC-AXPZ20-TWDEP')
  })

  it('reports the announced NHC winter pause without reviving old analysis', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })))
    const result = await tropicalAxes(signal())
    expect(result.records).toHaveLength(0)
    expect(result.note).toContain('paused')
  })

  it('moves the NHC wind sectors with the archived forecast, showing explicit wind thresholds', () => {
    expect(TROPICAL_REPLAY_TIMES).toHaveLength(9)
    const first = milton(null)
    expect(first.asOf).toBe(Date.UTC(2024, 9, 8, 15))
    expect(first.records.filter((r) => r.geometry.type === 'Polygon').map((r) => r.color)).toEqual(
      MILTON_WIND_BANDS.map((d) => d.color),
    )
    const ring = first.records.find((r) => r.geometry.type === 'Polygon')!.geometry as GeoJSON.Polygon
    expect(ring.coordinates[0][0]).toEqual(ring.coordinates[0][ring.coordinates[0].length - 1])
    expect(ring.coordinates[0][0][1]).toBeCloseTo(22.7 + 90 / 60, 2)
    const next = milton(TROPICAL_REPLAY_TIMES[4])
    expect(next.records.find((r) => r.radius === 11)?.geometry.coordinates).toEqual([-81.5, 28.1])
    expect(next.records.find((r) => r.radius === 11)?.rows).toContainEqual(['Wind', '85 kt'])
    const last = milton(TROPICAL_REPLAY_TIMES[8])
    expect(last.records.filter((r) => r.geometry.type === 'Polygon')).toHaveLength(1)
    expect(selectHazards('hurricanes', last, { time: null }, now).status.state).toBe('ready')
  })
})

describe('Warning products and coverage', () => {
  it('uses the issue and expiration window, preserving watches before onset', () => {
    const issued = now - HOUR,
      expires = now + HOUR
    const watch = readWarning(
      area({ prod_type: 'Tornado Watch', issuance: issued, onset: now + HOUR / 2, expiration: expires }),
      false,
    )[0]
    const flood = readWarning(area({ prod_type: 'Flood Warning', issuance: issued, expiration: expires }), false)[0]
    const feed = { records: [watch, flood], asOf: now, source: 'NWS' }
    expect(selectHazards('warnings-us', feed, { time: issued, tornadoOnly: true }, now).records).toEqual([watch])
    expect(selectHazards('warnings-us', feed, { time: expires }, now).records).toEqual([])
    expect(readWarning(area({ alert_name_en: 'Rain', status_en: 'Cancelled' }), true)).toHaveLength(0)
    const undated = readWarning(area({ prod_type: 'Flood Watch' }), false)
    expect(selectHazards('warnings-us', { ...feed, records: undated }, { time: now - DAY }, now).records).toEqual([])
  })

  it('labels a working ECCC relay if the direct feed returns HTML', async () => {
    const data = area({
      Alert_Name_En: 'Rainfall Warning',
      Risk_Colour: 'Orange',
      Effective_Date: now,
      Expiry_Date: now + HOUR,
    })
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('<html></html>'))
      .mockResolvedValueOnce(Response.json({ features: [data] }))
    vi.stubGlobal('fetch', fetch)
    const result = await canadianWarnings(signal())
    expect(result.source).toContain('Esri Canada')
    expect(result.records[0]).toMatchObject({
      title: 'Rainfall Warning',
      color: '#fb923c',
      from: now,
      until: now + HOUR,
    })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('does not report no warnings during an empty NWS zone refresh', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ features: [] }))
      .mockResolvedValueOnce(Response.json({ features: [] }))
      .mockResolvedValueOnce(
        Response.json({
          updated: now,
          features: [
            area({ event: 'Tornado Warning', status: 'Actual', effective: now - HOUR, expires: now + HOUR, id: 'one' }),
          ],
        }),
      )
    vi.stubGlobal('fetch', fetch)
    const fallback = await usWarnings(signal())
    expect(fallback.partial).toBe(true)
    expect(fallback.records[0].tornado).toBe(true)
    expect(fallback.note).toContain('polygon')
  })

  it('keeps zone watches while recovering storm polygons from CAP', async () => {
    const watch = area({ prod_type: 'Tornado Watch', issuance: now, cap_id: 'zone' })
    const cap = { status: 'Actual', messageType: 'Alert', effective: now, expires: now + HOUR }
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ features: [watch] }))
      .mockResolvedValueOnce(
        Response.json({
          updated: now,
          features: [
            area({ ...cap, id: 'zone', event: 'Tornado Watch' }),
            area({ ...cap, id: 'polygon', event: 'Tornado Warning' }),
            area({ ...cap, id: 'cancelled', event: 'Tornado Warning', messageType: 'Cancel' }),
          ],
        }),
      )
    vi.stubGlobal('fetch', fetch)
    const result = await usWarnings(signal())
    expect(result.partial).toBe(true)
    expect(result.records.map((r) => r.title)).toEqual(['Tornado Watch', 'Tornado Warning'])
  })

  it('reads only the matching NWS bulletin without sending unrelated URL requests', async () => {
    const url = 'https://api.weather.gov/alerts/urn:oid:2.49.1'
    const feature = area({ prod_type: 'Tornado Watch', issuance: now, url })
    expect(readWarning(feature, false)[0].bulletinUrl).toBe(url)
    const fetch = vi.fn().mockResolvedValueOnce(
      Response.json({
        id: url,
        properties: {
          status: 'Actual',
          messageType: 'Alert',
          description: 'Official description',
          instruction: 'Official instruction',
        },
      }),
    )
    vi.stubGlobal('fetch', fetch)
    await expect(usBulletin('https://example.org/alerts/urn:oid:2.49.1', signal())).rejects.toThrow()
    await expect(usBulletin(url, signal())).resolves.toBe('Official description\n\nOfficial instruction')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('selects the WPC chart for the UTC day, with no invented intraday motion', async () => {
    expect(chartDay('Cold Front Valid: Wed Morning Dec 30 2026')).toBe(Date.UTC(2026, 11, 30))
    const fetch = vi.fn()
    for (const day of [29, 30, 31])
      fetch.mockResolvedValueOnce(
        Response.json({
          features: [
            {
              properties: {
                feat: 'Stationary Front Valid',
                popupconte: 'Stationary Front Valid: Dec ' + day + ' 2026',
                idp_filedate: now,
              },
              geometry: {
                type: 'LineString',
                coordinates: [
                  [-122, 49],
                  [-123, 50],
                ],
              },
            },
          ],
        }),
      )
    vi.stubGlobal('fetch', fetch)
    const chosen = selectHazards('fronts', await fronts(signal()), { time: now + DAY }, now)
    expect(chosen.records).toHaveLength(1)
    expect(chosen.records[0]).toMatchObject({ line: 'stationary', from: Date.UTC(2026, 11, 30) })
  })
})

describe('Fires, boundaries and hotspot detections', () => {
  it('converts valid NOAA UTC ordinals, including leap years', () => {
    expect(detectionTime(2026363, '0726')).toBe(Date.UTC(2026, 11, 29, 7, 26))
    expect(detectionTime(2024366, 30)).toBe(Date.UTC(2024, 11, 31, 0, 30))
    expect(detectionTime(2025366, '1234')).toBeUndefined()
    expect(detectionTime(2025000, '2400')).toBeUndefined()
  })

  it('does not use present-day BC points as historical incidents', async () => {
    expect(fireRecord(feature({ FIRE_STATUS: 'Out' }), true)).toEqual([])
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValueOnce(
        Response.json({
          features: [feature({ FIRE_STATUS: 'Under Control', CURRENT_SIZE: 2.5, IGNITION_DATE: now - DAY })],
        }),
      )
    vi.stubGlobal('fetch', fetch)
    const result = await fires(false, signal())
    expect(result.note).toContain('BC only')
    expect(result.records[0].rows).toContainEqual(['Reported area', '2.5 ha'])
    expect(selectHazards('wildfires', result, { time: now - DAY }, now).records).toHaveLength(0)
  })
})

describe('Canadian fire danger snapshot', () => {
  const polygon = (GRIDCODE: unknown, Updated = '2026-12-08 21:00:09') => area({ GRIDCODE, Updated })

  it('preserves GRIDCODE 0–4, labels incomplete coverage and never invents a UTC issue time', async () => {
    const polygons = [0, 1, 2, 3, 4, 5, null, -1].map((code) => polygon(code))
    polygons.push(polygon(0, '2026-02-31 21:00:09'), polygon(1, ''))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ features: polygons })))
    const feed = await fireDanger(signal())
    expect(feed.records.map(({ title, color }) => [title, color])).toEqual([
      ['Low fire danger', '#0000FF'],
      ['Moderate fire danger', '#00E000'],
      ['High fire danger', '#FFFF00'],
      ['Very High fire danger', '#E0A000'],
      ['Extreme fire danger', '#FF0000'],
    ])
    expect(feed.records[0].rows).toContainEqual(['Relay update', '2026-12-08 21:00:09'])
    for (const time of [null, TROPICAL_REPLAY_TIMES[0], now + DAY]) {
      const view = selectHazards('fire-danger', feed, { time }, now)
      expect(view.records).toBe(feed.records)
      expect(view.status).toMatchObject({ state: 'stale', count: 5, asOf: null })
      expect(view.status.message).toContain('Partial coverage')
      expect(view.status.message).toContain('2026-12-08')
      expect(view.status.credit).toContain(CWFIS_CITATION)
      expect(view.status.credit).toContain('Esri Canada relay 2026-12-08')
      expect(view.status.credit).not.toContain('UTC')
    }
  })

  it('rejects undated or mixed-day sets instead of assigning a single snapshot date', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ features: [polygon(0, ''), polygon(1, '2026-12-08 25:00:00')] }))
      .mockResolvedValueOnce(Response.json({ features: [polygon(2), polygon(3, '2026-12-07 21:00:00')] }))
    vi.stubGlobal('fetch', fetch)
    await expect(fireDanger(signal())).rejects.toThrow('No dated')
    await expect(fireDanger(signal())).rejects.toThrow('Mixed')
  })
})

describe('Norway alerts', () => {
  const p = {
    eventAwarenessName: 'Severe icing on ships',
    area: 'BnS',
    geographicDomain: 'marine',
    riskMatrixColor: 'Orange',
    status: 'Actual',
    type: 'Update',
    web: 'https://www.met.no/warnings',
  }
  const valid = { ...area(p), when: { interval: [now + HOUR, now + 2 * HOUR] } }
  const data = { lang: 'en', lastChange: new Date(now).toISOString(), features: [valid] }
  it('shows issued upcoming notices in latest mode and honours the reported interval on the clock', () => {
    const feed = readNorway(data)
    expect(feed.asOf).toBe(now)
    expect(feed.partial).toBe(false)
    expect(feed.records[0]).toMatchObject({
      title: 'Severe icing on ships',
      subtitle: 'BnS · marine',
      color: '#fb923c',
      url: p.web,
    })
    expect(selectHazards('warnings-no', feed, { time: null }, now).records).toHaveLength(1)
    expect(selectHazards('warnings-no', feed, { time: now }, now).records).toHaveLength(0)
    expect(selectHazards('warnings-no', feed, { time: now + HOUR }, now).records).toHaveLength(1)
    expect(selectHazards('warnings-no', feed, { time: now + 2 * HOUR }, now).records).toHaveLength(0)
  })
  it('rejects tests, cancellations, incomplete dates, unsafe links and invalid feeds', () => {
    const feed = readNorway({
      ...data,
      features: [
        area(p),
        { ...valid, properties: { ...p, type: 'Cancel' } },
        { ...valid, properties: { ...p, status: 'Test' } },
        { ...valid, properties: { ...p, type: 'Alert', web: 'https://met.no.example.org' } },
      ],
    })
    expect(feed.partial).toBe(true)
    expect(feed.records).toHaveLength(1)
    expect(feed.records[0].url).toBeUndefined()
    expect(() => readNorway({ ...data, lastChange: 'n/a' })).toThrow()
  })
})

describe('Remote inputs and rendering contract', () => {
  it('follows a hosted feature service transfer-limit flag and paginates by raw records', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          features: [feature({ id: 1 }), { geometry: null }],
          properties: { exceededTransferLimit: true },
        }),
      )
      .mockResolvedValueOnce(Response.json({ features: [feature({ id: 2 })] }))
    vi.stubGlobal('fetch', fetch)
    const result = await arcFeatures('https://example.org/layer', signal())
    expect(result.items).toHaveLength(2)
    expect(result.partial).toBe(false)
    expect(fetch.mock.calls[1][0]).toContain('resultOffset=2')
  })

  it('rejects invalid sources, locations and off-domain detail links', () => {
    expect(() => features({ error: { message: 'No data' } })).toThrow()
    expect(features({ features: [{ properties: {}, geometry: { type: 'Point', coordinates: [1801, 45] } }] })).toEqual(
      [],
    )
    expect(officialLink('https://fakeweather.gov/a', 'weather.gov')).toBeUndefined()
    expect(officialLink('https://api.weather.gov/abc', 'weather.gov')).toBe('https://api.weather.gov/abc')
    const malformed = { properties: {}, geometry: { type: 'MultiPolygon', coordinates: [[[null, null, null, null]]] } }
    expect(features({ features: [malformed, area({})] })).toEqual([area({})])
  })

  it('keeps all screen layers map-local with unique names and explicit sources', () => {
    const ids = new Set<string>()
    for (const { id } of HAZARDS) {
      const layers = hazardLayers(id)
      expect(layers.length).toBeGreaterThan(0)
      expect(
        validateStyleMin({
          version: 8,
          sources: { [sourceId(id)]: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } },
          layers,
        }),
      ).toEqual([])
      for (const layer of layers) {
        expect(ids.has(layer.id)).toBe(false)
        expect(layer).toHaveProperty('source', sourceId(id))
        ids.add(layer.id)
      }
    }
  })
})
