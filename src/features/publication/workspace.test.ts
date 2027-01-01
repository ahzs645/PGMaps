import { describe, expect, it } from 'vitest'
import { qptSettings } from '../../../scripts/publication-input'
import { prepareLayer } from '@/pages/dev-data/layerData'
import { layerFromUpload } from '@/pages/dev-data/layerFactory'
import { demoMission } from '@/pages/dev-mmgis/demo'
import { prepareMissionLayer } from '@/pages/dev-mmgis/featureIdentity'
import { readMissionJson } from '@/pages/dev-mmgis/missionCodec'
import { workspaceSources } from './workspace'
import { defaultOptions, methodsFor, readTemplate, TEMPLATE_SCHEMA } from './model'
import { buildFigure } from './figure'

const marker: GeoJSON.Point = { type: 'Point', coordinates: [-122, 53] }
const line: GeoJSON.LineString = {
  type: 'LineString',
  coordinates: [
    [-122, 53],
    [-122.1, 53.01],
  ],
}
function mixed(...types: GeoJSON.Geometry[]) {
  const collection: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: types.map((geometry, i) => ({ type: 'Feature', geometry, properties: { reading: i }, id: 'site-' + i })),
  }
  const layer = layerFromUpload('field', 'field.json', { name: 'Samples', collection, skipped: 0 })
  return workspaceSources([layer], () => prepareLayer(layer, collection))
}

describe('workspace publication adapter', () => {
  it('matches trimmed table keys and warns only when the visible map colour changes', () => {
    const collection: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [' Cedar ', 'Cedar', 'Fir', ' Pine '].map((tree, i) => ({
        type: 'Feature',
        geometry: marker,
        properties: { tree, reading: i },
      })),
    }
    const layer = layerFromUpload('trees', 'trees.geojson', { name: 'Trees', collection, skipped: 0 })
    layer.style = {
      type: 'categories',
      column: 'tree',
      categories: [
        { value: 'Cedar', color: '#336600' },
        { value: 'Fir', color: '#334477' },
      ],
      otherColor: null,
    }
    const before = structuredClone({ collection, layer })
    const sources = () => workspaceSources([layer], () => prepareLayer(layer, collection))[0]
    const source = sources()
    const options = defaultOptions(source)
    const { analysis } = buildFigure({ source, options })
    expect(analysis.result.key.map(({ label, count, color }) => [label, count, color])).toEqual([
      ['Cedar', 2, '#336600'],
      ['Fir', 1, '#334477'],
    ])
    expect(analysis.warnings.join(' ')).toContain('leading and trailing spaces')
    const graduated = buildFigure({ source, options: { ...options, method: 'graduated', field: 'reading' } })
    expect(graduated.analysis.warnings).not.toContain(source.styleNote)
    expect({ collection, layer }).toEqual(before)
    layer.filter = { column: 'tree', values: ['Fir', 'Pine'] }
    layer.style.otherColor = '#222222'
    expect(sources().styleNote).toBeUndefined()
    layer.filter = null
    layer.style.otherColor = '#360'
    expect(sources().styleNote).toBeUndefined()
  })
  it('separates mixed uploads, keeping the selected layer’s primary ID and the feature IDs', () => {
    const sources = mixed(marker, line, marker)
    expect(sources.map((s) => s.id)).toEqual(['field', 'field-line'])
    expect(sources.map((s) => s.features.length)).toEqual([2, 1])
    expect(sources[0].features.map((f) => f.id)).toEqual(['site-0', 'site-2'])
    const options = readTemplate(
      JSON.stringify({ schema: TEMPLATE_SCHEMA, options: { method: 'graduated', field: 'temperature' } }),
      sources[0],
      { field: 'reading' },
    )
    expect(buildFigure({ source: sources[0], options, context: sources[1] }).analysis.count).toBe(2)
  })
  it('counts one observation per family within a mission geometry collection', () => {
    const sources = mixed({
      type: 'GeometryCollection',
      geometries: [marker, { type: 'GeometryCollection', geometries: [line, marker] }],
    })
    const points = sources.find((s) => s.geometry === 'point')!
    expect(sources).toHaveLength(2)
    expect(points.features).toHaveLength(1)
    expect(points.features[0].geometry.type).toBe('MultiPoint')
    expect(methodsFor(points)).not.toContain('kde')
    expect(points.features[0].id).toBe('site-0')
  })
  it('keeps saved missions usable and rejects rounded identifiers only when preparing a figure', () => {
    const mission = demoMission()
    const layer = mission.layers.find((l) => l.geometry === 'point')!
    const fromSaved = (siteId: number | string, geometry: GeoJSON.Geometry) => {
      layer.data.features = [{ type: 'Feature', geometry, properties: { siteId } }]
      const saved = readMissionJson(JSON.stringify({ ...mission, layers: [layer] })).layers[0]
      return workspaceSources([saved], () => prepareMissionLayer(saved))[0]
    }
    const collection: GeoJSON.GeometryCollection = { type: 'GeometryCollection', geometries: [marker] }
    for (const geometry of [marker, collection]) {
      const source = fromSaved(Number.MAX_SAFE_INTEGER + 1, geometry)
      expect(source.features).toHaveLength(1)
      expect(() => buildFigure({ source, options: defaultOptions(source) })).toThrow('identifiers')
    }
    const source = fromSaved('9007199254740993', collection)
    expect(source.features[0].properties?.siteId).toBe('9007199254740993')
    expect(buildFigure({ source, options: defaultOptions(source) }).analysis.count).toBe(1)
  })
  it('blocks partial output if one geometry collection could not be split', () => {
    const projected = { ...marker, crs: 'EPSG:3857' }
    const sources = mixed(marker, line, { type: 'GeometryCollection', geometries: [projected] })
    expect(sources).toHaveLength(2)
    for (const source of sources)
      expect(() => buildFigure({ source, options: defaultOptions(source) })).toThrow('WGS 84')
  })
  it('reads QGIS-resaved numeric entities without evaluating a document type or native layout items', () => {
    const layer = mixed(marker)[0]
    const text = `<Layout><customproperties><Option type="Map">
    <Option type="QString" name="pgmaps/publication" value="{&#xa;&quot;schema&quot;:&quot;pgmaps-publication-v1&quot;,&quot;options&quot;:{&quot;title&quot;:&quot;Heat &amp; shade&quot;}}"/>
    </Option></customproperties></Layout>`
    expect(readTemplate(qptSettings(text), layer).title).toBe('Heat & shade')
    expect(() => qptSettings('<!DOCTYPE Layout>' + text)).toThrow('QPT')
    expect(() => qptSettings('<Layout/>')).toThrow('QPT')
  })
  it('validates both the template shape and any replacement settings', () => {
    const source = mixed(marker)[0]
    expect(() => readTemplate(JSON.stringify({ schema: TEMPLATE_SCHEMA, options: null }), source, {})).toThrow(
      'settings',
    )
    expect(() =>
      readTemplate(JSON.stringify({ schema: TEMPLATE_SCHEMA, options: {} }), source, { field: 'old_field' }),
    ).toThrow('numeric')
    expect(() => readTemplate(JSON.stringify({ schema: TEMPLATE_SCHEMA, options: {} }), source, { dpi: 72 })).toThrow(
      'dpi',
    )
  })
})
