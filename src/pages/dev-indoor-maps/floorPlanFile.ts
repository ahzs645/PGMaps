/** Writes floor plan pages as files. The drawing is `floorPlan.ts`; the PDF library is passed in. No DOM. */
import { addSheetPage, createSheetPdf, drawSheetPdf, type JsPdfModule } from '@/lib/mapSheet/renderPdf'
import { standaloneSheetSvg } from '@/lib/mapSheet/renderSvg'
import type { PlanPage } from './floorPlan'

export function planPdf(module: JsPdfModule, pages: readonly PlanPage[]): Uint8Array {
  const [first, ...others] = pages
  const pdf = createSheetPdf(module, first.width, first.height)
  pdf.setProperties({ title: 'UNBC Prince George floor plans', subject: 'A map from PGMaps', creator: 'PGMaps' })
  drawSheetPdf(pdf, module, first.ops)
  pdf.outline.add(null, first.title, { pageNumber: 1 })
  others.forEach((page, i) => {
    addSheetPage(pdf, page.width, page.height)
    drawSheetPdf(pdf, module, page.ops)
    pdf.outline.add(null, page.title, { pageNumber: i + 2 })
  })
  return new Uint8Array(pdf.output('arraybuffer'))
}

/** One file for each page, numbered so that they sort lowest first. */
export function planSvgs(pages: readonly PlanPage[]): { name: string; data: Uint8Array }[] {
  const wide = String(pages.length).length
  return pages.map((page, i) => ({
    name:
      [...(pages.length > 1 ? [String(i + 1).padStart(wide, '0')] : []), 'unbc', page.title]
        .join('-')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-') + '.svg',
    data: new TextEncoder().encode(
      standaloneSheetSvg(page.ops, page.width, page.height, { title: 'UNBC Prince George, ' + page.title }),
    ),
  }))
}
