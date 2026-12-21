import { normalizeStoryOptions, storyMotion } from '@/lib/mapApps/storyNavigation'
import { cityView } from '@/lib/mapApps/controls'
import { flightPinch, defaults } from '@/lib/mapApps/flightStyle'
import {
  storyViewport,
  storyStops,
  storyLinks,
  storyPosition,
  storyOpeningMode,
  storyPair,
  readingChoice,
} from '../src/projects/reading'
import { layerKey, withStoryKey, storyKey } from '../src/projects/legend'
import { archiveDocument } from '../src/offline/storyMedia'
import { archiveMap } from '../src/projects/archive'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { sceneChoices, sceneCamera, sceneLayers, sceneKey, scenePlaces } from '@/lib/mapApps/projectScene'
import { linkedBook } from '../src/projects/documents'
import { storyAddress, storyStart } from '../src/projects/storyLink'
import { readStoryLocation } from '@/lib/mapApps/links'
import { chapterViews, factorWeights, projectBook, type Package } from '../src/projects/book'
import { SceneSources, explorerRows, featureDetails, sourceKey } from '../src/projects/sources'
import { computeScores, scoreMap } from '../src/projects/model'
import { reader } from '../src/maps/source'

const dir = new URL('../../../public/data/projects/', import.meta.url)
const entries: { file: string }[] = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8')).projects
const all: Package[] = entries.map((e) => JSON.parse(readFileSync(new URL(e.file, dir), 'utf8')))
const find = (slug: string) => projectBook(all.find((p) => p.slug === slug)!)!
it('uses the published zoom for explorers and the shared street view for city scores', () => {
  const open = (slug: string, width: number) => {
    const book = find(slug)
    return sceneCamera(book, book.scenes[0], chapterViews(book, 0)[0], width, 325)
  }
  for (const width of [375, 1024]) {
    for (const slug of ['park-access-equity', 'active-living-walkability']) {
      expect(open(slug, width), slug).toEqual(cityView)
    }
    for (const slug of [
      'nechako-watershed-research-portal',
      'ecolens',
      'bcts-operating-areas-lidar',
      'echoscreen-climate-health',
    ]) {
      const {
        center: [lng, lat],
        zoom: z,
      } = find(slug).workspace.map!
      expect(open(slug, width), slug).toEqual({ lng, lat, z })
    }
  }
  // Province-wide studies and stories still fit their authored extent.
  for (const slug of ['score-example-chsa-sensor-coverage', 'where-is-north-bc']) {
    const book = find(slug)
    const map = book.scenes[0].camera ?? book.workspace.map!
    expect(open(slug, 375)!.z).toBeLessThan(map.zoom)
  }
})

it('opens score chapters with the published point visibility and keeps manual toggles available', () => {
  const sensors = find('score-example-chsa-sensor-coverage')
  expect(sensors.hiddenByChapter).toEqual([[], ['air-monitors'], ['air-monitors']])
  for (const p of all.filter((p) => p.lab)) {
    const book = find(p.slug)
    const points = p.layers.find((l) => l.role === 'points')
    if (!points) continue
    const ids = book.workspace.layers.filter((l) => l.geometry === 'point').map((l) => l.id)
    for (const [i, scene] of p.scenes.entries()) {
      const visible = i === 0 ? points.checked : scene.visibleLayerIds.includes(points.id)
      expect(book.hiddenByChapter?.[i] ?? [], p.slug).toEqual(visible ? [] : ids)
      expect(chapterViews(book, i)[0].ids).toEqual(expect.arrayContaining(ids))
    }
  }
})

