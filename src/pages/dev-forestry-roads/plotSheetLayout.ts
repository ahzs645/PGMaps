/**
 * A plan-and-profile sheet's own layout edits (`ReportChapter.layout`), over the plot book's fixed layout
 * (`plotBook.ts`): where the plan's north arrow and scale bar sit and how they are drawn, and the order and heights of
 * the plan, the profile and the mass haul down the sheet. The same `SheetLayout` the block sheet keeps
 * (`@/lib/mapSheet/sheetLayout`), with the plot book's views for panels: positions are fractions of the plan frame and
 * sizes shares of the views' run, so a layout prints the same on every sheet and paper of its chapter. With no edits
 * the sheet is drawn exactly as before. No DOM access.
 */
import type { Rect } from '@/lib/mapSheet/layout'
import {
  arrangePanels,
  clamp,
  MIN_PANEL_SHARE,
  parseSheetLayout,
  type NorthArrowBox,
  type NorthArrowStyle,
  type PanelFit,
  type ScaleBarStyle,
  type SheetLayout,
} from '@/lib/mapSheet/sheetLayout'
import { SHEET_BANDS_HEIGHT } from './plotBookProfile'

export const PLOT_PANELS = ['plan', 'profile', 'mass'] as const
export type PlotPanelId = (typeof PLOT_PANELS)[number]
/** Every view a plot book chapter lays out: a plan & profile sheet's, and a charts sheet's grade chart. */
export const SHEET_VIEWS = ['plan', 'profile', 'grade', 'mass'] as const
export type SheetViewId = (typeof SHEET_VIEWS)[number]
/** A chapter's layout (`ReportChapter.layout`); a charts chapter keeps only its charts' order and heights. */
export type PlotSheetLayout = SheetLayout<SheetViewId>
export const PLOT_PANEL_NAMES: Record<SheetViewId, string> = {
  plan: 'Plan',
  profile: 'Profile',
  grade: 'Grade',
  mass: 'Mass haul',
}

/** The plan's scale bars: the sheet's own solid bar first. */
export const PLOT_SCALE_BAR_STYLES: readonly { value: ScaleBarStyle; label: string }[] = [
  { value: 'solid', label: 'Solid bar' },
  { value: 'alternating', label: 'Alternating bar' },
  { value: 'line', label: 'Line with ticks' },
  { value: 'none', label: 'None' },
]

export const parsePlotSheetLayout = (raw: unknown): PlotSheetLayout =>
  parseSheetLayout<SheetViewId>(raw, { panels: SHEET_VIEWS, scaleStyles: PLOT_SCALE_BAR_STYLES })

/** The sheet's height in drawing units (`plotBook.ts`). */
const H = 1123
/** The sheet border's inset from the paper edge and its line weight, in drawing units. */
export const SHEET_FRAME = { x: 20, y: 16, stroke: 1.5 } as const
/** The title block's size; it sits in the border's bottom-right corner. */
export const TITLE_BLOCK = { width: 620, height: 114 } as const

/** What each view draws above and below its box: its title, and the profile's station labels and value bands. */
export function plotHeadFoot(id: PlotPanelId, bands: boolean): { head: number; foot: number } {
  if (id === 'plan') return { head: 30, foot: 0 }
  if (id === 'profile') return { head: 30, foot: 24 + (bands ? SHEET_BANDS_HEIGHT : 0) }
  return { head: 26, foot: 0 }
}

/**
 * The views' slots down the sheet as the plot book lays them out (title and labels included), for the views shown.
 * Every slot spans the plan's width, so they share one column; each view's own box keeps its own left and width.
 */
export function plotPanels(
  W: number,
  bands: boolean,
  shown: Readonly<Record<PlotPanelId, boolean>> = { plan: true, profile: true, mass: true },
): { id: PlotPanelId; rect: Rect }[] {
  const column = (y: number, h: number) => ({ x: 60, y, w: W - 120, h })
  const slots: Record<PlotPanelId, Rect> = bands
    ? { plan: column(10, 350), profile: column(380, 418), mass: column(824, 136) }
    : { plan: column(10, 410), profile: column(440, 384), mass: column(824, 136) }
  return PLOT_PANELS.filter((id) => shown[id]).map((id) => ({ id, rect: slots[id] }))
}

