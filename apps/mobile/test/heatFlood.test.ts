import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { FLOOD_BASIN_PAINT, floodEndpoints } from '@/maps/pgdata/floodData'
import { BC_RFC_ARCGIS_ROOT, BC_RFC_SNOW_BASINS_URL } from '@/lib/studyArea/rfc'
import { SURFACE_ID, defaultSurface, surfaceLayer } from '@/maps/pgdata/surfaceTemperature'
import { floodMap, byFloodRisk, floodBasins } from '../src/maps/flood'
import { BasinsLayer, SurfaceRaster } from '../src/maps/EnvironmentalLayers'

const native = vi.hoisted(
  () =>
    new Map<
      string,
      {
        tiles?: string[]
        layout?: { visibility?: string }
        paint?: Record<string, unknown>
        maxzoom?: number
        beforeId?: string
      }
    >(),
)
vi.mock('@maplibre/maplibre-react-native', () => {
  const mount = (props: { id: string; children: ReactNode; beforeId?: string }) => {
    native.set(props.id, props)
    return props.children ?? null
  }
  return { GeoJSONSource: mount, Layer: mount, RasterSource: mount }
})

describe('Field flood stations and basin context', () => {
  const station = { Station_ID: 'ABC', Station_Name: 'River level', LONGITUDE: -122, LATITUDE: 54 }
  const get = vi.fn(async (url: string) => {
    const data = url.includes('StationInformation')
      ? { ...station, Current_Reading_: '=5 m', Return_Period: '<1Y', Updated_at: 1797025800000 }
      : {
          ...station,
          Latest_Reading: '=0.7 m',
          Return_Period_OBS: '<1Y',
          Return_Period_FOR: url.includes('CLM_') ? '5-10Y' : '2-5Y',
          Forecast_maximum_in_5_days: '=8 m',
          Issued_at: '17 Dec',
          Basin: 'Northern',
        }
    return new Response(JSON.stringify({ features: [{ attributes: data }] }))
  })
  it('uses each RFC service and colours and filters by the selected return period', async () => {
    const data = []
    for (const mode of ['current', 'clever', 'coffee'] as const) {
      const record = await floodMap({ get, signal: new AbortController().signal }, mode)
      expect(get).toHaveBeenCalledWith(floodEndpoints(BC_RFC_ARCGIS_ROOT)[mode])
      expect(record.note).toContain('BC River Forecast Centre')
      data.push(record.places[0])
    }
    expect(data.map((p) => p.facts?.flood?.score)).toEqual([0, 5, 2])
    expect(byFloodRisk(data, 'all')).toBe(data)
    expect(byFloodRisk(data, '2y')).toEqual(data.slice(1))
    expect(byFloodRisk(data, '5y')).toEqual([data[1]])
    expect(data[1].detail).toContain('Five-day maximum · 8 m')
    expect(data[2].detail).toContain('Issued · 17 Dec')
    expect(data[0].detail.join(' ')).not.toContain('Five-day maximum')
  })
  it('rejects an ArcGIS error instead of replacing displayed observations with an empty forecast', async () => {
    await expect(
      floodMap(
        {
          get: async () => new Response(JSON.stringify({ error: { message: 'Unavailable' } })),
          signal: new AbortController().signal,
        },
        'coffee',
      ),
    ).rejects.toThrow('Unavailable')
  })
  it('loads the web snow-basin service and hides the layer without losing its source', async () => {
    const json = vi.fn(
      async <T>(_url: string) => ({ type: 'FeatureCollection', features: [{ properties: { basinID: 1 } }] }) as T,
    )
    const basins = await floodBasins({ json: async <T>(url: string) => (await json(url)) as T })
    expect(json).toHaveBeenCalledWith(BC_RFC_SNOW_BASINS_URL)
    for (const visible of [true, false]) {
      native.clear()
      renderToStaticMarkup(createElement(BasinsLayer, { overlay: { basins, visible } }))
      expect(native.has('flood-snow-basins')).toBe(true)
      expect(native.get('flood-basin-fill')?.paint).toEqual(FLOOD_BASIN_PAINT.fill)
      expect(native.get('flood-basin-line')?.layout?.visibility).toBe(visible ? 'visible' : 'none')
    }
  })
})

it('uses the same surface tiles as the web and keeps the old period drawn through native hand-off', () => {
  const date = '2026-08-05'
  const previous = '2026-07-28'
  const state = {
    choice: { ...defaultSurface('2026-11-25'), enabled: true, date },
    frames: [
      { slot: 0 as const, role: 'shown' as const, key: previous, value: previous },
      { slot: 1 as const, role: 'incoming' as const, key: date, value: date },
    ],
    change: () => {},
    shown: previous,
    pending: true,
  }
  renderToStaticMarkup(createElement(SurfaceRaster, { state }))
  expect(native.get(SURFACE_ID)?.tiles).toEqual(surfaceLayer(previous).tiles)
  expect(native.get(SURFACE_ID + '-handoff')?.maxzoom).toBe(7)
  expect(native.get(SURFACE_ID + '-handoff')?.tiles).toEqual(surfaceLayer(date).tiles)
  expect(native.get(SURFACE_ID + '-raster')?.paint?.['raster-opacity']).toBe(0.75)
  expect(native.get(SURFACE_ID + '-handoff-raster')?.paint?.['raster-opacity']).toBe(0.01)
})
