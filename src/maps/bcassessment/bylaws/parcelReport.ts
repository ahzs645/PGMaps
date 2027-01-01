/**
 * The parcel comparison as a report to hand on: the two dated observations side by side with their mapped outlines,
 * the overlaps between them, the bylaw provisions and adopted records the screen cites, and the review flags still
 * open. A document-kit document in PGMaps' plain report theme (`@/lib/documentKit/blocks`), written as the HTML page
 * that downloads; until 14 December 2026 it was an HTML string with a stylesheet of its own.
 */
import type { Block, Document, ImageData, TableBlock, TableCell } from 'document-kit'
import { b, heading, link, linkLine, list, none, p, REPORT_THEME, table, t } from '@/lib/documentKit/blocks'
import { downloadText } from '@/lib/download'
import type { Shape } from '@/lib/geo/albersOverlay'
import { drawParcelComparisonMap } from './parcelComparisonCanvas'
import type { ComparisonSide, ParcelComparison } from './parcelComparison'
import type { ParcelReviewItem } from './parcelReviewEvidence'
import type { BylawLink } from './sources'
import { fromBase64 } from '@/lib/bytes'

const percent = new Intl.NumberFormat('en-CA', { style: 'percent', maximumFractionDigits: 1 })
const sqm = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })

/** The pixel size the two maps are drawn at (`downloadParcelReport`'s canvases). */
const MAP_PX = { width: 620, height: 380 }
const PNG_PREFIX = 'data:image/png;base64,'
const NO_BORDER = { style: 'none' } as const

export interface ParcelReportInput {
  address: string
  pid: string | null
  share: string
  comparison: ParcelComparison
  review: ParcelReviewItem[]
  clauses: BylawLink[]
  /** The earlier and the later map as PNG data URLs; anything else prints no picture. */
  maps: [string, string]
  madeAt: string
  overlayLabel?: string
}

/** A map's PNG as the kit takes a picture: its bytes, with the size it was drawn at. */
function mapImage(dataUrl: string): ImageData | null {
  if (!dataUrl.startsWith(PNG_PREFIX)) return null
  const bytes = fromBase64(dataUrl.slice(PNG_PREFIX.length))
  return { bytes, format: 'png', ...MAP_PX }
}

/** One observation: its name and date, its mapped outlines, the zoning found, and where it was read from. */
function sideCell(side: ComparisonSide, map: string, which: 'earlier' | 'later'): TableCell {
  const image = mapImage(map)
  const zoning = side.parcels.length
    ? [...new Set(side.zoning.map(({ code }) => code))].join(', ') || 'No mapped zoning found in the selected footprint'
    : 'No matching or overlapping parcel footprint in this observation. Verify the earlier outline from the registered plan and dated exhibit.'
  const blocks: Block[] = [
    p(b(side.label, { size: 11.5 }), { spacing: { after: 1 }, keepWithNext: true }),
    p(side.date, { keepWithNext: true }),
    ...(image
      ? [
          {
            type: 'figure',
            image,
            alt: `Mapped ${which} parcel outlines`,
            fit: { width: 240, height: 150 },
            border: { width: 0.75, color: 'bcc6cf' },
          } satisfies Block,
        ]
      : []),
    p(zoning),
    ...(side.sources.length ? [list(side.sources.map((source) => [link(source.label, source.url)]))] : []),
  ]
  return { blocks, padding: { left: 0, right: 12, top: 0, bottom: 0 } }
}

/** The report as one document-kit document. */
export function parcelReportDocument(input: ParcelReportInput): Document {
  const { address, pid, share, comparison, review, clauses, maps, madeAt, overlayLabel } = input
  const sides: TableBlock = {
    type: 'table',
    columnWidths: [1, 1],
    borders: {
      top: NO_BORDER,
      bottom: NO_BORDER,
      left: NO_BORDER,
      right: NO_BORDER,
      insideHorizontal: NO_BORDER,
      insideVertical: NO_BORDER,
    },
    rows: [{ cells: [sideCell(comparison.earlier, maps[0], 'earlier'), sideCell(comparison.later, maps[1], 'later')] }],
  }
  const title = address || 'Prince George parcel'
  const body: Block[] = [
    heading(1, title),
    p([t(`${pid ? `PID ${pid} · ` : ''}Prepared ${madeAt} · `), link('Open comparison in PGMaps', share)], {
      style: 'note',
    }),
    sides,
    ...(overlayLabel ? [p(`Dashed outline · ${overlayLabel}`)] : []),
    heading(2, 'Mapped overlaps'),
    p(
      'Geometry overlaps support parcel research. Confirm legal succession using the registered plan and title records.',
    ),
    comparison.overlaps.length
      ? table(
          ['Earlier footprint', 'Later footprint', 'Overlap', 'Earlier / later share', 'Evidence'],
          comparison.overlaps.map((entry) => [
            entry.earlierLabel,
            entry.laterLabel,
            `${sqm.format(entry.area)} m²`,
            `${percent.format(entry.earlierShare)} / ${percent.format(entry.laterShare)}`,
            entry.basis,
          ]),
          [3, 3, 2, 3, 4],
        )
      : none('No qualifying overlap in the selected comparison.'),
    heading(2, 'Bylaw provisions and adopted records'),
    ...(clauses.length ? [list(clauses.map((source) => [link(source.label, source.url)]))] : []),
    heading(2, 'Open review flags'),
    ...(review.length
      ? review.flatMap((item): Block[] => [
          heading(3, item.title),
          ...item.details.map((detail) => p(detail)),
          p([b('Next evidence'), t(` ${item.nextEvidence}`)]),
          ...(item.sources.length ? [p(linkLine(item.sources), { style: 'small' })] : []),
        ])
      : [none('No review flags reported by the available screens.')]),
  ]
  return {
    metadata: { title: `Parcel review · ${title}` },
    theme: REPORT_THEME,
    // The picture's border above is the one colour this report states; the rest is the theme's.
    sections: [{ body }],
  }
}

/** What the report's page needs of document-kit: its HTML writer (`document-kit/html`), passed in. */
export interface ParcelReportKit {
  writeHtml: (document: Document, options?: { responsive?: boolean }) => string
}

/** The report as one self-contained HTML page, as the kit writes the document. */
export const parcelReportHtml = (kit: ParcelReportKit, input: ParcelReportInput): string =>
  kit.writeHtml(parcelReportDocument(input), { responsive: true })

/**
 * Draws the two maps and downloads the report, in the brand chosen for exports. The kit loads on the click, never
 * with the map.
 */
export async function downloadParcelReport(input: Omit<ParcelReportInput, 'maps'>, overlay?: Shape | null) {
  const extent = [...input.comparison.earlier.parcels, ...input.comparison.later.parcels].map(
    ({ geometry }) => geometry,
  )
  const render = (side: ComparisonSide, highlight?: Shape | null) => {
    const canvas = document.createElement('canvas')
    canvas.width = MAP_PX.width
    canvas.height = MAP_PX.height
    drawParcelComparisonMap(canvas, side, extent, highlight)
    return canvas.toDataURL('image/png')
  }
  const report = parcelReportDocument({
    ...input,
    maps: [render(input.comparison.earlier), render(input.comparison.later, overlay)],
  })
  const { kitDocumentHtml } = await import('@/branding/kitDocumentFiles')
  downloadText(await kitDocumentHtml(report), `pgmaps-parcel-${input.pid ?? 'report'}.html`, 'text/html;charset=utf-8')
}
