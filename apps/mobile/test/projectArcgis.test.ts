import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sceneCamera, sceneLayers, type SceneLayer } from '@/lib/mapApps/projectScene'
import { reader } from '../src/maps/source'
import type { View } from '../src/offline/area'
import {
  ArcgisCache,
  comparisonViewport,
  fitsBuildingQuery,
  followBuildings,
  originalPopup,
  webMapLayers,
} from '../src/projects/arcgis'
import { chapterViews, comparisonViews, projectBook } from '../src/projects/book'
import { linkedBook } from '../src/projects/documents'

function view(lng = 14.424372, z = 15, span = 0.004): View {
  const lat = 50.085617
  return { camera: { lng, lat, z }, bounds: [lng - span, lat - span, lng + span, lat + span] }
}

describe('chapter and comparison building windows', () => {
  afterEach(() => vi.useRealTimers())
  it('frames both comparison sides at the story center within the footprint limit', () => {
    const { camera } = view()
    const phone = comparisonViewport(camera, 402, 874)
    expect(phone.camera).toEqual(camera)
    expect(phone.bounds[2] - phone.bounds[0]).toBeCloseTo((402 * 360) / (512 * 2 ** camera.z), 7)
    for (const height of [410, 874, 1366]) {
      const frame = comparisonViewport({ ...camera, z: 11 }, 402, height)
      expect(frame.camera).toMatchObject({ lng: camera.lng, lat: camera.lat })
      expect(fitsBuildingQuery(frame.bounds)).toBe(true)
      expect(frame.bounds[1]).toBeLessThan(camera.lat)
      expect(frame.bounds[3]).toBeGreaterThan(camera.lat)
    }
  })
  it('pads reads, throttles motion, settles at the most recent view and stops on unmount', () => {
    vi.useFakeTimers()
    const calls: View[] = []
    const follow = followBuildings((area) => calls.push(area))
    follow.update(view(), true)
    follow.update(view(14.425), true)
    vi.advanceTimersByTime(550)
    expect(calls).toEqual([view()])
    follow.update(view(14.429), true)
    follow.update(view(14.431), true)
    follow.update(view(14.433), false)
    vi.advanceTimersByTime(149)
    expect(calls).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(calls.at(-1)).toEqual(view(14.433))
    follow.update(view(14.433, 16, 0.002), false)
    vi.advanceTimersByTime(150)
    expect(calls.at(-1)?.camera.z).toBe(16)
    follow.update(view(14.44), true)
    follow.dispose()
    vi.runAllTimers()
    expect(calls).toHaveLength(3)
  })

  it('pauses once at wide extents, resumes, and never sends invalid or duplicate capped windows', () => {
    vi.useFakeTimers()
    const calls: View[] = []
    const follow = followBuildings((area) => calls.push(area))
    const large = view(14.41, 12, 0.04)
    const valid = view(14.41, 14, 0.014)
    follow.update(view(NaN), true)
    follow.update(view(14.42, Infinity), true)
    follow.update(large, true)
    follow.update(large, true)
    follow.update(valid, true)
    follow.update(valid, false)
    vi.runAllTimers()
    expect(calls).toEqual([large, valid])
    expect(calls.map((v) => fitsBuildingQuery(v.bounds))).toEqual([false, true])
    follow.dispose()
  })
})

const data = '/data/story-documents/prague/maps/1e679b95db3e4710855af2ca7fe5bbf9.json'
const paint = { fillColor: '#15375b', fillOpacity: 1, lineColor: '#15375b', lineOpacity: 0, lineWidth: 0 }
const style: SceneLayer = {
  ...paint,
  label: 'Tour',
  layer: { ...paint, data, webMap: [], id: 'tour', idProperty: 'OBJECTID', labelProperty: 'name' },
}
const service = 'https://services5.arcgis.com/SBTXIEUGWbqzUecw/arcgis/rest/services/Building/FeatureServer/1'
const webMap = {
  operationalLayers: [
    {
      id: 'buildings',
      layerType: 'ArcGISFeatureLayer',
      title: 'Buildings',
      url: service,
      popupInfo: { title: 'Building {OBJECTID}', fieldInfos: [{ fieldName: 'levels', label: 'Floors' }] },
    },
  ],
}
const metadata = {
  objectIdField: 'OBJECTID',
  geometryType: 'esriGeometryPolygon',
  drawingInfo: { renderer: { type: 'simple', symbol: { type: 'esriSFS', style: 'esriSFSSolid', color: [7, 61, 99] } } },
}
const page = (id: number, more = false) => ({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', geometry: null, properties: { OBJECTID: id } }],
  properties: { exceededTransferLimit: more },
})
function source(onPage: (q: URLSearchParams) => unknown, signal = new AbortController().signal) {
  const requests: string[] = []
  const json = async <T>(path: string) => {
    requests.push(path)
    if (path === data) return webMap as T
    if (path === service + '?f=json') return metadata as T
    expect(path.startsWith(service + '/query?')).toBe(true)
    return onPage(new URL(path).searchParams) as T
  }
  return { ...reader(signal), json, requests }
}

