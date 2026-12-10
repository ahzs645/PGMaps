/**
 * Builds the D-line sheet for Files → Save & export: gathers the D-line's profile on its own
 * ground, the result of the layout the chart shows (the edited one while an edit is open, else the
 * found one; checked in the cable-layout worker when no result is current), its stake-out table and
 * limits, then draws the sheet as a PDF (jsPDF passed in, rasters through `png.ts`) or as an SVG
 * preview. jsPDF loads only when asked for.
 */
import { riggingErrors } from '../cableMechanics'
import { analyzeCableLayout } from '../cableLayout/cableLayoutClient'
import type { CableLayoutResult, LayoutToAnalyse } from '../cableLayout/cableLayout'
import { layoutLimitRows } from '../cableLayout/limits'
import { DEFAULT_SUPPORT_LAYOUT, layoutRun, savedLayoutToAnalyse, supportLayoutErrors } from '../cableLayout/settings'
import { editedLayoutToAnalyse } from '../cableLayout/layoutEdit'
import { analyzeCable } from '../engine'
import { exportGrid } from '../terrain'
import type { CableLine, RoadProject, TerrainSource } from '../types'
import { cableGroundSource, fieldProfileErrors } from './fieldProfile'
import { dLineFrame } from './frame'
import { dLineExtras } from './outputs'
import { buildDLineSheet, type DLineSheetInput } from './sheet'
import type { ExportBrand, UploadedLogo } from '@/branding/model'
import { configurePdfBrand, drawPdfPrintedLogo } from '@/branding/pdf'
import { printedLogoSvg } from '@/branding/presentation'

/** Why the sheet cannot be made for this D-line, or null. Its own invalid inputs refuse it. */
export function dLineSheetUnavailable(line: CableLine | undefined): string | null {
  if (!line) return 'Draw a D-line first: Draw D-line, from the landing to the tailhold.'
  const frame = dLineFrame(line)
  if (!frame) return 'The D-line’s geometry is invalid: correct its ends or insets.'
  if (frame.lengthM < 1) return 'The D-line has no length.'
  if (line.sagModel === 'mechanics' && line.rigging) {
    const rigging = riggingErrors(line.rigging)
    if (rigging.length) return `Correct the D-line’s rigging first. ${rigging[0]}`
    const settings = supportLayoutErrors(line.supportLayout ?? DEFAULT_SUPPORT_LAYOUT)
    if (settings.length) return `Correct the D-line’s support settings first. ${settings[0]}`
  }
  if (line.fieldProfile) {
    const field = fieldProfileErrors(line.fieldProfile)
    if (field.length) return `Correct the D-line’s field profile first. ${field[0]}`
  }
  return null
}

export interface DLineSheetRequest {
  branding?: ExportBrand
  /** The user's own logo (`printedLogo`), printed in place of the brand's. */
  logo?: UploadedLogo | null
  project: RoadProject
  line: CableLine
  terrain: TerrainSource
  /**
   * The result of the layout the chart shows, when one is current (`shownLayoutResult` over the
   * designer's registry), read on the D-line's own ground; absent or null checks it in the worker.
   */
  shownLayout?: (line: CableLine, ground: TerrainSource) => CableLayoutResult | null
  issue: DLineSheetInput['issue']
  stamp?: string
  caveat: string
  signal?: AbortSignal
}

