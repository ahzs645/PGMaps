import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { inferAttributes } from '@/lib/featureAttributes'
import { simpleStyle, type LayerStyle } from '@/lib/layerStyle'
import { buildFigure } from './figure'
import { defaultOptions, type PublicationSource } from './model'
import { dataFile, qgisFiles, qgisProject } from './qgis'

const range: LayerStyle = {
  type: 'range',
  column: 'reading',
  classification: 'equal-interval',
  ramp: 'blues',
  breaks: [3],
  min: 1,
  max: 5,
  colors: ['#00ff00', '#0000ff'],
}

function example(style: LayerStyle, readings: unknown[], reserved = {}) {
  const features: GeoJSON.Feature[] = readings.map((reading, i) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-124 + i / 100, 54] },
    properties: { reading, other: i === 0 ? 1 : 'A', ...(i === readings.length - 1 ? reserved : {}) },
  }))
  const source: PublicationSource = {
    id: 'sites',
    name: 'Sites',
    geometry: 'point',
    attributes: inferAttributes(features),
    features,
    style,
    credit: 'Test data',
  }
  const { analysis, page } = buildFigure({ source, options: { ...defaultOptions(source), labelField: 'reading' } })
  const { qgs, layers } = qgisFiles(analysis, page)
  const geojson = dataFile(analysis, analysis.result) as string
  const exported: GeoJSON.FeatureCollection = JSON.parse(geojson)
  const column = (key: string) => exported.features.map((f) => f.properties?.[key])
  return { analysis, page, column, geojson, qgs, qml: layers.get(analysis.result)!.qml, features }
}

describe('QGIS field types', () => {
  it('keeps mixed measurements editable and supplies numeric rules and text labels in both exports', async () => {
    const readings = [1, ' 9 ', 3, '', 5, null]
    const { analysis, page, column, geojson, qgs, qml, features } = example(range, readings, {
      PGMAPS_Value: 'original',
      pgmaps_value_: 10,
      PGMAPS_LABEL: 'retain',
    })
    expect(analysis.result.indices).toEqual([0, 2, 1, 2, 1, 2])
    expect(column('reading')).toEqual(readings)
    expect(column('PGMAPS_Value').at(-1)).toBe('original')
    expect(column('pgmaps_value__')).toEqual([1, null, 3, null, 5, null])
    expect(column('pgmaps_label_')).toEqual(['1', '9', '3', null, '5', null])
    for (const document of [qml, qgs]) {
      expect(document).toContain('&quot;pgmaps_value__&quot; &gt;= 3')
      expect(document).toContain('fieldName="pgmaps_label_"')
    }
    expect(analysis.result.style).toEqual(range)
    if (analysis.result.kind === 'vector') expect(analysis.result.features).toEqual(features)
    const zip = await JSZip.loadAsync(await qgisProject(analysis, page))
    expect(await zip.file('result.geojson')!.async('string')).toBe(geojson)
    expect(await zip.file('figure.qgs')!.async('string')).toBe(qgs)
  })

  it('shares one trimmed text field between categories and labels', () => {
    const style: LayerStyle = {
      type: 'categories',
      column: 'reading',
      categories: [{ value: '42', color: '#0000ff' }],
      otherColor: '#00ff00',
    }
    const { column, qml, geojson } = example(style, [42, ' 42 ', true, null])
    expect(column('pgmaps_category')).toEqual(['42', '42', 'true', null])
    expect(qml).toContain('trim(to_string(&quot;pgmaps_category&quot;))')
    expect(qml).toContain('fieldName="pgmaps_category"')
    expect(geojson).not.toContain('pgmaps_label')
  })

  it('handles a mixed label without a thematic style', () => {
    const { column, qml } = example(simpleStyle('#0000ff'), [1, 'A'])
    expect(column('pgmaps_label')).toEqual(['1', 'A'])
    expect(qml).toContain('fieldName="pgmaps_label"')
  })

  it('keeps ordinary category rules live and trims literal QGIS labels, including byte order marks', () => {
    const style: LayerStyle = {
      type: 'categories',
      column: 'reading',
      categories: [{ value: 'A', color: '#0000ff' }],
      otherColor: '#00ff00',
    }
    const padded = example(style, [' A ', '\tA\n', '\u00a0A\u00a0'])
    expect(padded.qml).toContain('trim(to_string(&quot;reading&quot;))')
    expect(padded.qml).toContain('fieldName="pgmaps_label"')
    expect(padded.column('pgmaps_label')).toEqual(['A', 'A', 'A'])
    const original = ['A\uFEFF', ' A ']
    const marked = example(style, original)
    expect(marked.column('reading')).toEqual(original)
    expect(marked.column('pgmaps_category')).toEqual(['A', 'A'])
    expect(marked.qml).toContain('trim(to_string(&quot;pgmaps_category&quot;))')
    expect(marked.qml).toContain('fieldName="pgmaps_category"')
  })

  it('leaves homogeneous fields, nulls and unrelated mixed columns alone', () => {
    const { qml, geojson, features } = example(range, [1, null, 5])
    expect(geojson).toBe(JSON.stringify({ type: 'FeatureCollection', features }))
    expect(qml).toContain('&quot;reading&quot; &gt;= 3')
    expect(qml).toContain('fieldName="reading"')
  })
})
