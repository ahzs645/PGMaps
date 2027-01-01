import { describe, expect, it } from 'vitest'
import { buildFigure } from '@/features/publication/figure'
import { defaultOptions, methodsFor } from '@/features/publication/model'
import { qgisFiles } from '@/features/publication/qgis'
import { classIndex } from '@/features/publication/style'
import { portalPublicationSources } from './publication'
import { DEFAULT_STYLE_SYMBOL, type StyleRule, type VectorStyle } from './vectorRules'
import { EMPTY_WORKSPACE, importWorkspace, type VectorData } from './workspace'

const base = { ...DEFAULT_STYLE_SYMBOL, fillColor: '#111111', strokeColor: '#333333' }
const gradient: Extract<VectorStyle, { mode: 'gradient' }> = {
  schema: 'nechako-vector-style-v1',
  mode: 'gradient',
  base,
  geometry: 'any',
  channel: 'both',
  property: 'depth',
  stops: [
    { value: 0, color: '#000000' },
    { value: 5, color: '#ff0000' },
    { value: 10, color: '#ffffff' },
  ],
}
const line: GeoJSON.LineString = {
  type: 'LineString',
  coordinates: [
    [-124, 54],
    [-124.1, 54],
  ],
}
const polygon: GeoJSON.Polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [-124, 54],
      [-124.1, 54],
      [-124, 54.1],
      [-124, 54],
    ],
  ],
}

function vector(depths: unknown[], style?: VectorStyle): VectorData {
  return {
    id: 'stations',
    name: 'Sample sites',
    visible: true,
    color: '#123456',
    style,
    data: {
      type: 'FeatureCollection',
      features: depths.map((depth, id) => ({
        type: 'Feature',
        id,
        properties: depth === undefined ? {} : { depth },
        geometry: { type: 'Point', coordinates: [-124 + id / 100, 54] },
      })),
    },
  }
}