it('measures globe pinch from the original span and starts a new gesture after fingers lift', () => {
  const zoom = flightPinch()
  const points = (distance: number) => [
    { pageX: 32, pageY: 50 },
    { pageX: 32, pageY: 50 + distance },
  ]
  expect(zoom(points(0), 1)).toBeUndefined()
  expect(zoom(points(100), defaults.scale)).toBe(defaults.scale)
  expect(zoom(points(150), defaults.scale)).toBe(1.56)
  expect(zoom(points(200), 1.56)).toBe(1.6)
  expect(zoom(points(100), 1.6)).toBe(defaults.scale)
  expect(zoom(points(10), 1)).toBe(0.6)
  expect(zoom(points(50).slice(1), 0.6)).toBeUndefined()
  expect(zoom(points(50), 0.6)).toBe(0.6)
  expect(zoom(points(100), 0.6)).toBe(1.2)
  expect(zoom([], 1.2)).toBeUndefined()
})

it.each(['flight-paths', 'prince-george-census'])('opens %s with a native map and a guide', (slug) => {
  const book = find(slug)
  expect(book.workspace.layers.length).toBeGreaterThan(0)
  expect(storyOpeningMode(book)).toBe('half')
})
it('browses the displayed research sites in publication order using web names, without another fetch', async () => {
  const book = find('nechako-watershed-research-portal')
  expect(book.explorer).toBe('locations')
  expect(find('ecolens').explorer).toBe('pins')
  expect(find('bcts-operating-areas-lidar').explorer).toBe('areas')
  const styles = sceneLayers(book, book.scenes[0], book.scenes[0].visibleLayerIds)
  const r = {
    ...reader(new AbortController().signal),
    json: async <T>(path: string) => {
      if (path.includes('watershed')) return { type: 'FeatureCollection', features: [] } as T
      if (path.includes('submissions'))
        return Array.from({ length: 23 }, (_, i) => ({
          title: i === 22 ? 'River study' : 'Lake survey',
          author: i === 22 ? 'Regional team' : 'Local team',
          tags: ['water'],
          resourceTypeMain: 'report',
          decade: 2000,
          publicationYear: 2001,
          locationIds: i === 22 ? ['nechako_watershed'] : i ? ['prince_george'] : ['prince_george', 'takla_lake'],
        })) as T
      return [
        { id: 'takla_lake', name: 'takla_lake', coordinates: { lon: -125, lat: 55 } },
        { id: 'prince_george', name: 'prince_george', coordinates: { lon: -122, lat: 54 } },
        { id: 'missing', name: 'missing' },
      ] as T
    },
  }
  const cache = new SceneSources(book)
  const layers = await cache.load(r, styles)
  const frame = { layers, pins: scenePlaces(book, book.scenes[0]), explorer: book.explorer }
  expect(explorerRows(frame)).toMatchObject([
    { title: 'Prince George', detail: ['22 publications'] },
    { title: 'Takla Lake', detail: ['1 publication'] },
  ])
  expect(explorerRows({ ...frame, layers: [] })).toEqual([])
  expect(explorerRows({ ...frame, explorer: undefined })).toEqual([])
  expect(archiveMap(0, 'Locations', frame)?.frame.explorer).toBe('locations')
  const list = async (list: string, query: string, decade = '2000') => {
    const next = await cache.load(r, styles, undefined, { list, query, decade })
    return next.find((l) => l.controls)!
  }
  const regional = await list('regional', 'Regional team')
  expect(regional.source!.features).toHaveLength(0)
  expect(regional.records?.rows).toMatchObject([{ title: 'River study' }])
  expect((await list('at:takla_lake', 'water')).records?.rows).toHaveLength(1)
  expect((await list('all', 'water')).records?.rows).toHaveLength(23)
  expect((await list('all', 'water', '1990')).records?.rows).toHaveLength(0)
  expect(archiveMap(0, 'Regional', { ...frame, layers: [regional] })!.frame.layers[0].records).toBeUndefined()
})
it('resolves every project and chapter, including map actions, comparison sides, links and presets', () => {
  let maps = 0,
    weights = 0,
    documents = 0,
    views = 0
  for (const p of all) {
    const book = projectBook(p)
    if (p.lab) {
      expect(factorWeights(p.lab).length, p.slug).toBeGreaterThan(0)
      weights++
    }
    expect(book, p.slug).toBeDefined()
    if (!book) continue
    if (!book.workspace.layers.length) {
      expect(book.notice).toBeTruthy()
      documents++
      continue
    }
    maps++
    for (const scene of book.scenes) {
      for (const choice of book.views ?? sceneChoices(scene)) {
        const visible = sceneLayers(book, scene, choice.ids)
        expect(sceneCamera(book, scene, choice, 390, 365), p.slug).toBeDefined()
        const legend = sceneKey(scene, visible)
        for (const item of legend) expect(item.label, p.slug).toBeTruthy()
        for (const item of scene.interaction?.items ?? [])
          expect(
            book.scenes.some((s) => s.label === item.sceneLabel),
            p.slug,
          ).toBe(true)
        if (visible.length) views++
      }
    }
  }
  console.log('Published native views', { maps, weights, documents, views })
  expect(maps + documents).toBe(entries.length)
  expect(weights).toBeGreaterThan(0)
})
it('retains one source for the next highlight, uses real chapter pins, and releases inactive data', async () => {
  const b = find('where-is-north-bc'),
    cache = new SceneSources()
  let loads = 0
  const r = {
    ...reader(new AbortController().signal),
    json: async <T>() => {
      loads++
      return { type: 'FeatureCollection', features: [] } as T
    },
  }
  const show = (i: number) => cache.load(r, sceneLayers(b, b.scenes[i], b.scenes[i].visibleLayerIds))
  const [initial] = await show(0),
    [next] = await show(1)
  expect(loads).toBe(1)
  expect(initial.source).toBe(next.source)
  expect(next.style.fillOpacity).toContain('case')
  expect(scenePlaces(b, b.scenes[0]).features.length).toBe(2)
  await cache.load(r, [])
  await show(0)
  expect(loads).toBe(2)
})
it('rejects incomplete feature data, unrecognized sources and cancelled reads', async () => {
  const b = find('where-is-north-bc'),
    cache = new SceneSources(),
    c = new AbortController()
  const r = { ...reader(c.signal), json: async <T>() => ({ error: 'no data' }) as T }
  const layers = sceneLayers(b, b.scenes[0], b.scenes[0].visibleLayerIds)
  await expect(cache.load(r, layers)).rejects.toThrow(/features/)
  await expect(cache.load(r, [{ ...layers[0], layer: { ...layers[0].layer, data: 'file:///no' } }])).rejects.toThrow(
    /source/,
  )
  c.abort()
  await expect(cache.load(r, layers)).rejects.toThrow(/Cancelled/)
})
it('opens the linked story documents and preserves the guide if a document cannot load', async () => {
  const r = {
    ...reader(new AbortController().signal),
    json: async <T>(path: string) => {
      const local =
        path === '/data/story-documents/prague/story.json'
          ? '../../../vendor/pgmaps-story-prague/story.json'
          : '../../../public' + path
      return JSON.parse(readFileSync(new URL(local, import.meta.url), 'utf8')) as T
    },
  }
  for (const p of all.filter((p) => p.workspace?.type === 'story-map' && p.workspace.document)) {
    const b = (await linkedBook(r, p, projectBook(p)))!
    expect(b.options, p.slug).toBeDefined()
    expect(b.media!.flat().length, p.slug).toBeGreaterThan(0)
    expect(b.sectionIds, p.slug).toHaveLength(b.scenes.length)
    for (const [index, chapter] of b.steps!.entries()) {
      expect(storyStart(b, readStoryLocation(storyAddress(b, index)))).toEqual({ index })
      for (const [step, anchor] of chapter.entries()) {
        if (anchor.type !== 'text' || !anchor.sectionId) continue
        const selection = storyAddress(b, index, step)
        expect(storyStart(b, readStoryLocation(selection)), anchor.sectionId).toEqual({
          index,
          step,
          choice: anchor.follow,
        })
      }
    }
    if (p.slug === 'example-prague') {
      expect(b.workspace.places).toHaveLength(15)
      expect(new Set(b.workspace.places!.map((p) => p.id)).size).toBe(15)
      expect(b.workspace.layers.filter((l) => l.webMap)).toHaveLength(19)
      const stops = b.options!.flat().filter((v) => v.scene.placeIds?.length === 1)
      expect(stops).toHaveLength(15)
      expect(stops.every((s) => s.scene.visibleLayerIds.length === 1)).toBe(true)
      expect(new Set(stops.flatMap((s) => s.scene.visibleLayerIds)).size).toBe(4)
      const linked = b.steps!.flat().filter((s) => s.type === 'text' && s.follow != null && s.pair == null)
      expect(linked).toHaveLength(stops.length + 7) // Fifteen tour stops and seven single-map slides.
      expect(storyStart(b, { section: 'n-IVQYSN' })).toMatchObject({ index: 0, choice: 2 })
      expect(storyStart(b, { section: 'n-nnjXbI' })).toMatchObject({ index: 2, choice: 0 })
      expect(storyStart(b, { section: 'n-iIeE6e' })).toMatchObject({ index: 3, choice: 4 })
      expect(storyStart(b, { section: 'n-bMeb1v' })).toBeDefined()
      expect(storyStart(b, { section: 'retired-stop' })).toBeUndefined()
      const chapter = b.comparison!.findIndex((pairs) => pairs.length === 4)
      expect(storyOpeningMode(b)).toBe('half')
      const tops: number[] = []
      const slides = b.steps![chapter].flatMap((step, j) => {
        if (step.type !== 'text' || step.pair == null) return []
        expect(step.heading).toBe(true)
        const [left, right] = b.comparison![chapter][step.pair]
        expect(step.follow).toBe(left)
        expect(storyPair(b, chapter, right)).toBeUndefined()
        tops[left] = j * 100
        return [[step.value, chapterViews(b, chapter)[left].label]]
      })
      expect(storyStops(b, chapter).map((stop) => stop.choice)).toEqual(b.comparison![chapter].map((pair) => pair[0]))
      expect(storyStops(b, chapter).map((stop) => stop.label)).toEqual(slides.map(([, label]) => label))
      const tour = storyStops(b, 0)
      expect(tour.map((stop) => stop.choice)).toEqual([1, 2, 3, 4])
      expect(tour.map((stop) => stop.number)).toEqual([1, 2, 3, 4])
      expect(tour[1]).toMatchObject({ label: 'Vinohrady', point: [expect.any(Number), expect.any(Number)] })
      expect(storyStops(archiveDocument(b), 0)).toEqual(tour)
      expect(storyStops(b, chapter).every((stop) => !stop.point)).toBe(true)
      expect(slides).toEqual([
        ['1816', '1816 map'],
        ['1924', '1920 map'],
        ['1938', '1938 map'],
        ['1966', '1966 map'],
      ])
      for (const i of [0, 1, 2, 3, 2, 1, 0]) {
        const y = tops[b.comparison![chapter][i][0]]
        expect(storyPair(b, chapter, readingChoice(tops, y, 200, 10000))).toBe(i)
      }
    } else expect(b.workspace.layers.length).toBeGreaterThan(0)
    for (const [i, scene] of b.scenes.entries()) {
      for (const choice of chapterViews(b, i)) {
        const s = choice.scene ?? scene
        const camera = sceneCamera(b, s, choice, 390, 365)
        expect(camera).toBeDefined()
        if (p.slug === 'example-prague' && s.camera) {
          if (s.placeIds?.length === 1) expect(camera!.z).toBe(15)
          else if (s.placeIds?.length) expect(camera!.z).toBeLessThan(s.camera.zoom)
          else if (choice.ids.length) expect(camera!.z).toBe(s.camera.zoom)
        }
        expect(sceneLayers(b, s, choice.ids)).toHaveLength(choice.ids.length)
      }
    }
    const fallback = await linkedBook(
      {
        ...r,
        json: async () => {
          throw Error('network')
        },
      },
      p,
      projectBook(p),
    )
    expect(fallback?.scenes).toEqual(b.scenes)
    expect(fallback?.notice).toContain('retry')
  }
})
it.skipIf(process.env.PGMAPS_LIVE_MAPS !== '1')(
  'loads published boundaries, climate cells, joined areas and research locations through the native adapters',
  async () => {
    const failed: string[] = []
    for (const [slug, n] of [
      ['where-is-north-bc', 0],
      ['nechako-watershed-research-portal', 0],
      ['ecolens', 0],
      ['echoscreen-climate-health', 1],
      ['bc-climate-annual-precipitation', 0],
      ['bcts-operating-areas-lidar', 0],
      ['bc-big-tree-registry', 0],
      ...new Map(
        all.filter((p) => p.lab?.boundaryLevel).map((p) => [p.lab!.boundaryLevel, [p.slug, 0] as const] as const),
      ).values(),
      ['heat-shade-priority', 0],
    ] as const) {
      try {
        const book = find(slug),
          scene = book.scenes[n]
        const visible = sceneLayers(book, scene, (book.views ?? sceneChoices(scene))[0].ids)
        const cache = new SceneSources(book)
        const layers = await cache.load(reader(AbortSignal.timeout(45000)), visible)
        expect(layers.length).toBeGreaterThan(0)
        if (book.model) {
          const fc = scoreMap(computeScores(book.model), layers[0].source!, visible[0].layer.idProperty, book.model)
          expect(Object.keys(fc.readings).length, slug).toBe(book.model.rows.length)
        }
        if (slug === 'heat-shade-priority') {
          const id = book.views!.find((v) => v.label.includes('Composite'))!.ids
          const measure = sceneLayers(book, scene, id)
          const [joined] = await cache.load(reader(AbortSignal.timeout(45000)), measure)
          expect(joined.source).toBe(layers[0].source)
          expect(joined.source?.features.some((f) => typeof f.properties?.cimd_composite === 'number')).toBe(true)
          expect(sceneKey(scene, measure)).toHaveLength(6)
        }
        for (const l of layers) {
          if (l.raster) continue
          const f = l.source?.features[0]
          expect(f, l.style.label).toBeDefined()
          expect(featureDetails(l, f!.properties!).title).toBeTruthy()
          if (slug === 'bcts-operating-areas-lidar') expect(f!.properties?.name).toBeTruthy()
          if (l.units) expect(Number.isFinite(f!.properties?.value)).toBe(true)
        }
        console.log(
          slug,
          layers.map((l) => l.source?.features.length),
        )
      } catch (e) {
        failed.push(slug + ' ' + String(e))
      }
    }
    expect(failed).toEqual([])
  },
  300000,
)