/** Everything the sheet draws. Checks the shown layout in the worker when no result is current. */
export async function prepareDLineSheet(request: DLineSheetRequest): Promise<DLineSheetInput> {
  const { project, line, terrain, signal } = request
  const reason = dLineSheetUnavailable(line)
  if (reason) throw Error(reason)
  const ground = cableGroundSource(line, terrain)
  const analysis = analyzeCable(line, ground)
  if (!analysis.samples.length) throw Error('The D-line profile is unavailable.')
  let layout: CableLayoutResult | null = null
  const settings = line.supportLayout ?? DEFAULT_SUPPORT_LAYOUT
  if (line.sagModel === 'mechanics' && line.rigging) {
    layout = request.shownLayout?.(line, ground) ?? null
    const { edited, saved } = settings
    if (!layout && (edited || saved)) {
      const prepared = layoutRun(line, ground, settings)
      let shown: LayoutToAnalyse | null = null
      if (prepared.ok && edited) {
        const checked = editedLayoutToAnalyse(prepared.run, edited)
        shown = checked.ok ? checked.layout : null
      } else if (prepared.ok && saved) shown = savedLayoutToAnalyse(prepared.run, saved)
      if (prepared.ok && shown) layout = await analyzeCableLayout(prepared.run.input, shown, { signal })
    }
  }
  signal?.throwIfAborted()
  const frame = dLineFrame(line)!
  const extras = dLineExtras({
    line,
    analysis,
    terrain,
    ground,
    layout,
    grid: exportGrid(project.terrain, frame.yarder),
    riggingSets: project.riggingSets,
  })
  return {
    brandName: request.branding?.brand.profile.name,
    ...(request.logo ? { logoSlot: true } : {}),
    projectName: project.name,
    line,
    analysis,
    extras,
    limits: extras.layout && line.rigging ? layoutLimitRows(extras.layout, settings, line.rigging.minClearanceM) : null,
    terrain,
    terrainName: project.terrain.name,
    verticalReference: project.terrain.verticalReference,
    issue: request.issue,
    emptyFields: project.reportSettings?.emptyFields,
    stamp: request.stamp,
    caveat: request.caveat,
    ...(project.reportSettings?.dLineLayout ? { layout: project.reportSettings.dLineLayout } : {}),
  }
}

/** The sheet as a PDF. */
export async function dLineSheetPdf(request: DLineSheetRequest): Promise<Blob> {
  const sheet = buildDLineSheet(await prepareDLineSheet(request))
  const [{ encodeSheetImages }, { createSheetPdf, drawSheetPdf }, jspdf] = await Promise.all([
    import('@/lib/mapSheet/png'),
    import('@/lib/mapSheet/renderPdf'),
    import('jspdf'),
  ])
  const ops = await encodeSheetImages(sheet.ops)
  request.signal?.throwIfAborted()
  const pdf = createSheetPdf(jspdf, sheet.width, sheet.height)
  const fonts = configurePdfBrand(pdf, request.branding)
  drawSheetPdf(pdf, jspdf, ops, request.branding ? fonts : undefined)
  await drawPdfPrintedLogo(pdf, request.branding, request.logo, 28, 15, 175, 26)
  return pdf.output('blob')
}

/** The sheet as an SVG data URL, for the export preview. */
export async function dLineSheetPreview(request: DLineSheetRequest) {
  const sheet = buildDLineSheet(await prepareDLineSheet(request))
  const { sheetSvg } = await import('@/lib/mapSheet/renderSvg')
  let svg = sheetSvg(sheet.ops, sheet.width, sheet.height)
  if (request.branding || request.logo)
    svg = svg.replace(
      '</svg>',
      printedLogoSvg(request.branding?.brand, request.logo, 28, 15, 175, 26, 72 / 25.4) + '</svg>',
    )
  return {
    src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    width: sheet.width,
    height: sheet.height,
    /** The left column's room, and the rows the tables left out, for the layout's warnings. */
    panels: sheet.panels,
    truncated: sheet.truncated,
    /** The same sheet as a PNG at `SHEET_PNG_DPI`, with the logo, for the clipboard. */
    png: async () => {
      const [{ encodeSheetImages }, { standaloneSheetSvg }, { sheetPngBlob }, { SHEET_PNG_PIXELS_PER_POINT }] =
        await Promise.all([
          import('@/lib/mapSheet/png'),
          import('@/lib/mapSheet/renderSvg'),
          import('@/lib/mapSheet/sheetPng'),
          import('@/lib/mapSheet/sheetFormats'),
        ])
      let file = standaloneSheetSvg(await encodeSheetImages(sheet.ops), sheet.width, sheet.height)
      if (request.branding || request.logo)
        file = file.replace(
          /<\/svg>\s*$/,
          `${printedLogoSvg(request.branding?.brand, request.logo, 28, 15, 175, 26, 72 / 25.4)}</svg>\n`,
        )
      return sheetPngBlob(file, sheet.width, sheet.height, SHEET_PNG_PIXELS_PER_POINT)
    },
  }
}