/** Each shown view's box (inside its title and labels), under the layout. */
export function plotBoxes(
  W: number,
  bands: boolean,
  shown: Readonly<Record<PlotPanelId, boolean>>,
  layout?: PlotSheetLayout,
): Partial<Record<PlotPanelId, { top: number; height: number }>> {
  const panels = arrangePanels<SheetViewId, { id: PlotPanelId; rect: Rect }>(
    plotPanels(W, bands, shown),
    layout?.panels,
  )
  return Object.fromEntries(
    panels.map((panel) => {
      const { head, foot } = plotHeadFoot(panel.id, bands)
      return [panel.id, { top: panel.rect.y + head, height: Math.max(20, panel.rect.h - head - foot) }]
    }),
  )
}

/** The plan frame's box on a sheet `W` wide. */
export const planFrame = (W: number, box: { top: number; height: number }): Rect => ({
  x: 60,
  y: box.top,
  w: W - 120,
  h: box.height,
})

/** The north arrow's height and width on the sheet, a needle's. */
const ARROW = { height: 48, width: 22 }

/**
 * The north arrow's box on the plan: the layout's spot (its centre), else the sheet's, near the plan's top left. The
 * arrow turns about a point 14 units under the box's centre.
 */
export function plotNorthBox(frame: Rect, layout?: PlotSheetLayout): NorthArrowBox {
  const { height, width } = ARROW
  const at = layout?.north?.at
  const cx = at ? clamp(frame.x + at[0] * frame.w, frame.x + 20, frame.x + frame.w - 20) : frame.x + 40
  const cy = at ? clamp(frame.y + at[1] * frame.h, frame.y + 26, frame.y + frame.h - 26) : frame.y + 36
  return { cx, top: cy - height / 2, bottom: cy + height / 2, width, height }
}

/** The scale bar's box on the plan (its label above the bar), at its nominal width, a quarter of the plan. */
export function plotScaleBox(frame: Rect, layout?: PlotSheetLayout, barWidth = frame.w * 0.25): Rect {
  const w = barWidth + 40,
    h = 24
  const at = layout?.scale?.at
  return at
    ? {
        x: clamp(frame.x + at[0] * frame.w, frame.x + 8, frame.x + frame.w - w),
        y: clamp(frame.y + at[1] * frame.h, frame.y + 4, frame.y + frame.h - h - 4),
        w,
        h,
      }
    : { x: frame.x + 20, y: frame.y + frame.h - 36, w, h }
}

/** A coordinate to a tenth, without a trailing zero. */
const n = (v: number) => String(Number(v.toFixed(1)))

/** The north arrow, turned `angle` degrees about its pivot, in the layout's style. */
export function plotNorthSvg(frame: Rect, angle: number, layout?: PlotSheetLayout): string {
  const style: NorthArrowStyle = layout?.north?.style ?? 'needle'
  if (style === 'none') return ''
  const box = plotNorthBox(frame, layout)
  const pivot = `translate(${n(box.cx)} ${n(box.top + box.height / 2 + 14)}) rotate(${angle.toFixed(1)})`
  const glyph =
    style === 'arrow'
      ? '<path d="M0,-24 L10,-8 L3,-8 L3,9 L-3,9 L-3,-8 L-10,-8 Z" fill="#111827"/><text y="-28" font-size="12" text-anchor="middle">N</text>'
      : style === 'compass'
        ? '<path d="M0,-18 L4,-4 L18,0 L4,4 L0,18 L-4,4 L-18,0 L-4,-4 Z" fill="#111827"/><path d="M0,-18 L4,-4 L0,0 Z" fill="#fff"/><text y="-22" font-size="12" text-anchor="middle">N</text>'
        : '<path d="M0,-22 L7,8 L0,3 L-7,8 Z" fill="#111827"/><text y="-26" font-size="12" text-anchor="middle">N</text>'
  return `<g transform="${pivot}" data-role="north-arrow">${glyph}</g>`
}

