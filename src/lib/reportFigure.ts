/** Web export boundary. Only GraphKit's portable report code is included, never its React gallery. */
import {
  readXYChart,
  renderChartSvg,
  readAnalysis,
  analysisCsv,
  chartCsv,
  type AnalysisFigure,
  type XYChart,
} from '../../vendor/graph-kit/src/report'
import { rasterizeSvg } from '../../vendor/graph-kit/src/report-browser'

export { readXYChart, readAnalysis, type XYChart, type AnalysisFigure }
export {
  analysisArtwork,
  profileCursor,
  svgDataUrl,
  type Panels,
  type Panel,
  type Trace,
  type Bins,
  type Radar,
} from '../../vendor/graph-kit/src/report'
export type PortableFigure = XYChart | AnalysisFigure

export const figureTypes = {
  csv: { description: 'Chart data', extension: 'csv', mime: 'text/csv;charset=utf-8' },
  json: { description: 'Chart data', extension: 'json', mime: 'application/json' },
  svg: { description: 'Vector figure', extension: 'svg', mime: 'image/svg+xml' },
  png: { description: 'PNG figure', extension: 'png', mime: 'image/png' },
}
export type FigureFormat = keyof typeof figureTypes
export function figureArtwork(chart: PortableFigure) {
  const svg = renderChartSvg(chart)
  // A long legend or horizontal categories can increase the final height.
  const [, width, height] = svg.match(/<svg[^>]+width="(\d+)" height="(\d+)"/) ?? []
  if (!width || !height) throw Error('Missing figure dimensions.')
  return { svg, width: Number(width), height: Number(height) }
}

export async function figureFile(input: PortableFigure, format: FigureFormat) {
  const source = input.kind === 'xy' ? readXYChart(input) : readAnalysis(input)
  if (format === 'csv')
    return new Blob(['\ufeff' + (source.kind === 'xy' ? chartCsv(source) : analysisCsv(source))], {
      type: figureTypes.csv.mime,
    })
  const payload =
    format === 'json'
      ? JSON.stringify({ renderer: 'graph-kit', source }, null, 2)
      : format === 'png'
        ? new Uint8Array(await rasterizeSvg(renderChartSvg(source)))
        : renderChartSvg(source)
  return new Blob([payload], { type: figureTypes[format].mime })
}
