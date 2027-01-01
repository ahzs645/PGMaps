import { describe, expect, it } from 'vitest'
import { normalizeProjectPackage, type ProjectSceneDef, type ProjectStoryLayerDef } from '@/lib/projectPackages'
import { MAX_PRINT_FEATURES, MAX_PRINT_VERTICES, methodsFor } from '@/features/publication/model'
import { storyPublicationSources } from './storyPublication'
import { resolveLayer } from './storyScene'
import { storySourceKey, type StorySourceState } from './storySources'
import { readStoryData } from './testing/readStoryData'

const points: ProjectStoryLayerDef = {
  id: 'sites',
  data: '/data/sites.geojson',
  geometry: 'point',
  idProperty: 'code',
  labelProperty: 'name',
  fillColor: '#007755',
  fillOpacity: 0.9,
  lineColor: '#ffffff',
  lineOpacity: 1,
  lineWidth: 1,
  attribution: 'Monitoring network',
}
const site = (code: string | number): GeoJSON.Feature => ({
  type: 'Feature',
  properties: { code, temperature: 27 },
  geometry: { type: 'Point', coordinates: [-122.6, 53.9] },
})
const scene: ProjectSceneDef = {
  label: 'Scene',
  title: 'Sites',
  text: 'Location',
  focus: 'Network',
  visibleLayerIds: [points.id],
  highlights: [{ layerId: points.id, property: 'code', values: ['1'], dimOpacity: 0 }],
}
function ready(features: GeoJSON.Feature[]): StorySourceState {
  return { status: 'ready', data: { type: 'FeatureCollection', features } }
}
function adapt(features: GeoJSON.Feature[], active: ProjectSceneDef = scene, layer = points) {
  return storyPublicationSources(
    [resolveLayer(layer, 'Sites', active, '#006666')],
    new Set(active.visibleLayerIds),
    active,
    new Map([[storySourceKey(layer), ready(features)]]),
    'Study',
  )
}