/** The plan's scale bar, `bar` metres drawn `width` units long, in the layout's style. */
export function plotScaleSvg(frame: Rect, bar: number, width: number, layout?: PlotSheetLayout): string {
  const style: ScaleBarStyle = layout?.scale?.style ?? 'solid'
  if (style === 'none') return ''
  const box = plotScaleBox(frame, layout, width)
  const x = box.x,
    y = box.y + 16
  const w = width.toFixed(1)
  const label = (at: number, text: string, anchor = 'start') =>
    `<text x="${at.toFixed(1)}" y="${y - 4}" font-size="11"${anchor === 'start' ? '' : ` text-anchor="${anchor}"`}>${text}</text>`
  if (style === 'alternating') {
    const quarter = width / 4
    const cells = [0, 1, 2, 3]
      .map(
        (i) =>
          `<rect x="${(x + i * quarter).toFixed(1)}" y="${y}" width="${quarter.toFixed(1)}" height="6" fill="${i % 2 ? '#fff' : '#111827'}" stroke="#111827" stroke-width="0.6"/>`,
      )
      .join('')
    return `<g data-role="scale-bar">${cells}${label(x, '0', 'middle')}${label(x + width, `${bar} m`, 'middle')}</g>`
  }
  if (style === 'line')
    return `<g data-role="scale-bar"><path d="M${x},${y + 6} H${(x + width).toFixed(1)} M${x},${y + 6} V${y} M${(x + width / 2).toFixed(1)},${y + 6} V${y + 2} M${(x + width).toFixed(1)},${y + 6} V${y}" fill="none" stroke="#111827" stroke-width="1.2"/>${label(x, '0', 'middle')}${label(x + width, `${bar} m`, 'middle')}</g>`
  return `<g transform="translate(${x} ${y})" data-role="scale-bar"><rect width="${w}" height="6" fill="#111827"/><text y="-4" font-size="11">${bar} m</text></g>`
}

/** How tall each view's box must be on one sheet to draw all of it; 0 where it scales to fit whatever it is given. */
export type PlotNeeds = Partial<Record<PlotPanelId, number>>

/** The least a view's box keeps, so its axes and labels still read. */
const LEAST_BOX = 40

/**
 * The views' room on a chapter's sheets: each view's share of the run and the share the tallest of its sheets needs.
 * A plan or profile drawn at a fixed scale taller than its box is cut at the frame: it is hidden in part.
 */
export function plotPanelFit(
  W: number,
  bands: boolean,
  shown: Readonly<Record<PlotPanelId, boolean>>,
  layout: PlotSheetLayout | undefined,
  needs: readonly PlotNeeds[],
): PanelFit<SheetViewId>[] {
  return viewFit(plotPanels(W, bands, shown), layout, needs, (id) => {
    const { head, foot } = plotHeadFoot(id as PlotPanelId, bands)
    return head + foot
  })
}

/**
 * The views' room down a sheet, from their slots as the sheet lays them out (`own`): each view's share of the run and
 * the share the neediest sheet needs, its box's need (at least `LEAST_BOX`) and what it draws around the box (`around`).
 */
export function viewFit<Id extends SheetViewId>(
  own: readonly { id: Id; rect: Rect }[],
  layout: PlotSheetLayout | undefined,
  needs: readonly Partial<Record<Id, number>>[],
  around: (id: Id) => number = () => 0,
): PanelFit<SheetViewId>[] {
  const arranged = arrangePanels<SheetViewId, { id: Id; rect: Rect }>(own, layout?.panels)
  const run = own.reduce((sum, panel) => sum + panel.rect.h, 0)
  return arranged.map((panel) => {
    const box = Math.max(LEAST_BOX, ...needs.map((need) => need[panel.id] ?? 0))
    const needed = (around(panel.id) + box) / run
    const share = panel.rect.h / run
    return {
      id: panel.id,
      name: PLOT_PANEL_NAMES[panel.id],
      share,
      needed,
      // Within a unit of its box is drawn whole: the clip is at the frame's line.
      hidden: share * run + 1 < needed * run,
      // More than the whole run less what the other views keep at their least.
      ...(needed > 1 - MIN_PANEL_SHARE * (arranged.length - 1) ? { cannot: true } : {}),
    }
  })
}

/** The sheet's height, for the editor's drawing. */
export const PLOT_SHEET_HEIGHT = H

/** How many cross-sections a sheet holds: `columns` across and `rows` down. */
export interface SectionGrid {
  columns: number
  rows: number
}
export const DEFAULT_SECTION_GRID: SectionGrid = { columns: 4, rows: 3 }
export const SECTION_GRID_LIMITS = { columns: 6, rows: 4 } as const

