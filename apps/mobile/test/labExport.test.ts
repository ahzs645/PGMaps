import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { encode } from 'fast-png'
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { regions, labLevels } from '@/lib/mapApps/boundaries'
import { correlationImageLegend, densityImageLegend, indexImageLegend } from '@/lib/mapApps/labMapImage'
import { indexExportMetrics, scoreEquation } from '@/lib/mapApps/labReport'
import { summarizeScores } from '@/maps/scorebuilder/lib/scoreSummaries'
import { mapImageCredit, ONLINE_STYLE_CREDIT, ONLINE_STYLE_URL } from '../src/basemap/styles'
import { prepareLabImage, indexReportData } from '../src/projects/labExport'
import { analyseModel, lensExport } from '../src/projects/modelAnalysis'
import { labDate, labDefaults, labLinkDetails, prepareLab } from '../src/maps/labs'
import { renderLabPdf } from '../src/projects/labPdf'
import { computeScores, modelFor, modelInput } from '../src/projects/model'

const model = modelFor('park-access-equity')!
const edits = { additive: true, weights: { populationDensity: 23 } }
const results = computeScores(model, edits)
const png = encode({ width: 400, height: 800, channels: 4, depth: 8, data: new Uint8Array(400 * 800 * 4).fill(205) })
const uri = 'data:image/png;base64,' + Buffer.from(png).toString('base64')
const options = { title: 'Edited index', subtitle: 'PGMaps Index Lab', filename: 'index-lab-map.png' }

it('captures the live map at display scale with the web banner, legend and credits', () => {
  const legend = indexImageLegend(model.paletteProfile, model.settings, summarizeScores(results))
  const image = prepareLabImage({ uri, attribution: mapImageCredit(ONLINE_STYLE_URL) }, { ...options, legend }, 1)
  expect(image.width).toBe(400)
  expect(image.height).toBe(878)
  expect(image.marks.find((m) => m.kind === 'map')).toMatchObject({ x: 0, y: 56, width: 400, height: 800 })
  expect(image.marks.find((m) => m.kind === 'gradient')?.colors).toEqual(model.paletteProfile.colors)
  expect(image.marks.some((m) => m.kind === 'text' && m.value === ONLINE_STYLE_CREDIT)).toBe(true)
  expect(mapImageCredit({ sources: { one: { attribution: '<a>© Maps</a>' }, two: { attribution: '© Maps' } } })).toBe(
    '© Maps',
  )
  expect(() => prepareLabImage({ uri: 'AAAA', attribution: '' }, options, 2)).toThrow(/PNG/)
})
it('places low Y at the bottom of the bivariate key and uses the selected lens range', () => {
  const legend = correlationImageLegend('populationDensity', 'parkWalk10Access', false)
  if (legend.kind !== 'bivariate') throw Error('Expected bivariate legend')
  const image = prepareLabImage({ uri, attribution: 'Map' }, { ...options, legend }, 1)
  const grid = image.marks.filter((m) => m.kind === 'fill' && m.width === 16)
  expect(grid).toHaveLength(9)
  expect(grid[0].y).toBeGreaterThan(grid[8].y)
  expect(grid[0]).toMatchObject({ color: legend.palette[0][0] })
  expect(correlationImageLegend('populationDensity', 'parkWalk10Access', true)).toMatchObject({
    kind: 'gradient',
    maxLabel: 'Above fit',
  })
  expect(densityImageLegend('populationDensity', model.metricRanges)).toMatchObject({ kind: 'gradient' })
})
it('writes a readable PDF with the web method, active equation, score spread and top 30', async () => {
  const { metrics, weights, settings } = modelInput(model, edits)
  const report = indexReportData(model, edits, results, '2026-01-01')
  expect(report.rows).toHaveLength(30)
  expect(report.rows.map((r) => r.region.id)).toEqual(results.slice(0, 30).map((r) => r.region.id))
  expect(report.method).toContain('Active metrics · ' + indexExportMetrics(metrics, settings, weights).length)
  expect(report.equation).toEqual(scoreEquation(metrics, settings, weights))
  expect(report.rows.every((row) => row.rankConfidence === 'Not tested')).toBe(true)
  const data = await renderLabPdf('Équité · 地图', report, png)
  const doc = await PDFDocument.load(data)
  expect(doc.getTitle()).toBe('Équité · 地图')
  expect(doc.getPages().length).toBeGreaterThanOrEqual(2)
  const resources = doc.getPages()[0].node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  expect(resources.keys()).toHaveLength(1)
  expect(report.columns.find((c) => c.label === 'Code')!.value(report.rows[0])).toBeTruthy()
})

