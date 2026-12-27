import { readFileSync } from 'node:fs'
import { decode } from 'fast-png'
import { describe, expect, it, vi } from 'vitest'
import { SKI_TERRAIN_KINDS } from '@/pages/dev-ski-hills/terrainOptions'
import { skiHillPlace } from '@/pages/dev-ski-hills/skiHill'
import { ASPECT_SECTORS } from '@/lib/mapOptions/mapOptions'
import { DANGER_RATING_COLOURS, forecastUrls } from '@/lib/avalancheCanada/forecast'
import { hills } from '../src/ski/catalogue'
import { plannerHill } from '../src/ski/planner'
import { trails } from '../src/ski/trails'
import { analysisPng, hillOptions, skiGrid } from '../src/ski/terrain'
import { currentForecast, forecastAt, hillForecast } from '../src/ski/forecast'
import { contourLayers, contourLocation, hillContours } from '../src/ski/contours'
import { WINTER_INTERVALS, CONTOUR_LABEL_ZOOM } from '@/pages/dev-ski-hills/winterStyle'

describe('Field ski overlays', () => {
  for (const { id, ride, terrainBand } of hills) {
    it('draws contours and the six web filters over the bundled ' + id + ' routing grid', async () => {
      const { items, data } = trails(id)
      const { hill } = await plannerHill(
        items,
        async (name) =>
          new Uint8Array(
            readFileSync(
              new URL('../../../vendor/hart-ski-hill/public/hills/' + ride.package + '/' + name, import.meta.url),
            ),
          ),
      )
      const defaults = hillOptions(id)
      expect(defaults).toMatchObject({
        minElevation: terrainBand.minElevation,
        maxElevation: terrainBand.maxElevation,
        terrainAnalysis: null,
        contours: true,
      })
      const grid = skiGrid(hill)
      const { width, height, cellSizeMeters } = grid.raster
      expect(Math.max(width, height)).toBeLessThanOrEqual(384)
      expect(cellSizeMeters).toBe({ hart: 2, revelstoke: 16, troll: 12 }[id])
      expect(grid.intervals).toEqual(id === 'hart' ? [5, 25] : [50, 250])
      const [nw, ne, se, sw] = grid.coordinates.map(([lon, lat]) => hill.projection.toLocal(lon, lat))
      const edge = -hill.terrain.pixelSize / 2
      expect(nw.x).toBeCloseTo(edge, 1)
      expect(ne.x).toBeCloseTo(width * Number(cellSizeMeters) + edge, 1)
      expect(se.z).toBeCloseTo(height * Number(cellSizeMeters) + edge, 1)
      expect(sw.z).toBeCloseTo(se.z, 1)
      const contours = await hillContours(grid, new AbortController().signal)
      expect(contours.features.length).toBeGreaterThan(10)
      const elevations = contours.features.map((f) => f.properties?.ele as number)
      expect(elevations.some((n) => n % 10 === 5)).toBe(true)
      expect(elevations.some((n) => n % 25 === 0)).toBe(true)
      for (const { properties, geometry } of contours.features) {
        const elevation = properties!.ele
        expect(
          geometry.coordinates.every((line) => line.length >= 2 && line.every((point) => point.every(Number.isFinite))),
        ).toBe(true)
        for (const [zoom, [minor, major]] of Object.entries(WINTER_INTERVALS)) {
          expect(properties!['z' + zoom]).toBe(elevation % major === 0 ? 2 : elevation % minor === 0 ? 1 : 0)
        }
      }
      const [lng, lat] = contourLocation(grid, width / 2, height / 2)
      const projected = hill.projection.toLocal(lng, lat)
      // The projected centre of the shared draped raster and its contour labels coincide.
      expect(Math.abs(projected.x - ((width / 2 + 0.5) * cellSizeMeters + edge))).toBeLessThan(1)
      expect(Math.abs(projected.z - ((height / 2 + 0.5) * cellSizeMeters + edge))).toBeLessThan(1)
      const stop = new AbortController()
      stop.abort()
      await expect(hillContours(grid, stop.signal)).rejects.toThrow(/Cancelled/)
      const place = skiHillPlace(data)
      const when = new Date('2026-12-20T21:00:00Z')
      for (const terrainAnalysis of SKI_TERRAIN_KINDS) {
        const image = decode(
          analysisPng(
            grid,
            { ...defaults, aspects: [...ASPECT_SECTORS], minSlope: 0, maxSlope: 90, terrainAnalysis },
            place,
            when,
          ),
        )
        expect(image).toMatchObject({ width, height })
        expect(
          image.data.some((n) => n !== 0),
          terrainAnalysis,
        ).toBe(true)
      }
      const none = decode(analysisPng(grid, { ...defaults, terrainAnalysis: 'custom', aspects: [] }, place, when))
      expect(none.data.every((n) => n === 0)).toBe(true)
    })
  }
})

