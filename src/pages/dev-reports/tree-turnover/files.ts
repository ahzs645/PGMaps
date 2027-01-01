/** Browser export boundary. The kit, GraphKit and embedded fonts load only when a report is requested. */
import { documentTitle, titleFileStem } from '@/lib/documentTitle'
import { treeTurnover } from '../catalogue'
import { colors, gradientLabels, responseLabels } from './content'
import { type ReportInput, turnoverDocument } from './document'

export async function climatePicture({ result, axes }: ReportInput) {
  const { figureArtwork, rasterizeSvg, readXYChart } = await import('@/lib/reportFigure')
  const { gradient, response } = axes
  const chart = readXYChart({
    kind: 'xy',
    version: 1,
    options: {
      width: 820,
      height: 310,
      legend: 'bottom',
      view: 'scatter',
      grid: true,
      xLabel: gradientLabels[gradient],
      yLabel: responseLabels[response] + ' (% per year)',
      yMin: 0,
      axisTitleSize: 16,
      tickLabelSize: 14,
    },
    series: result.regional
      .filter((group) => group.measures)
      .map(({ region }) => ({
        name: region,
        color: colors[region],
        opacity: 0.8,
        markerSizePt: 5,
        points: result.intervals.filter((r) => r.region === region).map((r) => [r[gradient], r[response]]),
      })),
  })
  const artwork = figureArtwork(chart)
  return { ...artwork, bytes: await rasterizeSvg(artwork.svg), format: 'png' as const }
}

export async function reportFiles(input: ReportInput, day: string) {
  const [kit, picture] = await Promise.all([
    import('@/branding/kitDocumentFiles'),
    input.figure ? climatePicture(input) : undefined,
  ])
  const document = turnoverDocument(input, picture)
  const [html, bytes] = await Promise.all([kit.kitDocumentHtml(document), kit.kitDocumentDocx(document, day)])
  const title = documentTitle(input.title, treeTurnover.title)
  const { forest, period, basis } = input.selection
  const name = titleFileStem(title, 'Tree-turnover', 100).replace(/-+$/, '')
  const stem = [name, forest, period, basis, ...(input.figure ? [input.axes.response, input.axes.gradient] : [])].join(
    '-',
  )
  const word = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: kit.DOCX_TYPE })
  const ready = { input, stem, html, word }
  try {
    // Lay out the exact bytes behind the Word download, just like the planning report.
    const { wordPdf } = await import('@/branding/wordLayout')
    const layout = await wordPdf(bytes)
    const pdf = new Blob([layout.bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
    return { ...ready, pdf, notes: layout.notes }
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    return { ...ready, pdf: undefined, notes: 'PDF unavailable. The Word and web files are ready. ' + message }
  }
}