describe('story publication layers', () => {
  it('uses the stroke or scene category for line layers and preserves multipart roads', () => {
    const layer: ProjectStoryLayerDef = { ...points, geometry: 'line', lineColor: '#c65333', fillOpacity: 0 }
    const line = [
      [-123, 54],
      [-122, 54],
    ]
    const features: GeoJSON.Feature[] = [
      { ...site('1'), geometry: { type: 'LineString', coordinates: line } },
      {
        ...site('1'),
        geometry: {
          type: 'MultiLineString',
          coordinates: [
            line,
            [
              [-122, 54],
              [-122, 55],
            ],
          ],
        },
      },
    ]
    const { sources, issues } = adapt(features, scene, layer)
    expect(issues).toEqual([])
    expect(sources[0]).toMatchObject({ geometry: 'line', features, style: { type: 'simple', color: '#c65333' } })
    expect(sources[0].styleNote).not.toContain('polygon')
    const category = { property: 'code', colors: { '1': '#112233' }, fallback: '#c65333' }
    const active = { ...scene, layerOverrides: { sites: { category } } }
    expect(adapt(features, active, layer).sources[0].style).toMatchObject({
      type: 'categories',
      categories: [{ value: '1', color: '#112233' }],
    })
    expect(adapt([site('1')], scene, layer).sources).toEqual([])
  })

  it('uses authored outlines for filled polygons and keeps boundary-only layers readable', () => {
    const region: GeoJSON.Feature = {
      ...site('1'),
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-123, 54],
            [-122, 54],
            [-123, 55],
            [-123, 54],
          ],
        ],
      },
    }
    const layer: ProjectStoryLayerDef = { ...points, geometry: 'polygon', lineWidth: 0.22, lineOpacity: 0.32 }
    const hint = (override = {}) => adapt([region], { ...scene, layerOverrides: { sites: override } }, layer).sources[0]
    expect(hint()).toMatchObject({ polygonOutline: 'fine', styleNote: expect.stringContaining('fine polygon') })
    expect(hint({ lineWidth: 0 }).polygonOutline).toBe('none')
    expect(hint({ lineOpacity: 0 }).polygonOutline).toBe('none')
    expect(hint({ lineWidth: 0.4 }).polygonOutline).toBeUndefined()
    expect(hint({ fillOpacity: 0 }).polygonOutline).toBeUndefined()
    expect(adapt([site('1')], scene, { ...points, lineWidth: 0 }).sources[0].polygonOutline).toBeUndefined()
  })

  it('preserves typed matches on a zero-opacity remainder and retains every dimmed feature', () => {
    const features = [site(1), site('1'), site('2')]
    const { sources } = adapt(features)
    expect(sources[0].features).toEqual([features[1]])
    expect(sources[0]).toMatchObject({
      geometry: 'point',
      credit: 'Monitoring network',
      style: { type: 'simple', color: '#007755' },
    })
    expect(methodsFor(sources[0])).toContain('kde')
    const dimmed = adapt(features, { ...scene, highlights: [{ ...scene.highlights![0], dimOpacity: 0.15 }] })
    expect(dimmed.sources[0].features).toBe(features)
    expect(dimmed.sources[0].styleNote).toContain('Dimmed')
    expect(adapt(features, { ...scene, visibleLayerIds: [] }).sources).toEqual([])
    expect(
      adapt(features, {
        ...scene,
        highlights: [{ ...scene.highlights![0], dimOpacity: undefined }],
        layerOverrides: { sites: { fillOpacity: 0 } },
      }).sources[0].features,
    ).toEqual([features[1]])
  })

  it('uses the scene category override, fallback colour and already joined fields', () => {
    const features = [site('1'), site('2')]
    const active = {
      ...scene,
      highlights: undefined,
      layerOverrides: {
        sites: {
          category: {
            property: 'code',
            colors: { '1': '#112233' },
            fallback: '#ff0000',
          },
        },
      },
    }
    const { sources } = adapt(features, active)
    expect(sources[0].style).toEqual({
      type: 'categories',
      column: 'code',
      categories: [{ value: '1', color: '#112233' }],
      otherColor: '#ff0000',
    })
    const clone = structuredClone(sources[0])
    expect(clone.attributes.find((a) => a.key === 'temperature')?.type).toBe('numeric')
    expect(clone.features).toEqual(features)
    expect(adapt(features, active).sources[0].attributes).toBe(sources[0].attributes)
  })

  it('uses only visible, ready comparison layers, including both sides, without fetching anything', () => {
    const layers = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ ...points, id, data: `/data/${id}.geojson` }))
    const active = {
      ...scene,
      comparison: { leftLabel: 'A', leftLayerIds: ['a', 'c', 'd', 'e', 'f'], rightLabel: 'B', rightLayerIds: ['b'] },
    }
    const data = new Map(layers.map((l) => [storySourceKey(l), ready([site(l.id)])]))
    data.set(storySourceKey(layers[2]), { status: 'loading' })
    data.set(storySourceKey(layers[3]), { status: 'error', message: 'bad source' })
    layers[4].format = 'pmtiles'
    const resolved = layers.map((l) => resolveLayer(l, l.id, active, '#006666'))
    const result = storyPublicationSources(resolved, new Set(['a', 'b', 'c', 'd', 'e']), active, data, 'Example')
    expect(result.sources.map((s) => s.id)).toEqual(['a', 'b'])
    expect(result.issues).toHaveLength(2)
    expect(storyPublicationSources(resolved, new Set(['f']), active, data, 'Example').sources.map((s) => s.id)).toEqual(
      ['f'],
    )
    expect(
      storyPublicationSources(
        resolved,
        new Set(['f']),
        { ...active, comparison: { ...active.comparison, leftLayerIds: ['a'] } },
        data,
        'Example',
      ).sources,
    ).toHaveLength(0)
  })

  it('excludes streamed observation tiles even when the package declares a GeoJSON point source', () => {
    const resolved = resolveLayer(points, 'Sites', scene, '#006666')
    const data = new Map<string, StorySourceState>([
      [
        storySourceKey(points),
        {
          status: 'tiles',
          tiles: { pmtilesUrl: 'sites.pmtiles', sourceLayer: 'observations', count: 20, bytes: 1024 },
        },
      ],
    ])
    expect(storyPublicationSources([resolved], new Set([points.id]), scene, data, 'Example')).toEqual({
      sources: [],
      issues: [],
    })
  })

  it('limits the filtered selection before attribute discovery and rejects malformed or unsafe layers', () => {
    const many = [site('1'), ...Array<GeoJSON.Feature>(MAX_PRINT_FEATURES).fill(site('2'))]
    expect(adapt(many).sources[0].features).toHaveLength(1)
    expect(adapt(many, { ...scene, highlights: [] }).issues[0]).toMatch(/too many features/i)
    expect(adapt([site(1)]).issues[0]).toMatch(/no features/i)
    const manyVertices: GeoJSON.Feature = {
      ...site('1'),
      geometry: { type: 'MultiPoint', coordinates: new Array(MAX_PRINT_VERTICES + 1) },
    }
    expect(adapt([manyVertices]).issues[0]).toMatch(/too many vertices/i)
    expect(adapt([site('1')], scene, { ...points, geometry: 'polygon' }).sources).toEqual([])
    expect(adapt([site('1')], scene, { ...points, fillColor: 'url(https://example.org)' }).sources).toEqual([])
  })

  it('preserves all 43 areas and the four authored bands of the indexed roadless story', () => {
    const project = normalizeProjectPackage(readStoryData('/data/projects/roadless-areas-bc-ecoregions.json'))
    const story = project?.workspace
    if (story?.type !== 'story-map' || !project) throw Error('Expected an indexed story.')
    const layer = story.layers[0]
    const active = project.scenes[1]
    const { sources, issues } = adapt(readStoryData(layer.data).features, active, layer)
    expect(issues).toEqual([])
    expect(sources[0].features).toHaveLength(43)
    expect(sources[0].style).toMatchObject({ type: 'categories', column: 'roadless_band', otherColor: null })
    if (sources[0].style.type === 'categories')
      expect(sources[0].style.categories).toEqual(
        Object.entries(layer.category!.colors).map(([value, color]) => ({ value, color })),
      )
    expect(methodsFor(sources[0])).toEqual(['layer', 'graduated'])
  })
})