// Explicit opt-in for the larger live sweep. Never download a whole vector archive or the full fine snow grid.
it.skipIf(process.env.PGMAPS_LIVE_PROJECT_SOURCES !== '1')(
  'opens each distinct published project source and samples every climate product',
  async () => {
    const seen = new Set<string>(),
      failed: string[] = []
    const view = {
      camera: { lng: -122.76, lat: 53.91, z: 8.4 },
      bounds: [-123.31, 53.56, -122.21, 54.26] as [number, number, number, number],
    }
    for (const p of all) {
      const book = (await linkedBook(reader(AbortSignal.timeout(20000)), p, projectBook(p)))!
      if (p.workspace?.type === 'story-map' && p.workspace.document && !book.options) failed.push(p.slug + ' document')
      for (const layer of book.workspace.layers) {
        const key = sourceKey(layer) + '-' + (layer.climate?.product ?? '')
        if (seen.has(key)) continue
        seen.add(key)
        try {
          const r = reader(AbortSignal.timeout(45000))
          if (layer.webMap) {
            const scene = book.options!.flat().find((o) => o.scene.visibleLayerIds.includes(layer.id))!.scene
            const [lng, lat] = scene.camera!.center
            const result = await new SceneSources(book).load(r, sceneLayers(book, scene, [layer.id]), {
              camera: { lng, lat, z: scene.camera!.zoom },
              bounds: [lng - 0.006, lat - 0.004, lng + 0.006, lat + 0.004],
            })
            expect(result.length).toBeGreaterThan(0)
            for (const item of result) {
              if (item.raster) expect(item.raster.tiles[0]).toMatch(/^https:\/\/.+\/(?:tile\/|export)/)
              else expect(item.source?.features.length, layer.id).toBeGreaterThan(0)
            }
            continue
          }
          const [painted] = await new SceneSources(book).load(r, sceneLayers(book, book.scenes[0], [layer.id]), view)
          if (painted.raster) {
            expect(painted.raster.tiles[0]).toContain('REQUEST=GetMap')
            continue
          }
          if (layer.format === 'pmtiles') {
            const res = await fetch(layer.data, { headers: { Range: 'bytes=0-7' }, signal: r.signal })
            if (res.status !== 206) {
              await res.body?.cancel()
              throw Error('Range read HTTP ' + res.status)
            }
            expect((await res.text()).slice(0, 7)).toEqual('PMTiles')
          } else expect(painted.source?.features.length, layer.id).toBeGreaterThan(0)
          if (layer.climate?.minZoom) {
            expect(painted.source?.features.length).toBeLessThanOrEqual(45000)
            for (const f of painted.source!.features) {
              if (f.geometry.type !== 'Polygon') throw Error('Missing grid cell')
              const [lo, , hi] = f.geometry.coordinates[0]
              if (hi[0] < view.bounds[0] || hi[1] < view.bounds[1] || lo[0] > view.bounds[2] || lo[1] > view.bounds[3])
                throw Error('Cell outside view')
            }
          }
          console.log(p.slug, layer.id, painted.source?.features.length ?? 'archive')
        } catch (e) {
          failed.push(p.slug + ' ' + layer.id + ' ' + String(e))
        }
      }
    }
    console.log('Project source checks', seen.size)
    expect(failed).toEqual([])
  },
  600000,
)

