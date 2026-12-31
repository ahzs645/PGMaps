import { figureArtwork, rasterizeSvg } from '@/lib/reportFigure'
import { localDayOf } from '@/lib/localDay'
import { collarPlan, drillProfile, profileHoles } from '@/lib/drillholes/drawings'
import { sheetArtwork } from '@/lib/drillholes/sheetArtwork'
import { evidenceCsv, offsetCsv } from '@/lib/drillholes/reportData'
import { drillDocument } from './document'
import { chosenParts, type ReportSelection } from './selection'
import { withPdfPages } from './layoutPages'

export const fileTypes = {
  profiles: { description: 'Angled logs · PDF', extension: 'pdf', mime: 'application/pdf' },
  series: { description: 'Plan and sections · PDF', extension: 'pdf', mime: 'application/pdf' },
  atlas: { description: 'Atlas of all source sheets · PDF', extension: 'pdf', mime: 'application/pdf' },
  pdf: { description: 'PDF document', extension: 'pdf', mime: 'application/pdf' },
  docx: {
    description: 'Word document',
    extension: 'docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  html: { description: 'Self-contained HTML', extension: 'html', mime: 'text/html;charset=utf-8' },
  offsets: { description: 'Section offsets · CSV', extension: 'csv', mime: 'text/csv;charset=utf-8' },
  csv: { description: 'Evidence rows', extension: 'csv', mime: 'text/csv;charset=utf-8' },
}
export type Format = keyof typeof fileTypes

export function selectedDrawing(s: ReportSelection) {
  if (!s.sheet) return
  return sheetArtwork(s.sheet, {
    report: s.data.report,
    property: s.data.property,
    labels: s.labels,
    grid: s.grid,
    figure: 1,
    format: s.format,
  })
}

export async function documentFor(s: ReportSelection) {
  const chosen = chosenParts(s)
  const charts = new Map(s.charts.filter((c) => chosen.has(c.key)).map((c) => [c.key, figureArtwork(c.chart)]))
  const sheet = chosen.has('sheet') ? selectedDrawing(s) : undefined
  return drillDocument(s, { charts, sheet }, rasterizeSvg)
}

export async function previewHtml(s: ReportSelection) {
  const [doc, kit] = await Promise.all([documentFor(s), import('@/branding/kitDocumentFiles')])
  return kit.kitDocumentHtml(doc)
}
export async function reportFile(s: ReportSelection, format: Format): Promise<{ file: Blob; notes?: string }> {
  const type = fileTypes[format].mime
  if (format === 'profiles') {
    const { atlasPdf } = await import('./atlas')
    const holes = profileHoles(s.data.holes)
    if (!holes.length) throw Error('No holes with usable length and dip.')
    const plan = collarPlan(holes)
    const first = plan ? 1 : 0
    const file = await atlasPdf(first + holes.length, (index) => {
      const sheet = plan && !index ? plan : drillProfile(holes[index - first], s.data.metal)
      if (!sheet) throw Error('Could not draw this profile.')
      return sheetArtwork(sheet, {
        property: s.data.property,
        report: s.data.report,
        figure: index + 1,
        format: sheet === plan ? 'auto' : 'strip',
        labels: s.labels,
        grid: s.grid,
      })
    })
    return { file }
  }
  if (format === 'atlas' || format === 'series') {
    const { atlasPdf } = await import('./atlas')
    const sheets = (format === 'series' ? s.series : s.atlas) ?? []
    if (!sheets.length || (format === 'series' && sheets.length < 2))
      throw Error('Choose a plan with a linked section.')
    const file = await atlasPdf(sheets.length, (index) =>
      sheetArtwork(sheets[index], {
        property: s.data.property,
        report: s.data.report,
        figure: index + 1,
        format: format === 'series' && sheets[index] !== s.sheet ? 'auto' : s.format,
        labels: s.labels,
        grid: s.grid,
      }),
    )
    return { file }
  }
  if (format === 'offsets') {
    if (!s.projection) throw Error('Choose a calculated plan or section.')
    return { file: new Blob(['\ufeff', offsetCsv(s.data.report, s.projection)], { type }) }
  }
  if (format === 'csv') return { file: new Blob(['\ufeff', evidenceCsv(s.data)], { type }) }
  if (format === 'html') return { file: new Blob([await previewHtml(s)], { type }) }
  const [doc, kit] = await Promise.all([documentFor(s), import('@/branding/kitDocumentFiles')])
  const word = await kit.kitDocumentDocx(doc, localDayOf())
  if (format === 'docx') return { file: new Blob([new Uint8Array(word)], { type }) }
  const { wordPdf } = await import('@/branding/wordLayout')
  const pdf = await wordPdf(withPdfPages(word, s.data.report))
  return { file: new Blob([new Uint8Array(pdf.bytes)], { type }), notes: pdf.notes }
}
