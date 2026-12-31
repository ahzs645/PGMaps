import { describe, expect, it, vi } from 'vitest'
import { imageryCredit, IMAGERY_LAYERS, metadataUrl, tileTemplate, type ImageryId } from './catalogue'
import { fetchFrames, readFrames, readSmoke, resolveFrame } from './frames'

function product(id: ImageryId) {
  return IMAGERY_LAYERS.find((entry) => entry.id === id)!
}
const at = (hour: number, minute = 0, second = 0) => Date.UTC(2026, 11, 29, hour, minute, second)
const now = at(19, 30)

describe('Weather Studio imagery sources', () => {
  it('offers all 35 original ECCC field/model pairs with distinct provider requests', () => {
    const forecasts = IMAGERY_LAYERS.filter((layer) => layer.forecast)
    expect(new Set(forecasts.map(metadataUrl)).size).toBe(35)
    expect(new Set(IMAGERY_LAYERS.map((layer) => layer.id)).size).toBe(IMAGERY_LAYERS.length)
    for (const layer of forecasts) {
      expect(layer.legendUrl).toContain('GetLegendGraphic')
      expect(layer.source).toMatchObject({ service: 'wms', style: expect.any(String) })
      expect(layer.defaultOpacity).toBeGreaterThan(0)
      expect(layer.defaultOpacity).toBeLessThanOrEqual(1)
    }
  })

  it('pins valid time and run separately across changes in forecast cadence', () => {
    const layer = product('gdps-temperature')
    const frames = readFrames(
      layer,
      `
      <Layer><Name>other</Name><Dimension name="time">2026-04-01</Dimension></Layer>
      <Layer><Name>GDPS_15km_AirTemp_2m</Name>
        <Dimension name="reference_time" default="2026-12-29T12:00:00Z">2026-12-28T12:00:00Z/2026-12-29T12:00:00Z/PT12H</Dimension>
        <Dimension units="ISO8601" name="time">2026-12-29T18:00:00Z/2026-12-29T20:00:00Z/PT1H,2026-12-29T20:00:00Z/2026-12-30T05:00:00Z/PT3H</Dimension>
      </Layer>`,
      now,
    )
    expect(frames.times).toEqual([at(18), at(19), at(20), at(23), at(26), at(29)])
    expect(frames.run).toBe(at(12))
    expect(resolveFrame(layer, frames, null, now).time).toBe(at(19))
    expect(resolveFrame(layer, frames, at(22), now).time).toBe(at(23))
    expect(resolveFrame(layer, frames, at(31), now).state).toBe('unavailable')
    const url = new URL(tileTemplate(layer, at(23), frames.run))
    expect(url.searchParams.get('DIM_REFERENCE_TIME')).toBe('2026-12-29T12:00:00Z')
    expect(url.searchParams.get('TIME')).toBe('2026-12-29T23:00:00Z')
    expect(url.searchParams.get('BBOX')).toBe('{bbox-epsg-3857}')
    expect(url.searchParams.get('STYLES')).toBe('TEMPERATURE-LINEAR')
  })

  it('does not substitute a neighbouring WMS layer, invalid period, or future observation', () => {
    const radar = product('radar')
    const xml = `<Layer><Name>RADAR_1KM_RRAI</Name>
        <Dimension name="time">junk,2026-12-29/2026-12-30/PT0M,2026-12-29/2026-12-30/P1M,2026-12-29T19:12:00Z/2026-12-29T19:36:00Z/PT6M</Dimension>
        <Dimension name="reference_time" default="2026-12-29T18:00:00Z"></Dimension>
      </Layer>`
    const frames = readFrames(radar, xml, now)
    expect(frames.times).toEqual([at(19, 12), at(19, 18), at(19, 24), at(19, 30)])
    expect(frames.run).toBeNull()
    expect(resolveFrame(radar, frames, at(19, 23), now).time).toBe(at(19, 18))
    expect(resolveFrame(radar, frames, at(19, 32), now).time).toBeNull()
    expect(readFrames(product('radar-snow'), xml, now).times).toEqual([])
  })

  it('preserves irregular NOAA scan seconds and indicates old feeds without re-dating them', () => {
    const radar = product('nexrad')
    const frames = readFrames(
      radar,
      `<Layer><Name>conus:conus_bref_qcd</Name>
      <Dimension name='time'>2026-12-29T17:07:48.000Z,2026-12-29T17:05:51.000Z</Dimension></Layer>`,
      now,
    )
    expect(frames.times).toEqual([at(17, 5, 51), at(17, 7, 48)])
    expect(resolveFrame(radar, frames, null, now)).toMatchObject({ stale: true, time: at(17, 7, 48) })
    expect(resolveFrame(radar, frames, now, now).state).toBe('unavailable')
    const url = new URL(tileTemplate(radar, at(17, 5, 51), null))
    expect(url.searchParams.get('TIME')).toBe('2026-12-29T17:05:51Z')
    expect(url.searchParams.has('DIM_REFERENCE_TIME')).toBe(false)
  })

  it('bounds recent IMERG playback and looks up historical frames without filling gaps', () => {
    const imerg = product('imerg')
    const frames = readFrames(
      imerg,
      `<Domains><Domain>1998-01-01T00:00:00Z/2025-01-01T00:00:00Z/PT30M,2025-01-02T00:00:00Z/2026-12-29T13:30:00Z/PT30M</Domain></Domains>`,
      now,
    )
    expect(frames.times).toHaveLength(96)
    expect(resolveFrame(imerg, frames, now, now)).toMatchObject({ time: at(13, 30), stale: false })
    expect(resolveFrame(imerg, frames, Date.UTC(2025, 0, 1, 0, 30), now).time).toBeNull()
    expect(resolveFrame(imerg, frames, Date.UTC(2025, 0, 1, 9), now).state).toBe('unavailable')
    const archive = resolveFrame(imerg, frames, Date.UTC(2024, 4, 7, 11, 49), now)
    expect(archive.time).toBe(Date.UTC(2024, 4, 7, 11, 30))
    expect(tileTemplate(imerg, archive.time!, null)).toContain(
      '/2024-05-07T11:30:00Z/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png',
    )
    expect(tileTemplate(product('viirs'), now, null)).toContain(
      '/2026-12-29/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpeg',
    )
  })

  it('keeps HLS observations on the published UTC day and identifies the correct sensor and credit', () => {
    const latest = Date.UTC(2026, 11, 27)
    for (const [id, sensor] of [
      ['hls-l30', 'L30'],
      ['hls-s30', 'S30'],
    ] as const) {
      const layer = product(id)
      const frames = readFrames(layer, '<Domain>2026-01-01/2026-12-24/P1D,2026-12-26/2026-12-27/P1D</Domain>', now)
      expect(frames.times).toHaveLength(240)
      expect(resolveFrame(layer, frames, null, now)).toMatchObject({ time: latest, stale: false })
      expect(resolveFrame(layer, frames, null, latest + 8 * 86400_000).stale).toBe(true)
      expect(resolveFrame(layer, frames, latest + 86399_000, now).time).toBe(latest)
      expect(resolveFrame(layer, frames, latest + 86400_000, now).time).toBeNull()
      expect(resolveFrame(layer, frames, Date.UTC(2026, 11, 25), now).time).toBeNull()
      const name = `HLS_${sensor}_Nadir_BRDF_Adjusted_Reflectance/default/`
      expect(metadataUrl(layer)).toContain(name + 'GoogleMapsCompatible_Level12/all/1998-01-01.xml')
      expect(tileTemplate(layer, latest, null)).toContain(
        name + '2026-12-27/GoogleMapsCompatible_Level12/{z}/{y}/{x}.png',
      )
      expect(imageryCredit(layer, latest)).toContain(
        id === 'hls-l30' ? 'USGS Landsat 8/9' : 'modified Copernicus Sentinel data (2026)',
      )
    }
  })

  it('groups real HMS polygon features by observed UTC end and rejects malformed or reversed intervals', () => {
    const plume = (Start: string, End_: string) => ({
      type: 'Feature' as const,
      geometry: {
        type: 'Polygon' as const,
        coordinates: [
          [
            [0, 0],
            [0, 1],
            [1, 1],
            [0, 0],
          ],
        ],
      },
      properties: { Density: 'Light', Start, End_ },
    })
    const frames = readSmoke({
      type: 'FeatureCollection',
      features: [
        plume('2026363 1300', '2026363 1600'),
        plume('2026363 1400', '2026363 1600'),
        plume('2026363 1300', '2026363 1100'),
        plume('2026363 1500', '2026366 1600'),
        plume('2026363 1300', '2026363 2401'),
      ],
    })
    expect(frames.times).toEqual([at(16)])
    expect(frames.plumes?.get(at(16))?.features).toHaveLength(2)
    expect(resolveFrame(product('smoke'), frames, at(15), now).time).toBeNull()
  })
})

