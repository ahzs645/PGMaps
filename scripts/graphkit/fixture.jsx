import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { ReportChart } from '../../packages/geo-toolkit/src/visualizations/reports/ReportChart'
import { defaultReportRecipe, runReport } from '@pgmaps/geo-toolkit/visualizations'
import { snapshot, picture } from '../../src/components/report-designer/reportArtwork'
import { buildReportFile } from '../../src/components/report-designer/reportFiles'
import { planningFigure } from '../../src/components/report-designer/planningFigure'
import { printPages, figureFile } from '../../src/lib/reportFigure'
const day = '2026-12-21'
const now = () => performance.now()
const root = createRoot(document.getElementById('report'))
export async function paired([chart, num, rep]) {
  const title = 'Stand volume by survey year'
  const data = {
    id: 'example',
    label: 'Training stands',
    chart: 'bars',
    fields: [
      { key: 'Year', label: 'Year', type: 'string' },
      { key: 'Type', label: 'Stand', type: 'string' },
      { key: 'Volume', label: 'Volume', unit: 'm³', type: 'number', additive: true, decimals: 2 },
    ],
    rows: [
      ...Array.from({ length: num * 3 * 10 }, (_, i) => ({
        Year: String(2020 + Math.floor(i / 30)),
        Type: ['Fir', 'Pine', 'Spruce'][Math.floor(i / 10) % 3],
        Volume: Math.round(
          150 + Math.floor(i / 30) * 3 + Math.sin(i * 0.23) * 22 + (i % 13) + (Math.floor(i / 10) % 3) * 27,
        ),
      })),
      { Year: 'Excluded', Type: 'Pine', Volume: -1 },
    ],
    pivot: { rows: ['Year'], columns: ['Type'], measure: 'Volume', aggregation: 'sum' },
  }
  const result = runReport(data, { ...defaultReportRecipe(data), query: 'Volume >= 0', chart })
  const spec = planningFigure(result, title)
  if (!spec || result.rows.length !== data.rows.length - 1 || JSON.stringify(spec).includes('Excluded'))
    throw Error('Invalid ' + chart)
  flushSync(() => root.render(<ReportChart result={result} />))
  await new Promise(requestAnimationFrame)
  const live = document.querySelector('[data-report-chart] svg')
  if (!live) throw Error('No native artwork ' + chart)
  const standalone = await figureFile(spec, 'pdf')
  if ((await standalone.slice(0, 5).text()) !== '%PDF-') throw Error('Invalid standalone PDF')
  const saved = []
  for (let trial = -2; trial < rep; trial++) {
    for (const mode of trial % 2 ? ['native', 'graphkit'] : ['graphkit', 'native']) {
      const a = now()
      const copies = mode === 'native' ? [snapshot(live)] : printPages(spec)
      const art = copies[0]
      if (!art || copies.some((p) => !p.svg.includes('<svg') || /NaN|Infinity/.test(p.svg)))
        throw Error('Invalid artwork')
      if (mode === 'graphkit' && chart === 'box' && num === 24 && copies.length < 2)
        throw Error('Dense box plot was not split')
      const b = now()
      const charts = []
      for (const copy of copies) charts.push(await picture(copy, true))
      const [chartImage, ...continuation] = charts
      const c = now()
      const pdf = await buildReportFile({ title, result, day, chart: chartImage, continuation }, 'pdf')
      const d = now()
      if (pdf[0] !== 37 || pdf.length < 5000) throw Error('PDF did not build')
      if (trial >= 0)
        saved.push({
          chart,
          mode,
          num,
          trial,
          svg: b - a,
          png: c - b,
          pdf: d - c,
          export: d - a,
          bytes: pdf.length,
          tiles: copies.length,
          width: art.width,
          height: art.height,
        })
    }
  }
  return saved
}
