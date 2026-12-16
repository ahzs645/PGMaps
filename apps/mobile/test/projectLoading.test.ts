import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { sceneLayers } from '@/lib/mapApps/projectScene'
import { reader } from '../src/maps/source'
import { projectReader } from '../src/tools/story'
import { projectBook, type Package } from '../src/projects/book'
import { mapData, preparePoints, selectedProperties } from '../src/projects/pointData'
import { featureDetails, SceneSources } from '../src/projects/sources'
import { archiveMap, observationFiles } from '../src/projects/archive'
import { recordsSize } from '../src/offline/estimate'
import type { Place } from '@/lib/mapApps/places'
import { projectFrame } from '../src/projects/projectFrame'

function fixture(slug: string): Package {
  return JSON.parse(readFileSync(new URL('../../../public/data/projects/' + slug + '.json', import.meta.url), 'utf8'))
}

it('probes once per snapshot and includes the full archive size without saving its URL', async () => {
  const request = vi.fn(async () => new Response('PMTiles\x03', { status: 206 }))
  vi.stubGlobal('fetch', request)
  try {
    for (const slug of ['inaturalist-species-at-risk-live-bc', 'inaturalist-species-at-risk-bc']) {
      const book = projectBook(fixture(slug))!
      const sources = new SceneSources(book, (path) => 'https://example.org' + path)
      const r = {
        ...reader(new AbortController().signal),
        json: async () => {
          throw Error('Unexpected full source read')
        },
      }
      for (const scene of book.scenes) {
        const layers = await sources.load(r, sceneLayers(book, scene, scene.visibleLayerIds))
        expect(layers[0].source).toBeUndefined()
        expect(layers[0].tiles?.pmtilesUrl).toContain('example.org/project-tiles/')
        const map = archiveMap(0, scene.label, projectFrame(book, scene, layers))!
        expect(map.frame.layers[0].legend?.length).toBeGreaterThan(0)
        const place = { project: slug, facts: { chapters: [{}] }, savedMap: map } as unknown as Place
        const [file] = observationFiles(place)
        expect(file.tiles.pmtilesUrl).toBe('')
        expect(recordsSize([place])).toBeGreaterThan(file.tiles.bytes)
        expect(recordsSize([place])).toBeLessThan(40_000_000)
      }
    }
    expect(request).toHaveBeenCalledTimes(2)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('reuses only successful, revision-matched project reads and rechecks the slug', async () => {
  const open = projectReader()
  const slug = 'where-is-north-bc'
  const data = fixture(slug)
  const place = (revision?: string) => ({
    project: slug,
    facts: { guide: { kind: data.kind, file: slug + '.json', revision } },
  })
  const paths: string[] = []
  const r = {
    ...reader(new AbortController().signal),
    json: async <T>(path: string) => {
      paths.push(path)
      if (paths.length === 1) throw Error('offline')
      return data as T
    },
  }
  await expect(open(r, place('one'))).rejects.toThrow('offline')
  await open(r, place('one'))
  await open(r, place('one'))
  await expect(open(r, { ...place('one'), project: 'other' })).rejects.toThrow('does not match')
  expect(paths).toHaveLength(2)
  await open(r, place('two'))
  await open(r, place())
  await open(r, place())
  expect(paths).toHaveLength(5)
  const stop = new AbortController()
  stop.abort()
  await expect(open({ ...r, signal: stop.signal }, place('three'))).rejects.toThrow('Cancelled')
  await open(r, place('three'))
  expect(paths.filter((path) => path.endsWith('?v=three'))).toHaveLength(2)
})

it('retains all chapter paint fields and recovers the original observation on tap and offline', async () => {
  const book = projectBook(fixture('inaturalist-species-at-risk-live-bc'))!
  const source: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: Array.from({ length: 10001 }, (_, i) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-123 + i / 100000, 54] },
      properties: {
        title: 'Observation ' + i,
        observation_id: String(i),
        taxon_id: '4956',
        taxon_group: 'Birds',
        observation_period: '2010–2015',
        accuracy_band: '10–24 m',
        observation_frequency_band: '500 or more observations',
        scientific_name: 'Extra metadata',
      },
    })),
  }
  const abort = new AbortController()
  abort.abort()
  await expect(preparePoints(book, source, book.workspace.layers[0].data, abort.signal)).rejects.toThrow('Cancelled')
  expect(mapData(source)).toBe(source)
  const sources = new SceneSources(book)
  let requests = 0
  const r = {
    ...reader(new AbortController().signal),
    json: async <T>() => {
      requests++
      return source as T
    },
  }
  for (const scene of book.scenes) {
    const layers = await sources.load(r, sceneLayers(book, scene, scene.visibleLayerIds))
    const payload = mapData(layers[0].source!)
    expect(typeof payload).toBe('string')
    const points = JSON.parse(payload as string).features
    expect(points).toHaveLength(source.features.length)
    for (const index of [0, 1024, 10000]) {
      const rendered = points[index]
      expect(rendered.geometry).toEqual(source.features[index].geometry)
      expect(rendered.properties).not.toHaveProperty('scientific_name')
      expect(rendered.properties.taxon_id).toBe('4956')
      const field = layers[0].style.category!.property
      expect(rendered.properties[field]).toBe(source.features[index].properties![field])
      const props = selectedProperties(source, rendered.properties)!
      expect(props).toBe(source.features[index].properties)
      expect(featureDetails(layers[0], props).title).toBe('Observation ' + index)
    }
    const copy = archiveMap(0, scene.label, projectFrame(book, scene, layers))
    expect(copy?.frame.layers[0].source).toBe(source)
  }
  expect(requests).toBe(1)
})