describe('Nechako publication sources', () => {
  it('defers oversized ID errors on saved geometry collections until preview', () => {
    const input = vector([4])
    const site = input.data.features[0]
    site.id = Number.MAX_SAFE_INTEGER + 1
    site.geometry = { type: 'GeometryCollection', geometries: [site.geometry] }
    const saved = importWorkspace({ ...EMPTY_WORKSPACE, vectors: [input] })
    const [source] = portalPublicationSources(saved.vectors)
    expect(source.features[0].geometry.type).toBe('Point')
    expect(() => buildFigure({ source, options: defaultOptions(source) })).toThrow('identifiers')
  })

  it('exposes a malformed collection to preview without crashing the workspace or exporting an empty layer', () => {
    const input = vector([4])
    input.data.features[0].geometry = JSON.parse('{"type":"GeometryCollection","geometries":[null]}')
    const [source] = portalPublicationSources([input])
    expect(source.features).toHaveLength(0)
    expect(() => buildFigure({ source, options: defaultOptions(source) })).toThrow('Invalid component')
  })

  it('flattens nested collections by family and omits hidden data and original service documents', () => {
    const service = 'https://private.example.com/service?key=private'
    const workspace = importWorkspace({
      coordinates: [-124, 54],
      layers: [
        { sourceType: 'WMS', urls: [service], params: { LAYERS: 'elevation' } },
        { sourceType: 'XYZ', urls: [service] },
        { sourceType: 'Vector', title: 'Hidden', checked: false, layerData: vector([50]).data },
        {
          sourceType: 'Vector',
          title: 'Survey',
          urls: [service],
          layerData: {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                id: 0,
                properties: { depth: 4 },
                geometry: {
                  type: 'GeometryCollection',
                  geometries: [
                    { type: 'Point', coordinates: [-124, 54] },
                    { type: 'GeometryCollection', geometries: [line, polygon] },
                  ],
                },
              },
              {
                type: 'Feature',
                id: 'river',
                properties: null,
                geometry: { type: 'MultiLineString', coordinates: [line.coordinates] },
              },
              { type: 'Feature', properties: {}, geometry: null },
              { type: 'Feature', properties: {}, geometry: { type: 'GeometryCollection', geometries: [] } },
              { type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: [] } },
            ],
          },
        },
      ],
    })
    const visible = workspace.vectors[1]
    visible.styleSource = { format: 'sld', original: service, diagnostics: [service] }
    const before = structuredClone(workspace)
    const sources = portalPublicationSources(workspace.vectors)
    expect(sources.map((s) => [s.id, s.name, s.skipped])).toEqual([
      ['point-native-3', 'Survey · points', 3],
      ['line-native-3', 'Survey · lines', 3],
      ['fill-native-3', 'Survey · polygons', 3],
    ])
    expect(sources[1].features.map((f) => [f.id, f.geometry.type])).toEqual([
      [0, 'LineString'],
      ['river', 'MultiLineString'],
    ])
    expect(
      sources.every(
        (s) => s.credit === 'Survey' && s.attributes.some((a) => a.key === 'depth' && a.type === 'numeric'),
      ),
    ).toBe(true)
    expect(JSON.stringify(sources)).not.toContain('private.example.com')
    expect(workspace).toEqual(before)
  })

  it('keeps one observation per family when a collection has several locations or segments', () => {
    const input = vector([7, 8])
    const sites = [
      [-124, 54],
      [-124.1, 54],
      [-124.2, 54],
    ]
    input.data.features[0].geometry = {
      type: 'GeometryCollection',
      geometries: [
        { type: 'Point', coordinates: sites[0] },
        line,
        {
          type: 'GeometryCollection',
          geometries: [
            { type: 'MultiPoint', coordinates: sites.slice(1) },
            { type: 'LineString', coordinates: sites.slice(1) },
          ],
        },
      ],
    }
    input.data.features[1].geometry = { type: 'GeometryCollection', geometries: [] }
    const before = structuredClone(input)
    const [points, lines] = portalPublicationSources([input])
    expect(points.features).toMatchObject([
      { id: 0, properties: { depth: 7 }, geometry: { type: 'MultiPoint', coordinates: sites } },
    ])
    expect(lines.features).toMatchObject([
      {
        id: 0,
        properties: { depth: 7 },
        geometry: { type: 'MultiLineString', coordinates: [line.coordinates, sites.slice(1)] },
      },
    ])
    expect(methodsFor(points)).not.toContain('kde')
    expect([points.skipped, lines.skipped]).toEqual([1, 1])
    expect(input).toEqual(before)
  })

  it('honours the active geometry selector on a mixed vector, including polygon-only styles', () => {
    const input = vector([1, 2, 3], { ...gradient, geometry: 'polygon' })
    input.data.features[1].geometry = line
    input.data.features[2].geometry = polygon
    const [layer] = portalPublicationSources([input])
    expect(layer).toMatchObject({ geometry: 'fill', name: 'Sample sites', id: 'fill-stations', features: [{ id: 2 }] })
    expect(portalPublicationSources([vector([1], { ...gradient, geometry: 'line' })])).toEqual([])
  })

  it('distinguishes typed categories, respects the fallback colour and protects existing class columns', () => {
    const input = vector([0, '0', false, null, undefined, 9])
    input.categories = {
      property: 'depth',
      fallback: '#abcdef',
      rules: [0, '0', false, null].map((value, i) => ({ value, color: '#00000' + i })),
    }
    input.data.features[0].properties = { depth: 0, MAP_CLASS: 'old' }
    input.data.features[1].properties = { depth: '0', map_class_: 'also old' }
    const before = structuredClone(input)
    const [layer] = portalPublicationSources([input])
    expect(layer.style).toMatchObject({ type: 'categories', column: 'map_class__', otherColor: '#abcdef' })
    expect(layer.features.map((f) => classIndex(layer.style, f))).toEqual([0, 1, 2, 3, 3, 4])
    expect(layer.features[0].properties).toMatchObject({ depth: 0, MAP_CLASS: 'old' })
    expect(layer.features[1].properties).toMatchObject({ depth: '0', map_class_: 'also old' })
    expect(input).toEqual(before)
  })

  it('uses the first enabled rule for overlapping ranges and stroke colours for lines', () => {
    const rule: StyleRule = {
      id: 'range',
      name: 'Shallow',
      enabled: true,
      condition: { property: 'depth', operator: 'between', value: 0, upper: 5 },
      symbol: { ...base, strokeColor: '#100000' },
    }
    const rules = [
      { ...rule, id: 'disabled', enabled: false },
      rule,
      {
        ...rule,
        id: 'second',
        name: 'Deep',
        condition: { ...rule.condition, operator: 'gte' as const, value: 5 },
        symbol: { ...base, strokeColor: '#200000' },
      },
    ]
    const style: VectorStyle = { schema: 'nechako-vector-style-v1', geometry: 'any', mode: 'rules', base, rules }
    const input = vector([5, 6, -1], style)
    for (const feature of input.data.features) feature.geometry = line
    const [layer] = portalPublicationSources([input])
    expect(layer.style).toMatchObject({
      categories: [{ color: '#100000' }, { color: '#200000' }],
      otherColor: base.strokeColor,
    })
    expect(layer.features.map((f) => f.properties?.map_class)).toEqual(['1. Shallow', '2. Deep', 'Other'])
    const many = Array.from({ length: 10 }, (_, i) => ({ ...rule, id: String(i) }))
    expect(portalPublicationSources([vector([5], { ...style, rules: many })])[0]).toMatchObject({
      style: { type: 'simple', color: base.fillColor },
      styleNote: expect.stringContaining('nine active'),
    })
  })

  it('samples five equal intervals only on the gradient channel used by the geometry', () => {
    const input = vector([-1, 2, 11, 4, 5], { ...gradient, channel: 'fill' })
    input.data.features[3].geometry = line
    input.data.features[4].geometry = polygon
    const [points, lines, areas] = portalPublicationSources([input])
    expect(points.style).toMatchObject({
      type: 'range',
      column: 'depth',
      breaks: [2, 4, 6, 8],
      colors: ['#330000', '#990000', '#ff0000', '#ff6666', '#ffcccc'],
    })
    expect(points.features.map((f) => classIndex(points.style, f))).toEqual([0, 1, 4])
    expect(areas.style).toEqual(points.style)
    expect(lines.style).toEqual({ type: 'simple', color: base.strokeColor })
    const strokes = portalPublicationSources([{ ...input, style: { ...gradient, channel: 'stroke' } }])
    expect(strokes[0].style).toEqual({ type: 'simple', color: base.fillColor })
    expect(strokes[1].style).toEqual(points.style)
    expect(strokes[2].style).toEqual({ type: 'simple', color: base.fillColor })
  })

  it('retains mixed gradient values in GeoJSON and emits an editable field with the same QGIS classes', () => {
    const input = vector([0, '2', 2, 10, null, false], gradient)
    const before = structuredClone(input)
    const [source] = portalPublicationSources([input])
    const figure = buildFigure({ source, options: defaultOptions(source) })
    const { qgs } = qgisFiles(figure.analysis, figure.page)
    expect(figure.analysis.result.indices).toEqual([0, 5, 1, 4, 5, 5])
    expect(figure.analysis.result.key.at(-1)).toMatchObject({ label: 'Other', count: 3, color: base.fillColor })
    expect(source.features.map((f) => f.properties?.depth)).toEqual([0, '2', 2, 10, null, false])
    expect(qgs).toContain('trim(to_string(&quot;map_class&quot;))')
    expect(qgs).toContain('filter="ELSE"')
    expect(input).toEqual(before)
  })

  it('falls back explicitly for missing measures or indistinguishable gradient breaks', () => {
    const stops = [
      { value: 1, color: '#ffffff' },
      { value: 1 + Number.EPSILON, color: '#000000' },
    ]
    for (const input of [vector(['2', null], gradient), vector([1], { ...gradient, stops })]) {
      const [layer] = portalPublicationSources([input])
      expect(layer.style).toEqual({ type: 'simple', color: base.fillColor })
      expect(layer.styleNote).toContain('base colour')
    }
  })
})
