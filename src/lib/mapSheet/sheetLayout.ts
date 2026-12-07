/**
 * A printed sheet's own layout edits, laid over its template: where the north arrow and the scale bar sit and how they
 * are drawn, and the order and sizes of the panels beside or under the map. Every edit is optional; with none the
 * sheet is its template's. Positions are fractions of the map frame and sizes shares of the panels' run, so a layout
 * prints the same on any paper of its sheet. No DOM or network access.
 */
import type { PanelId, Rect } from './layout'

export const NORTH_ARROW_STYLES = [
  { value: 'needle', label: 'Needle' },
  { value: 'arrow', label: 'Arrow' },
  { value: 'compass', label: 'Compass star' },
  { value: 'none', label: 'None' },
] as const
export type NorthArrowStyle = (typeof NORTH_ARROW_STYLES)[number]['value']

export const SCALE_BAR_STYLES = [
  { value: 'alternating', label: 'Alternating bar' },
  { value: 'line', label: 'Line with ticks' },
  { value: 'none', label: 'Ratio only' },
] as const
export type ScaleBarStyle = (typeof SCALE_BAR_STYLES)[number]['value']

/** A point as fractions of the map frame, from its top-left corner. */
export type FramePoint = [number, number]

export interface SheetLayout {
  /** `at`: the arrow's centre; absent keeps the sheet's spot, bottom left in the map. */
  north?: { at?: FramePoint; style?: NorthArrowStyle }
  /** `at`: the bar's top-left corner on the map; absent keeps it in the sheet's footer. */
  scale?: { at?: FramePoint; style?: ScaleBarStyle }
  /** The panels' order along the column or row they share, and each one's share of its length. */
  panels?: { order?: PanelId[]; sizes?: Partial<Record<PanelId, number>> }
}

/** The smallest share of the panels' run a panel keeps, so none can be dragged away. */
export const MIN_PANEL_SHARE = 0.05

const PANELS: readonly PanelId[] = [
  'blockInfo',
  'source',
  'legend',
  'roadTable',
  'footer',
  'comments',
  'notes',
  'branding',
  'locator',
]

const fraction = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null)
function point(raw: unknown): FramePoint | undefined {
  if (!Array.isArray(raw) || raw.length !== 2) return undefined
  const [x, y] = raw.map(fraction)
  return x === null || y === null ? undefined : [x, y]
}
const oneOf = <T extends string>(choices: readonly { value: T }[], raw: unknown): T | undefined =>
  choices.find((choice) => choice.value === raw)?.value

/** Reads a layout back from storage or a setup file; anything unknown is left out. */
export function parseSheetLayout(raw: unknown): SheetLayout {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const r = raw as Record<string, Record<string, unknown> | undefined>
  const layout: SheetLayout = {}
  const north = { at: point(r.north?.at), style: oneOf(NORTH_ARROW_STYLES, r.north?.style) }
  if (north.at || north.style)
    layout.north = { ...(north.at ? { at: north.at } : {}), ...(north.style ? { style: north.style } : {}) }
  const scale = { at: point(r.scale?.at), style: oneOf(SCALE_BAR_STYLES, r.scale?.style) }
  if (scale.at || scale.style)
    layout.scale = { ...(scale.at ? { at: scale.at } : {}), ...(scale.style ? { style: scale.style } : {}) }
  const panels = r.panels
  if (panels && typeof panels === 'object') {
    const order = Array.isArray(panels.order)
      ? [...new Set(panels.order.filter((id): id is PanelId => PANELS.includes(id as PanelId)))]
      : []
    const sizes: Partial<Record<PanelId, number>> = {}
    if (panels.sizes && typeof panels.sizes === 'object')
      for (const [id, value] of Object.entries(panels.sizes as Record<string, unknown>))
        if (PANELS.includes(id as PanelId) && typeof value === 'number' && value > 0 && value <= 1)
          sizes[id as PanelId] = value
    if (order.length || Object.keys(sizes).length)
      layout.panels = { ...(order.length ? { order } : {}), ...(Object.keys(sizes).length ? { sizes } : {}) }
  }
  return layout
}