it('keeps the web camera defaults, transition limits and in-chapter actions on the phone', () => {
  const flight = normalizeStoryOptions({ sceneTransition: 'fly', sceneTransitionMs: 7000 })
  expect(storyMotion(flight, false)).toEqual({ sceneTransition: 'fly', sceneTransitionMs: 5000 })
  expect(storyMotion(flight, true)).toEqual({ sceneTransition: 'ease', sceneTransitionMs: 5000 })
  expect(storyMotion(normalizeStoryOptions({ sceneTransition: 'jump' }), true).sceneTransition).toBe('jump')
  expect(storyMotion(normalizeStoryOptions(null), false)).toEqual({ sceneTransition: 'ease', sceneTransitionMs: 1150 })
})

it('uses stable scene IDs before translated labels and skips missing interaction targets', () => {
  const book = find('example-comparison')
  const scenes = book.scenes.map((s, i) => ({ ...s, id: 'stop-' + i }))
  const item = { label: 'Next', sceneLabel: scenes[0].label }
  expect(
    storyLinks(scenes, {
      type: 'choices',
      title: 'Choose a view',
      items: [{ ...item, sceneId: 'stop-2' }, { ...item, sceneId: 'missing' }, item],
    }).map((link) => link.chapter),
  ).toEqual([2, 0])
})

