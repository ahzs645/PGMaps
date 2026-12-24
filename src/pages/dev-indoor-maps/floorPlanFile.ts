/** Writes floor plan pages as files. The drawing is `floorPlan.ts`; the PDF library is passed in. No DOM. */
import { cropOps } from '@/lib/mapSheet/cropOps'
import { addSheetPage, createSheetPdf, drawSheetPdf, type JsPdfModule } from '@/lib/mapSheet/renderPdf'
import { standaloneSheetSvg, type SheetFaceSource } from '@/lib/mapSheet/renderSvg'
import { woffDataUrl } from '@/lib/mapSheet/greatForest'
import { outlineText, readSheetFonts, type SheetFont } from '@/lib/mapSheet/sheetFont'
import type { PlanPage } from './floorPlan'
import { faceIds, sheetFaces, type ChosenFonts, type FaceId } from './overheadFaces'

/** The fonts for the text that has a `face` of its own. */
export interface PlanFonts {
  /** From files the person chose: they come first, and are drawn as shapes in every kind of file. */
  chosen: Readonly<Record<string, SheetFont | undefined>>
  /** The project's own. An SVG has them as font files, so that its text stays text. */
  open: Readonly<Record<string, SheetFont | undefined>>
  sources: readonly SheetFaceSource[]
}

/** From the files of the project's own fonts. */
export const planFonts = (files: Readonly<Record<FaceId, Uint8Array>>, chosen: ChosenFonts): PlanFonts => ({
  chosen,
  open: Object.fromEntries(faceIds.map((id) => [id, readSheetFonts(files[id])[0]])),
  sources: faceIds.map((id) => ({
    face: sheetFaces[id].face,
    family: sheetFaces[id].open,
    local: sheetFaces[id].local,
    url: woffDataUrl(files[id]),
  })),
})

export function planPdf(module: JsPdfModule, pages: readonly PlanPage[], fonts?: PlanFonts): Uint8Array {
  const drawn = ({ ops }: PlanPage) => {
    const cropped = cropOps(ops)
    return fonts ? outlineText(cropped, [fonts.chosen, fonts.open], { searchable: true }) : cropped
  }
  const [first, ...others] = pages
  const pdf = createSheetPdf(module, first.width, first.height)
  pdf.setProperties({ title: 'UNBC Prince George floor plans', subject: 'A map from PGMaps', creator: 'PGMaps' })
  drawSheetPdf(pdf, module, drawn(first))
  pdf.outline.add(null, first.title, { pageNumber: 1 })
  others.forEach((page, i) => {
    addSheetPage(pdf, page.width, page.height)
    drawSheetPdf(pdf, module, drawn(page))
    pdf.outline.add(null, page.title, { pageNumber: i + 2 })
  })
  return new Uint8Array(pdf.output('arraybuffer'))
}

/** One file for each page, numbered so that they sort lowest first. */
export function planSvgs(pages: readonly PlanPage[], fonts?: PlanFonts): { name: string; data: Uint8Array }[] {
  const wide = String(pages.length).length
  return pages.map((page, i) => ({
    name:
      [...(pages.length > 1 ? [String(i + 1).padStart(wide, '0')] : []), 'unbc', page.title]
        .join('-')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-') + '.svg',
    data: new TextEncoder().encode(planSvg(page, fonts)),
  }))
}

export function planSvg(page: PlanPage, fonts?: PlanFonts): string {
  // Cut, not clipped, so that it is right in a document or a program that knows no clip paths.
  const cropped = cropOps(page.ops)
  const ops = fonts ? outlineText(cropped, [fonts.chosen]) : cropped
  const used = new Set(ops.flatMap((op) => (op.op === 'text' && op.face ? [op.face.id] : [])))
  return standaloneSheetSvg(ops, page.width, page.height, {
    title: 'UNBC Prince George, ' + page.title,
    faces: fonts?.sources.filter(({ face }) => used.has(face.id)),
  })
}
