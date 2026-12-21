/** Web export boundary. Only GraphKit's portable report code is included, never its React gallery. */
import { readXYChart, renderChartSvg, type XYChart } from '../../vendor/graph-kit/src/report'
import { rasterizeSvg } from '../../vendor/graph-kit/src/report-browser'

export { readXYChart, type XYChart }

export const figureTypes = {
  json: { description: 'Editable chart', extension: 'json', mime: 'application/json' },
  svg: { description: 'Vector figure', extension: 'svg', mime: 'image/svg+xml' },
  png: { description: 'PNG figure', extension: 'png', mime: 'image/png' },
}
export type FigureFormat = keyof typeof figureTypes
export function figureArtwork(chart: XYChart) {
  const svg = renderChartSvg(chart)
  // A long legend or horizontal categories can increase the final height.
  const [, width, height] = svg.match(/<svg[^>]+width="(\d+)" height="(\d+)"/) ?? []
  if (!width || !height) throw Error('Missing figure dimensions.')
  return { svg, width: Number(width), height: Number(height) }
}

export async function figureFile(input: XYChart, format: FigureFormat) {
  const source = readXYChart(input)
  const payload =
    format === 'json'
      ? JSON.stringify({ renderer: 'graph-kit', source }, null, 2)
      : format === 'png'
        ? new Uint8Array(await rasterizeSvg(renderChartSvg(source)))
        : renderChartSvg(source)
  return new Blob([payload], { type: figureTypes[format].mime })
}