it('reserves the top of the page for the map and gives the text more space on portrait phones', () => {
  for (const [height, safe] of [
    [568, 20],
    [667, 20],
    [874, 62],
    [956, 62],
  ]) {
    const page = storyViewport(height, safe, false, false)
    expect(page.top).toBe(safe + page.tabs + page.toolbar)
    expect(height - page.bottom).toBeGreaterThan(page.bottom - page.top)
    expect(storyViewport(height, safe, false, true)).toEqual(page)
    const map = storyViewport(height, safe, true, false)
    expect(map.top).toBe(safe + map.toolbar)
    expect(map.bottom).toBe(height)
    expect(storyViewport(height, safe, true, true).bottom).toBeLessThan(height)
  }
})

it('uses one comparison in the article for an authored sidecar and keeps manual map choices independent', () => {
  const book = find('example-sidecar-mixed')
  const chapter = book.scenes.findIndex((s) => s.comparison)
  expect(chapter).toBeGreaterThanOrEqual(0)
  expect(storyPair(book, chapter, 0)).toBe(0)
  expect(storyPair(book, chapter, 1)).toBeUndefined()
  expect(storyStops(book, chapter)).toEqual([])
})

it('opens every mapped story with room to read and keeps the same sheet across chapter layouts', () => {
  const stories = all.filter((p) => p.kind === 'map-story' && p.workspace?.type === 'story-map')
  expect(stories.length).toBeGreaterThan(50)
  for (const p of stories) {
    const book = projectBook(p)!
    expect(storyOpeningMode(book), p.slug).toBe('half')
  }
  const book = find('where-is-north-bc')
  const intro = { ...book.scenes[0], camera: undefined, visibleLayerIds: [], placeIds: [] }
  const text = { ...book, workspace: { ...book.workspace, map: undefined, layers: [] }, scenes: [intro] }
  expect(storyOpeningMode(text)).toBe('full')
  expect(storyOpeningMode({ ...text, scenes: [intro, { ...intro, camera: book.workspace.map! }, intro] })).toBe('half')
})