it('keeps other Labs out of the opening Index audit until their measures are enabled', async () => {
  const { model } = prepareLab('communityPolygon', 'index', [])
  const packed = model.rows.find((row) => row.metrics.overallDensity > 0)!
  const value = packed.metrics.overallDensity
  const density = (weight: number) =>
    modelInput(model, { weights: { overallDensity: weight } }).rows.find((r) => r.region === packed.region)!.metrics
      .overallDensity
  expect(density(0)).toBe(0)
  expect(density(10)).toBe(value)
  expect(density(0)).toBe(0)
  expect(packed.metrics.overallDensity).toBe(value)
  const analysis = await analyseModel(
    model,
    labDefaults.edits,
    computeScores(model),
    new AbortController().signal,
    () => {},
    () => Promise.resolve(),
  )
  // Captured from the default Index Lab's GeoJSON. One trial ties on score,
  // so including density in this parks + census run used to give rank 25.
  expect(analysis?.scoredRegions.find((row) => row.region.name === 'Central Hart')).toMatchObject({
    rank: 22,
    rankInterval: [21, 26],
    equityAudit: { referenceRank: 8, referenceScore: 50, rankDelta: -14 },
  })
})

it.each(labLevels)('exports active lens values and local clusters with the drawn %s boundaries', (level) => {
  const file = regions[level].file
    .replace('/data/walkability/', 'walkability/output/')
    .replace('/data/census/', 'census/output/')
  const fc = JSON.parse(
    readFileSync(new URL('../../../vendor/bcdatamapper/datascrapers/' + file, import.meta.url), 'utf8'),
  ) as GeoJSON.FeatureCollection
  for (const lab of ['density', 'correlate'] as const) {
    const input = prepareLab(level, lab, fc.features)
    expect(labLinkDetails(input, labDefaults).detail).toContain(labDate)
    expect(lensExport('csv', input, labDefaults).name).toContain(labDate)
    const csv = lensExport('csv', input, labDefaults).data
    const header = csv.split('\n')[0].trim()
    expect(header).toBe(
      lab === 'density'
        ? '"Name","Code","Area (km²)","Overall Sensor Density"'
        : '"Name","Code","Area (km²)","Population Density","10-Minute Park Walk Access"',
    )
    // Opening community values from the web exports, rounded to four decimals.
    if (level === 'communityPolygon')
      expect(csv).toContain(
        lab === 'density'
          ? '"Millar Addition","21","1.3","0.7629"'
          : '"Millar Addition","21","1.3","1844.6959","0.8677"',
      )
    const selection = { ...labDefaults, density: 'parkDensity', x: 'parkDensity', y: 'parkAreaRatio' }
    const first = input.model.rows[0]
    const columns = {
      variableLabel: 'Parks',
      values: new Map([[first.region.id, { cluster: 'HH' as const, p: 0.012, localI: 0.2 }]]),
    }
    expect(lensExport('csv', input, selection, columns).data).toContain('Cluster of Parks')
    const collection = JSON.parse(lensExport('geojson', input, selection, columns).data) as GeoJSON.FeatureCollection
    expect(collection).toHaveProperty('inputSnapshot', labDate)
    expect(collection.features).toHaveLength(input.model.rows.length)
    const feature = collection.features[0]
    expect(feature.geometry).toEqual(input.spatial.find((r) => r.id === first.region.id)?.feature.geometry)
    expect(feature.properties).toMatchObject({
      parkDensity: first.metrics.parkDensity,
      localMoranI: 0.2,
      cluster: 'HH',
    })
    expect(feature.properties).not.toHaveProperty('score')
    expect(feature.properties).not.toHaveProperty('overallDensity')
    expect('parkAreaRatio' in feature.properties!).toBe(lab === 'correlate')
    expect(() => lensExport('geojson', { ...input, spatial: [] }, selection)).toThrow(/polygons/)
  }
})