describe('Field ArcGIS adapter', () => {
  it('does not request disabled historical images or expose image tiles outside service scales', async () => {
    const archive = 'https://gp.iprpraha.cz/imgs/rest/services/arch/arch_plan_juttner_1816/ImageServer'
    const layer = { id: 'historical', layerType: 'ArcGISTiledImageServiceLayer', url: archive }
    const r = source(() => page(1))
    const requests: string[] = []
    const mixed = {
      ...r,
      json: async <T>(path: string) => {
        requests.push(path)
        if (path === data) return { operationalLayers: [layer, ...webMap.operationalLayers] } as T
        if (path === archive + '?f=json') throw Error('Unavailable archive')
        if (path.endsWith('/plan_juttner_1816/ImageServer?f=json'))
          return {
            name: 'arch/plan_juttner_1816',
            spatialReference: { wkid: 5514 },
            fullExtent: { xmin: -746129, ymin: -1046179, xmax: -741104, ymax: -1041452 },
            minScale: 750000,
            maxScale: 1000,
            tileInfo: {
              origin: { x: -33699800, y: 33699800 },
              cols: 512,
              rows: 512,
              lods: [{ level: 13, resolution: 1.3229193125052918 }],
            },
          } as T
        return r.json<T>(path)
      },
    }
    const hidden = { ...style, layer: { ...style.layer, webMap: [{ id: layer.id, visible: false }] } }
    const off = await webMapLayers(mixed, hidden, view())
    expect(requests.some((url) => url.includes('ImageServer'))).toBe(false)
    expect(off.some((l) => l.raster)).toBe(false)
    const cache = new ArcgisCache()
    const on = await webMapLayers(mixed, style, view(), cache)
    expect(on[0].credit).toContain('IPR Prague')
    expect(on[0].raster?.plan?.images.length).toBeGreaterThan(0)
    expect(on[0].raster?.tiles[0]).toContain('plan_juttner_1816/ImageServer/tile/')
    for (const z of [5, 20])
      expect((await webMapLayers(mixed, style, view(undefined, z), cache)).some((l) => l.raster)).toBe(false)
  })
  it('retains surviving historical polygons when archival imagery is unavailable and retries only on request', async () => {
    const cache = new ArcgisCache()
    const r = source(() => page(1))
    const raster = 'https://gs-pub.praha.eu/arcgis/rest/services/arch/mapove_podklady_archiv/MapServer'
    let metadataCalls = 0
    const mixed = {
      ...r,
      json: async <T>(path: string) => {
        if (path === data)
          return {
            operationalLayers: [
              { id: 'image', layerType: 'ArcGISMapServiceLayer', url: raster },
              ...webMap.operationalLayers,
            ],
          } as T
        if (path === raster + '?f=json') {
          if (++metadataCalls === 1) throw Error('Image unavailable')
          return {} as T
        }
        return r.json<T>(path)
      },
    }
    const load = () => webMapLayers(mixed, style, view(), cache)
    const [first] = await load()
    expect(first.missingRaster).toBe(true)
    expect(first.source?.features).toHaveLength(1)
    expect((await load())[0].missingRaster).toBe(true)
    expect(metadataCalls).toBe(1)
    cache.retryMissing()
    const [image, overlay] = await load()
    expect(metadataCalls).toBe(2)
    expect(image.missingRaster).toBeUndefined()
    expect(image.raster?.tiles[0]).toContain('/export?')
    expect(overlay.source?.features).toBe(first.source?.features)
  })
  it('keeps metadata, completed areas and legends across gestures, requesting authored attributes only on tap', async () => {
    const cache = new ArcgisCache()
    const r = source((q) => {
      if (q.has('objectIds')) {
        expect(q.get('returnGeometry')).toBe('false')
        expect(q.get('outFields')).toBe('OBJECTID,levels')
        return { features: [{ attributes: { OBJECTID: 1, levels: 4 } }] }
      }
      const bounds = q.get('geometry')!.split(',').map(Number) as View['bounds']
      expect(fitsBuildingQuery(bounds)).toBe(true)
      expect(q.get('outFields')).toBe('OBJECTID')
      return q.get('resultOffset') === '0' ? page(1, true) : page(2)
    })
    const load = async (area: View) => (await webMapLayers(r, style, area, cache))[0]
    const first = await load(view())
    expect(first.source?.features).toHaveLength(2)
    expect(first.legend).toEqual([{ label: 'Buildings', color: 'rgba(7,61,99,1)' }])
    const moved = await load(view(14.44))
    expect(moved.legend).toEqual(first.legend)
    expect(moved.source?.features).not.toBe(first.source?.features)
    const again = await load(view())
    expect(again.source?.features).toBe(first.source?.features)
    await load(view(undefined, 16, 0.002))
    expect(r.requests).toHaveLength(8)
    expect(JSON.stringify(again)).not.toContain(service)
    expect(originalPopup(r, again.source!, { OBJECTID: '1 OR 1' })).toBeUndefined()
    expect(originalPopup(r, JSON.parse(JSON.stringify(again.source)), { OBJECTID: 1 })).toBeUndefined()
    expect(r.requests).toHaveLength(8)
    await expect(originalPopup(r, again.source!, { OBJECTID: 1 })).resolves.toMatchObject({
      title: 'Building 1',
      rows: [{ label: 'Floors', value: '4' }],
    })
    expect(r.requests).toHaveLength(9)
  })
  it('rejects incomplete pages without poisoning a retry or the last complete area', async () => {
    const cache = new ArcgisCache()
    const first = await webMapLayers(
      source(() => page(5)),
      style,
      view(),
      cache,
    )
    const load = (response: Parameters<typeof source>[0]) => webMapLayers(source(response), style, view(14.45), cache)
    await expect(load(() => page(2, true))).rejects.toThrow('Overlapping')
    await expect(
      load(() => ({ type: 'FeatureCollection', features: [], exceededTransferLimit: true })),
    ).rejects.toThrow('empty partial')
    await expect(load(() => ({ error: { message: 'Unavailable' } }))).rejects.toThrow('Unavailable')
    const endless = vi.fn((q: URLSearchParams) => page(Number(q.get('resultOffset')), true))
    await expect(load(endless)).rejects.toThrow('Zoom in')
    expect(endless).toHaveBeenCalledTimes(6)
    const [retry] = await load(() => page(8))
    expect(retry.source?.features[0].properties?.OBJECTID).toBe(8)
    const [old] = await webMapLayers(
      source(() => {
        throw Error('unexpected request')
      }),
      style,
      view(),
      cache,
    )
    expect(old.source?.features).toBe(first[0].source?.features)
  })
  it('drops a late response after a newer gesture even if its transport ignores cancellation', async () => {
    const cache = new ArcgisCache()
    const abort = new AbortController()
    let release!: () => void
    let started!: () => void
    const pending = new Promise<void>((resolve) => {
      started = resolve
    })
    const late = source(
      () =>
        new Promise((resolve) => {
          release = () => resolve(page(9))
          started()
        }),
      abort.signal,
    )
    const old = webMapLayers(late, style, view(), cache)
    await pending
    abort.abort()
    const [fresh] = await webMapLayers(
      source(() => page(2)),
      style,
      view(),
      cache,
    )
    release()
    await expect(old).rejects.toThrow('Cancelled')
    const [hit] = await webMapLayers(
      source(() => page(3)),
      style,
      view(),
      cache,
    )
    expect(hit.source?.features).toBe(fresh.source?.features)
  })
})