it('follows the web reading line both ways through one article, including sparse map stops and iOS overscroll', () => {
  const boxes = [
    { top: 0, bottom: 400 },
    { top: 400, bottom: 1200 },
    { top: 1200, bottom: 1500 },
  ]
  const stops = [20]
  stops[2] = 430
  const at = (y: number) => storyPosition(boxes, [undefined, stops], y, 200, 1500)
  expect(at(-40)).toEqual({ index: 0, offset: 0, choice: -1 })
  expect(at(335)).toEqual({ index: 1, offset: -65, choice: -1 })
  expect(at(354)).toEqual({ index: 1, offset: -46, choice: 0 })
  expect(at(760)).toEqual({ index: 1, offset: 360, choice: 2 })
  expect(at(2000)).toEqual({ index: 2, offset: 100, choice: -1 })
  expect(at(500)).toEqual({ index: 1, offset: 100, choice: 0 })
  expect(at(320)?.index).toBe(0)
  expect(storyPosition([], [], 0, 300, 500)).toBeUndefined()
  expect(storyPosition(boxes, [], 0, 0, 500)).toBeUndefined()
})

it('keeps outline, highlight and scene-wide keys with the drawn frame and downloaded layers', () => {
  const book = find('where-is-north-bc')
  const scene = book.scenes[1]
  const styles = sceneLayers(book, scene, scene.visibleLayerIds)
  const style = styles[0]
  const outline = layerKey({ ...style, fillOpacity: 0, lineOpacity: 1 })
  expect(outline).toMatchObject({ symbol: 'outline', color: style.layer.lineColor })
  const pins = scenePlaces(book, scene)
  const source = { type: 'FeatureCollection' as const, features: [] }
  const layers = styles.map((style) => ({ style, source }))
  const live = { ...withStoryKey(scene, book.workspace.accent, layers), pins }
  expect(storyKey(live).some((item) => item.symbol === 'outline')).toBe(true)
  const custom = {
    ...scene,
    legend: [
      { label: 'Chapter key', color: '#102030' },
      { layerId: style.layer.id, label: 'Boundaries', color: '#336699' },
    ],
  }
  const frame = { ...withStoryKey(custom, undefined, layers), pins }
  expect(storyKey(frame).map((k) => k.label)).toContain('Chapter key')
  expect(storyKey({ ...frame, layers: [] })).toEqual([])
  expect(sceneKey(custom, [])).toEqual([])
  const saved = archiveMap(1, scene.label, frame)!
  expect(storyKey(saved.frame)).toEqual(storyKey(frame))
})