it('uses the browser contour zoom intervals, line weights and metre labels and hides in place', () => {
  const shown = contourLayers(true),
    hidden = contourLayers(false)
  expect(shown.map((l) => l.id)).toEqual(hidden.map((l) => l.id))
  expect(hidden.every((l) => l.layout?.visibility === 'none')).toBe(true)
  for (const zoom of [11, 12.99, 13, 14, 15, 16, 19]) {
    const layers = shown.filter((l) => zoom >= (l.minzoom ?? 0) && zoom < (l.maxzoom ?? 24))
    expect(layers.filter((l) => l.type === 'line').map((l) => l.paint?.['line-width'])).toEqual([0.5, 0.9])
    const labels = layers.filter((l) => l.type === 'symbol')
    expect(labels).toHaveLength(zoom >= CONTOUR_LABEL_ZOOM ? 1 : 0)
    if (labels.length) expect(labels[0].layout?.['text-field']).toEqual(['concat', ['to-string', ['get', 'ele']], ' m'])
  }
})

describe('Avalanche Canada regional forecasts', () => {
  const point = { lng: -119.5, lat: 50.5 }
  const area = (n: number) => ({ id: 'area-' + n, name: 'Region ' + n })
  const rows = [1, 2, 3, 4]
  const shape = (west: number) => [
    [
      [west, 50],
      [west + 1, 50],
      [west + 1, 51],
      [west, 51],
      [west, 50],
    ],
  ]
  const areas = {
    type: 'FeatureCollection',
    features: rows.map((i) => ({
      type: 'Feature',
      id: area(i).id,
      geometry:
        i === 2
          ? { type: 'MultiPolygon', coordinates: [shape(-119)] }
          : { type: 'Polygon', coordinates: shape(-121 + i) },
    })),
  }
  const metadata = rows.map((n) => ({
    area: area(n),
    product: { id: 'report-' + n },
    highestDanger: { value: 'considerable' },
  }))
  const products = rows.map((n) => ({
    id: n === 3 ? 'old' : 'report-' + n,
    area: area(n),
    report: { validUntil: n === 4 ? undefined : '2100-01-0' + n + 'T00:00:00Z', title: 'Region ' + n },
  }))
  const now = Date.parse('2099-12-31T18:00:00Z')
  const mock = (local: unknown) => {
    const responses = new Map<string, unknown>([
      [forecastUrls.point(point.lng, point.lat), local],
      [forecastUrls.areas, areas],
      [forecastUrls.metadata, metadata],
      [forecastUrls.products, products],
    ])
    return vi.fn(async (url: string) => responses.get(url))
  }
  it('shares one source and fetches once per endpoint, retaining only matching product revisions', async () => {
    const get = mock(products[0])
    const result = await hillForecast(point, get)
    const view = currentForecast(result, null, now)
    expect(view.current?.product.areaId).toBe('area-1')
    expect(view.validIds).toEqual(['area-1', 'area-2'])
    expect(view.region?.dangerColor).toBe(DANGER_RATING_COLOURS.considerable)
    expect(forecastAt(result, [-118.5, 50.5], view.validIds)).toBe('area-2')
    expect(forecastAt(result, [-117.5, 50.5], view.validIds)).toBeUndefined()
    expect(currentForecast(result, 'area-2', now).current?.summary.title).toBe('Region 2')
    expect(currentForecast(result, 'area-3', now).current).toBeNull()
    expect(currentForecast(result, 'area-4', now).current).toBeNull()
    expect(get).toHaveBeenCalledTimes(4)
  })
  it('expires each region independently, including the selected area and its tap target', async () => {
    const result = await hillForecast(point, mock(products[0]))
    const until = currentForecast(result, null, now).nextExpiry!
    const next = currentForecast(result, null, until)
    expect(next.validIds).toEqual(['area-2'])
    expect(next.current).toBeNull()
    expect(forecastAt(result, [-119.5, 50.5], next.validIds)).toBeUndefined()
    expect(currentForecast(result, 'area-2', next.nextExpiry!).validIds).toEqual([])
  })
  it('shows other published regions without assigning them to an uncovered hill', async () => {
    const result = await hillForecast(point, mock(null))
    expect(currentForecast(result, null, now).note).toMatch(/No forecast covers/)
    expect(currentForecast(result, 'area-2', now).current?.product.areaId).toBe('area-2')
  })
  it('preserves the point bulletin when the polygons fail, and handles an offline provider', async () => {
    const result = await hillForecast(
      point,
      vi.fn().mockResolvedValueOnce(products[0]).mockRejectedValue(Error('offline')),
    )
    expect(result.local?.summary.title).toBe('Region 1')
    expect(result.shape).toBeUndefined()
    expect(result.complete).toBe(false)
    await expect(hillForecast(point, vi.fn().mockRejectedValue(Error('offline')))).rejects.toThrow(/offline/)
  })
})
