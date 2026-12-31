import { afterEach, expect, it, vi } from 'vitest'
import type { Map as MapLibre, MapSourceDataEvent } from 'maplibre-gl'
import { loadAtlasDetail, type AtlasDetail } from './atlasDetail'
import {
  coversView,
  mountRegionalAtlas,
  paddedWindow,
  regionalFeatures,
  REGIONAL_SOURCE,
  type AtlasWindow,
} from './atlasWindow'

vi.mock('./atlasDetail', () => ({ loadAtlasDetail: vi.fn() }))
afterEach(() => {
  vi.resetAllMocks()
})

const bboxes: AtlasWindow[] = [
  [167, 30, 170, 61],
  [-179, 54, -155, 60],
  [-135, 50, -120, 62],
  [167, -50, 175, 0],
]
const fixture: AtlasDetail = {
  lakes: [],
  rivers: bboxes.map((bbox) => ({
    type: 'Feature',
    bbox,
    properties: { rank: 8 },
    geometry: { type: 'LineString', coordinates: [bbox.slice(0, 2), bbox.slice(2)] },
  })),
  land: [],
}

it('handles both shores of the date line, world copies and feature edges without duplicates', () => {
  const window = paddedWindow([174, 48, 184, 56])
  expect(coversView(window, [-186, 48, -176, 56])).toBe(true)
  expect(coversView(window, [40, 50, 80, 52])).toBe(false)
  expect(regionalFeatures(fixture, window).features).toEqual(fixture.rivers.slice(0, 2))
  expect(regionalFeatures(fixture, [528, 45, 550, 57]).features).toEqual(fixture.rivers.slice(0, 2))
  expect(regionalFeatures(fixture, [-360, -75, 360, 75]).features).toHaveLength(4)
  expect(regionalFeatures(fixture, [-120, 60, -119, 67]).features).toEqual([fixture.rivers[2]])
  expect(regionalFeatures(fixture, [160, 65, 222, 82]).features).toHaveLength(0)
})

it('waits for the map worker, reuses the buffered region and returns to the overview outside it', async () => {
  let zoom = 4
  let extent: AtlasWindow = [174, 48, -176, 56]
  const controller = new AbortController()
  const hooks = new Map<string, (e?: Partial<MapSourceDataEvent>) => void>()
  const setData = vi.fn()
  const paints = new Map<string, number>()
  const map = {
    getZoom: () => zoom,
    getBounds: () => ({
      getWest: () => extent[0],
      getSouth: () => extent[1],
      getEast: () => extent[2],
      getNorth: () => extent[3],
    }),
    on: hooks.set.bind(hooks),
    off: hooks.delete.bind(hooks),
    getSource: () => ({ setData }),
    setPaintProperty: (id: string, _: string, opacity: number) => paints.set(id, opacity),
  } as unknown as MapLibre
  vi.mocked(loadAtlasDetail).mockResolvedValue(fixture)
  mountRegionalAtlas(map, controller.signal)
  expect(loadAtlasDetail).not.toHaveBeenCalled()
  zoom = 6
  hooks.get('moveend')!()
  await Promise.resolve()
  expect(setData).toHaveBeenCalledWith({ type: 'FeatureCollection', features: fixture.rivers.slice(0, 2) })
  const loaded = (sourceId = REGIONAL_SOURCE) => hooks.get('sourcedata')!({ sourceId, isSourceLoaded: true })
  loaded('studio-lines')
  expect(paints.has('studio-land')).toBe(false)
  loaded()
  expect(paints.get('studio-land')).toBe(1)
  expect(paints.get('basemap-land')).toBe(0)
  extent = [177, 48, 186, 55]
  hooks.get('move')!()
  hooks.get('moveend')!()
  expect(setData).toHaveBeenCalledTimes(1)
  extent = [-125, 53, -122, 55]
  hooks.get('move')!()
  expect(paints.get('basemap-land')).toBe(1)
  hooks.get('moveend')!()
  await Promise.resolve()
  expect(setData).toHaveBeenLastCalledWith({ type: 'FeatureCollection', features: [fixture.rivers[2]] })
  loaded()
  expect(paints.get('studio-coast')).toBe(1)
  zoom = 3
  hooks.get('move')!()
  expect(paints.get('studio-land')).toBe(0)
  controller.abort()
  expect(hooks.size).toBe(0)
})