/** Reads a chapter's section grid back; anything out of range keeps the default's value. */
export function parseSectionGrid(raw: unknown): SectionGrid | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const r = raw as Record<string, unknown>
  const whole = (v: unknown, max: number, fallback: number) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max ? v : fallback
  const grid = {
    columns: whole(r.columns, SECTION_GRID_LIMITS.columns, DEFAULT_SECTION_GRID.columns),
    rows: whole(r.rows, SECTION_GRID_LIMITS.rows, DEFAULT_SECTION_GRID.rows),
  }
  return grid.columns === DEFAULT_SECTION_GRID.columns && grid.rows === DEFAULT_SECTION_GRID.rows ? undefined : grid
}

/** The room the sections' cells share on a sheet `W` wide, and what a cell keeps for its title and figures. */
export const sectionCells = (W: number, grid: SectionGrid) => ({
  cellW: (W - 120) / grid.columns,
  cellH: (H - 200) / grid.rows,
})
/** What a cell draws around a section: the clip is 16 units narrower than the cell and 58 shorter. */
export const SECTION_CELL_MARGIN = { w: 16, h: 58 } as const

/**
 * The grid with the most sections a sheet in which a section `width` × `height` units (at its fixed scale) is drawn
 * whole, or null when not even one to a sheet holds it.
 */
export function sectionGridFor(W: number, width: number, height: number): SectionGrid | null {
  const columns = Math.min(SECTION_GRID_LIMITS.columns, Math.floor((W - 120) / (width + SECTION_CELL_MARGIN.w)))
  const rows = Math.min(SECTION_GRID_LIMITS.rows, Math.floor((H - 200) / (height + SECTION_CELL_MARGIN.h)))
  return columns >= 1 && rows >= 1 ? { columns, rows } : null
}

/** What a chapter's sheets leave out (`plotBook`), for the layout's warnings and the preview's caption. */
/** What a chapter of views down the sheet leaves out: a view cut at its frame, a chart too short to read. */
export interface ViewsFit<Kind extends 'plan-profile' | 'charts'> {
  kind: Kind
  chapter: string
  title: string
  panels: PanelFit<SheetViewId>[]
  /** Legend entries the widest sheet's one-row legend leaves out. */
  legendLeftOut: number
}

/** What a chapter's sheets leave out (`plotBook`), for the layout's warnings and the preview's caption. */
export type PlotBookFit =
  | ViewsFit<'plan-profile'>
  | ViewsFit<'charts'>
  | {
      kind: 'sections'
      chapter: string
      title: string
      /** Sections cut at their cell's edge, of `total`. */
      cut: number
      total: number
      grid: SectionGrid
      /** The grid that draws every section whole, or null when none does. */
      room: SectionGrid | null
    }

/** One sentence a chapter that leaves something out, or null when every sheet prints all of itself. */
export function plotBookFitNotice(fits: readonly PlotBookFit[] | null | undefined): string | null {
  const lines: string[] = []
  for (const fit of fits ?? []) {
    if (fit.kind === 'plan-profile' || fit.kind === 'charts') {
      const hidden = fit.panels.filter((panel) => panel.hidden)
      const short = fit.kind === 'charts' ? 'too short for its axis to read' : 'cut at the frame'
      const shorts = fit.kind === 'charts' ? 'too short for their axes to read' : 'cut at the frame'
      const names = (panels: typeof hidden) => panels.map((panel) => panel.name.toLowerCase()).join(' and the ')
      const cannot = hidden.filter((panel) => panel.cannot)
      if (cannot.length)
        lines.push(
          `${fit.title}: not even the whole sheet holds the ${names(cannot)} at this scale; choose a larger 1:N or automatic.`,
        )
      else if (hidden.length)
        lines.push(
          `${fit.title}: the ${names(hidden)} ${hidden.length === 1 ? `is ${short}` : `are ${shorts}`}; make room under Layout.`,
        )
      if (fit.legendLeftOut)
        lines.push(
          `${fit.title}: the legend leaves out ${fit.legendLeftOut} ${fit.legendLeftOut === 1 ? 'entry' : 'entries'} for lack of width.`,
        )
    } else if (fit.cut)
      lines.push(
        `${fit.title}: ${fit.cut} of ${fit.total} sections are cut at their cell's edge; put fewer on a sheet under Layout.`,
      )
  }
  return lines.length ? lines.join(' ') : null
}
