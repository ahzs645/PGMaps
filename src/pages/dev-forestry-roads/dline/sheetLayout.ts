/**
 * The D-line sheet's own layout edits (`RoadReportSettings.dLineLayout`), over its fixed layout (`sheet.ts`): where the
 * plan strip's north arrow and scale bar sit and how they are drawn, and the order and heights of the profile, the
 * plan strip and the assumptions down the left column. The same `SheetLayout` the block sheet and the plot book keep
 * (`@/lib/mapSheet/sheetLayout`); with no edits the sheet is drawn exactly as before. Points, as the sheet. No DOM.
 */
import { paperSize, type PaperId, type Rect } from '@/lib/mapSheet/layout'
import {
  arrangePanels,
  clamp,
  MIN_PANEL_SHARE,
  parseSheetLayout,
  type NorthArrowBox,
  type PanelFit,
  type ScaleBarStyle,
  type SheetLayout,
} from '@/lib/mapSheet/sheetLayout'

export const DLINE_PANELS = ['profile', 'plan', 'assumptions'] as const
export type DLinePanelId = (typeof DLINE_PANELS)[number]
export type DLineSheetLayout = SheetLayout<DLinePanelId>
export const DLINE_PANEL_NAMES: Record<DLinePanelId, string> = {
  profile: 'Profile',
  plan: 'Plan strip',
  assumptions: 'Assumptions',
}

/** The plan strip's scale bars: its own solid bar first. */
export const DLINE_SCALE_BAR_STYLES: readonly { value: ScaleBarStyle; label: string }[] = [
  { value: 'solid', label: 'Solid bar' },
  { value: 'alternating', label: 'Alternating bar' },
  { value: 'line', label: 'Line with ticks' },
  { value: 'none', label: 'Ratio only' },
]

export const parseDLineSheetLayout = (raw: unknown): DLineSheetLayout =>
  parseSheetLayout<DLinePanelId>(raw, { panels: DLINE_PANELS, scaleStyles: DLINE_SCALE_BAR_STYLES })

/** The sheet's margin, header and the assumptions' own height, in points. */
export const DLINE_MARGIN = 28
const HEADER = 52
export const ASSUMPTIONS_HEIGHT = 92

/** The sheet's size, its columns and the left column's panels as the sheet lays them out. */
export function dLineColumns(paper: PaperId = 'tabloid') {
  const { width, height } = paperSize(paper, 'landscape')
  const m = DLINE_MARGIN
  const right = Math.min(400, width * 0.33)
  const leftW = width - 2 * m - right - 14
  const top = m + HEADER
  const avail = height - m - top - ASSUMPTIONS_HEIGHT - 16
  const panels: { id: DLinePanelId; rect: Rect }[] = [
    { id: 'profile', rect: { x: m, y: top, w: leftW, h: avail * 0.58 } },
    { id: 'plan', rect: { x: m, y: top + avail * 0.58 + 8, w: leftW, h: avail * 0.42 - 8 } },
    { id: 'assumptions', rect: { x: m, y: height - m - ASSUMPTIONS_HEIGHT, w: leftW, h: ASSUMPTIONS_HEIGHT } },
  ]
  return { width, height, m, right, leftW, top, panels }
}

/** The left column's panels under the layout. */
export const dLinePanels = (paper: PaperId | undefined, layout?: DLineSheetLayout) =>
  arrangePanels<DLinePanelId, { id: DLinePanelId; rect: Rect }>(dLineColumns(paper).panels, layout?.panels)

/** The plan strip's map, inside its title and its scale line. */
export const dLinePlanInner = (box: Rect): Rect => ({ x: box.x + 6, y: box.y + 16, w: box.w - 12, h: box.h - 34 })

/** The north arrow's box on the strip: the layout's spot (its centre), else the strip's top right. */
export function dLineNorthBox(inner: Rect, layout?: DLineSheetLayout): NorthArrowBox {
  const height = 22,
    width = 10
  const at = layout?.north?.at
  const cx = at ? clamp(inner.x + at[0] * inner.w, inner.x + 8, inner.x + inner.w - 8) : inner.x + inner.w - 12
  const top = at ? clamp(inner.y + at[1] * inner.h, inner.y + 11, inner.y + inner.h - 11) - height / 2 : inner.y + 6
  return { cx, top, bottom: top + height, width, height }
}

/** The scale bar's box on the strip when the layout puts it there, its label above the bar; else null. */
export function dLineScaleBox(inner: Rect, layout?: DLineSheetLayout, barPt = inner.w * 0.25): Rect | null {
  const at = layout?.scale?.at
  if (!at || layout?.scale?.style === 'none') return null
  const w = barPt + 12,
    h = 16
  return {
    x: clamp(inner.x + at[0] * inner.w, inner.x, inner.x + inner.w - w),
    y: clamp(inner.y + at[1] * inner.h, inner.y, inner.y + inner.h - h),
    w,
    h,
  }
}

/** The least height a panel's box keeps: the profile's axes and the strip's map still read. */
const LEAST: Record<DLinePanelId, number> = { profile: 120, plan: 80, assumptions: 20 }

/**
 * The left column's room: each panel's share and the share its contents need. The assumptions need a line for each
 * of theirs (`assumptionLines`); fewer print and the rest are left out.
 */
export function dLinePanelFit(
  paper: PaperId | undefined,
  layout: DLineSheetLayout | undefined,
  assumptionLines: number,
): PanelFit<DLinePanelId>[] {
  const own = dLineColumns(paper).panels
  const run = own.reduce((sum, panel) => sum + panel.rect.h, 0)
  const arranged = dLinePanels(paper, layout)
  return arranged.map((panel) => {
    const need = panel.id === 'assumptions' ? assumptionsNeed(assumptionLines) : LEAST[panel.id]
    const share = panel.rect.h / run
    const needed = need / run
    return {
      id: panel.id,
      name: DLINE_PANEL_NAMES[panel.id],
      share,
      needed,
      hidden: panel.rect.h + 0.5 < need,
      ...(needed > 1 - MIN_PANEL_SHARE * (arranged.length - 1) ? { cannot: true } : {}),
    }
  })
}

/** The assumptions' title and their lines, 8 points each. */
export const assumptionsNeed = (lines: number) => 12 + lines * 8
/** How many assumption lines a box `height` tall prints. */
export const assumptionsRoom = (height: number) => Math.max(0, Math.floor((height - 12) / 8))