it('keeps Meteosat footprints and times distinct between similarly named longitude sectors', () => {
  const xml = `<Layer><Name>msg_fes:ir108</Name><Dimension name="time">2020-09-01T00:00:00.000Z/2026-12-29T19:00:00.000Z/PT15M</Dimension></Layer>
    <Layer><Name>msg_iodc:ir108</Name><Dimension name="time">2026-12-29T18:15:00Z</Dimension></Layer>`
  const west = product('meteosat')
  const indian = product('meteosat-indian')
  const frames = readFrames(west, xml, now)
  expect(frames.times).toHaveLength(96)
  expect(resolveFrame(west, frames, null, now).time).toBe(at(19))
  expect(readFrames(indian, xml, now).times).toEqual([at(18, 15)])
  expect(west.bounds).not.toEqual(indian.bounds)
  expect(new URL(tileTemplate(indian, at(18, 15), null)).searchParams.get('LAYERS')).toBe('msg_iodc:ir108')
})

it('clips a GIBS domain to published tiles when the two newest scans still return 404', async () => {
  const response = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response('<Domain>2026-12-29T17:00:00Z/2026-12-29T18:00:00Z/PT10M</Domain>'))
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(new Response(null, { headers: { 'Content-Type': 'image/png' } }))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  try {
    const frames = await fetchFrames(product('goes'), new AbortController().signal)
    expect(frames.times[frames.times.length - 1]).toBe(at(17, 40))
    expect(response.mock.calls[1][1]?.method).toBe('HEAD')
    expect(response.mock.calls[3][0]).toContain('/2026-12-29T17:40:00Z/GoogleMapsCompatible_Level6/0/0/0.png')
  } finally {
    vi.useRealTimers()
    response.mockRestore()
  }
})