export const isDefaultLayout = (layout: SheetLayout | undefined) =>
  !layout || (!layout.north && !layout.scale && !layout.panels)

/** The axis a template's panels run along: a column (one x range) or a row (one y range); null when neither. */
export function panelAxis(panels: readonly { rect: Rect }[]): 'column' | 'row' | null {
  if (panels.length < 2) return null
  const near = (a: number, b: number, span: number) => Math.abs(a - b) <= span * 0.01
  const [first] = panels
  const span = Math.max(...panels.map((p) => Math.max(p.rect.x + p.rect.w, p.rect.y + p.rect.h)))
  if (panels.every((p) => near(p.rect.x, first.rect.x, span) && near(p.rect.w, first.rect.w, span))) return 'column'
  if (panels.every((p) => near(p.rect.y, first.rect.y, span) && near(p.rect.h, first.rect.h, span))) return 'row'
  return null
}

/** Each panel's share of the panels' run as the template sets it. */
export function templateShares(panels: readonly { id: PanelId; rect: Rect }[]): Record<string, number> {
  const axis = panelAxis(panels)
  const length = (r: Rect) => (axis === 'row' ? r.w : r.h)
  const total = panels.reduce((sum, p) => sum + length(p.rect), 0)
  return Object.fromEntries(panels.map((p) => [p.id, total > 0 ? length(p.rect) / total : 1 / panels.length]))
}

/** The panels' ids in the layout's order: its own first, then any it does not name, in the template's order. */
export function panelOrder(panels: readonly { id: PanelId; rect: Rect }[], layout?: SheetLayout['panels']): PanelId[] {
  const axis = panelAxis(panels)
  const start = (r: Rect) => (axis === 'row' ? r.x : r.y)
  const ids = [...panels].sort((a, b) => start(a.rect) - start(b.rect)).map((p) => p.id)
  const named = (layout?.order ?? []).filter((id) => ids.includes(id))
  return [...named, ...ids.filter((id) => !named.includes(id))]
}

/** Each panel's share under the layout: its own size, else the template's, never below `MIN_PANEL_SHARE`, summing to 1. */
export function panelShares(
  panels: readonly { id: PanelId; rect: Rect }[],
  layout?: SheetLayout['panels'],
): Record<string, number> {
  const base = templateShares(panels)
  const raw = Object.fromEntries(
    panels.map((p) => [p.id, Math.max(MIN_PANEL_SHARE, layout?.sizes?.[p.id] ?? base[p.id])]),
  )
  const sum = Object.values(raw).reduce((a, b) => a + b, 0)
  return Object.fromEntries(Object.entries(raw).map(([id, v]) => [id, v / sum]))
}

/**
 * The panels re-laid along their column or row in the layout's order and shares, the gaps between them kept where
 * they were; the run starts and ends where the template's does. Panels on neither one column nor one row stay put.
 */
export function arrangePanels<P extends { id: PanelId; rect: Rect }>(
  panels: readonly P[],
  layout?: SheetLayout['panels'],
): P[] {
  const axis = panelAxis(panels)
  if (!axis || !layout || (!layout.order?.length && !layout.sizes)) return [...panels]
  const start = (r: Rect) => (axis === 'row' ? r.x : r.y)
  const length = (r: Rect) => (axis === 'row' ? r.w : r.h)
  const slots = [...panels].sort((a, b) => start(a.rect) - start(b.rect))
  const gaps = slots.slice(1).map((p, i) => start(p.rect) - (start(slots[i].rect) + length(slots[i].rect)))
  const total = slots.reduce((sum, p) => sum + length(p.rect), 0)
  const shares = panelShares(panels, layout)
  let at = start(slots[0].rect)
  return panelOrder(panels, layout).map((id, i) => {
    const panel = panels.find((p) => p.id === id)!
    const size = shares[id] * total
    const rect: Rect = axis === 'row' ? { ...panel.rect, x: at, w: size } : { ...panel.rect, y: at, h: size }
    at += size + (gaps[i] ?? 0)
    return { ...panel, rect }
  })
}

