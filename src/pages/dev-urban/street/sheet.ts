import { fitSheetDrawing, paperSizeMm, type PaperFormat } from '@pgmaps/geo-toolkit/export'
import { layoutStreetBands } from '@pgmaps/geo-toolkit/planning'
import { projectStreet, sectionFrame } from './projection'
import { distance, networks, zones, type StreetProfile } from './profile'
import type { Piece } from './model'

export type PrintableView = 'plan' | 'section'
export type Orientation = 'portrait' | 'landscape'
export const papers: PaperFormat[] = ['A4', 'A3', 'A2', 'Letter', 'Tabloid', 'Legal']
export const denominators = [50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000, 2500, 5000]

export function streetDrawing(view: PrintableView, profile: StreetProfile, model: Piece[]) {
  if (view === 'section') {
    const { xMin, top, span, height } = sectionFrame(profile)
    return { view, xMin, yMin: top, widthM: span, heightM: height }
  }
  const projected = projectStreet(model, profile, view, 0, null)
  const [xMin, yMin, widthM, heightM] = projected.viewBox.split(' ').map(Number)
  return { view, xMin, yMin, widthM, heightM, projected }
}

/** Use a complete, unzoomed view. Only the available paper frame varies with the legend. */
export function streetSheet(
  profile: StreetProfile,
  drawing: ReturnType<typeof streetDrawing>,
  format: PaperFormat,
  orientation: Orientation,
) {
  const page = paperSizeMm(format, orientation)
  const { widthMm: width, heightMm: height } = page
  const labels = [
    ...profile.bands.map(({ kind, width }, i) => ({
      color: zones[kind].color,
      label: `${i + 1} · ${zones[kind].label} · ${distance(width)}`,
    })),
    ...Array.from(new Set(profile.utilities.map((u) => u.kind)), (kind) => ({
      color: networks[kind].color,
      label: networks[kind].label,
    })),
  ]
  const columns = Math.min(6, Math.floor((width - 28) / 55))
  const legendY = height - 24 - 6 * Math.ceil(labels.length / columns)
  const gutter = drawing.view === 'plan' ? 9 : 0
  const frame = { widthMm: width - 28 - gutter, heightMm: legendY - 40 - gutter }
  const scales = denominators.map((denominator) => {
    const fit = fitSheetDrawing(drawing, frame, denominator)
    return { ...fit, denominator, x: 14 + fit.leftMm, y: 35 + fit.topMm }
  })
  return { page, labels, columns, legendY, scales, used: layoutStreetBands(profile.bands).width }
}