it.skipIf(
  process.env.PGMAPS_LIVE_PROJECT_VIEWS !== '1' ||
    (!!process.env.PGMAPS_VIEW_ONLY && !process.env.PGMAPS_VIEW_ONLY.split(',').includes('example-prague')),
)(
  'pans, zooms, returns to and inspects the live Prague tour',
  async () => {
    const project = JSON.parse(
      readFileSync(new URL('../../../public/data/projects/example/prague.json', import.meta.url), 'utf8'),
    )
    const r = reader(AbortSignal.timeout(80_000))
    const book = (await linkedBook(r, project, projectBook(project)))!
    const stop = chapterViews(book, 5)[1]
    const layer = sceneLayers(book, stop.scene!, stop.ids)[0]
    expect(layer.layer.data).toBe(data)
    const cache = new ArcgisCache()
    const load = async (area: View) => (await webMapLayers(r, layer, area, cache))[0]
    const first = await load(view())
    expect(first.source?.features.length).toBeGreaterThan(0)
    expect(first.legend?.length).toBeGreaterThan(0)
    const moved = await load(view(14.436))
    expect(moved.source?.features.length).toBeGreaterThan(0)
    expect(moved.source?.features).not.toBe(first.source?.features)
    const closer = await load(view(14.436, 16, 0.002))
    expect(closer.source?.features.length).toBeGreaterThan(0)
    const popup = await originalPopup(r, closer.source!, closer.source!.features[0].properties!)
    expect(popup?.rows).toHaveLength(16)
    expect(popup?.rows[1].key).toBe('POCET_PODL')
    expect((await load(view())).source?.features).toBe(first.source?.features)
    // Exercise the same full-height windows used before the sheet is minimized.
    const chapter = book.comparison!.findIndex((pairs) => pairs.length === 4)
    const slides = comparisonViews(book, chapter, null)
    expect(slides).toHaveLength(4)
    for (const pair of slides) {
      const target = sceneCamera(book, pair[0].scene, pair[0], 402, 874)!
      const area = comparisonViewport(target, 402, 874)
      for (const side of pair) {
        const style = sceneLayers(book, side.scene, side.ids)[0]
        const layers = await webMapLayers(r, style, area, cache)
        expect(
          layers.some((l) => l.source?.features.length || l.raster?.tiles.length),
          side.label,
        ).toBe(true)
        expect(
          layers.some((l) => l.missingRaster),
          side.label,
        ).toBe(false)
      }
    }
  },
  90_000,
)