/**
 * The layout with the boundary after the `index`-th panel (in layout order) moved by `delta`, a share of the run:
 * the panel before it grows and the one after shrinks, neither below `MIN_PANEL_SHARE`.
 */
export function movePanelBoundary(
  panels: readonly { id: PanelId; rect: Rect }[],
  layout: SheetLayout['panels'] | undefined,
  index: number,
  delta: number,
): SheetLayout['panels'] {
  const order = panelOrder(panels, layout)
  const shares = panelShares(panels, layout)
  const [a, b] = [order[index], order[index + 1]]
  if (!a || !b) return layout
  const pair = shares[a] + shares[b]
  const next = Math.min(pair - MIN_PANEL_SHARE, Math.max(MIN_PANEL_SHARE, shares[a] + delta))
  return { ...layout, order, sizes: { ...(shares as Record<PanelId, number>), [a]: next, [b]: pair - next } }
}

/** The layout with `id` moved `step` places along the run (−1 earlier, +1 later). */
export function movePanel(
  panels: readonly { id: PanelId; rect: Rect }[],
  layout: SheetLayout['panels'] | undefined,
  id: PanelId,
  step: -1 | 1,
): SheetLayout['panels'] {
  const order = panelOrder(panels, layout)
  const from = order.indexOf(id),
    to = from + step
  if (from < 0 || to < 0 || to >= order.length) return layout
  const next = [...order]
  ;[next[from], next[to]] = [next[to], next[from]]
  return { ...layout, order: next }
}

/** The north arrow's box on the sheet: its centre line, top and bottom, and width. */
export interface NorthArrowBox {
  cx: number
  top: number
  bottom: number
  width: number
  height: number
}

/** Where the north arrow is drawn: the layout's spot, else bottom left inside the map. `arrowPt` is the sheet's size. */
export function northArrowBox(frame: Rect, k: number, arrowPt: number, layout?: SheetLayout): NorthArrowBox {
  const height = Math.min(arrowPt * k, frame.h * 0.14)
  const style = layout?.north?.style ?? 'needle'
  const width = height * (style === 'compass' ? 0.62 : style === 'arrow' ? 0.42 : 0.32)
  const at = layout?.north?.at
  if (at) {
    const cx = clamp(frame.x + at[0] * frame.w, frame.x + width / 2, frame.x + frame.w - width / 2)
    const cy = clamp(frame.y + at[1] * frame.h, frame.y + height / 2, frame.y + frame.h - height / 2)
    return { cx, top: cy - height / 2, bottom: cy + height / 2, width, height }
  }
  const cx = frame.x + Math.max(24 * k, frame.w * 0.035),
    bottom = frame.y + frame.h - 14 * k
  return { cx, top: bottom - height, bottom, width, height }
}

/** The widest a scale bar on the map runs, points at tabloid size. */
export const MAP_SCALE_BAR_PT = 150

/** A scale bar box on the map: its top-left corner and size, or null when the bar is in the footer. */
export function mapScaleBarBox(frame: Rect, k: number, layout?: SheetLayout): Rect | null {
  const at = layout?.scale?.at
  if (!at || layout?.scale?.style === 'none') return null
  const w = (MAP_SCALE_BAR_PT + 44) * k,
    h = 24 * k
  return {
    x: clamp(frame.x + at[0] * frame.w, frame.x, frame.x + frame.w - w),
    y: clamp(frame.y + at[1] * frame.h, frame.y, frame.y + frame.h - h),
    w,
    h,
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))
