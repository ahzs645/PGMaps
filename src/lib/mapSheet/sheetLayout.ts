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

export type ScaleBarStyle = 'alternating' | 'line' | 'solid' | 'none'
/** The block sheet's scale bars; `none` leaves the ratio in its footer. */
export const SCALE_BAR_STYLES: readonly { value: ScaleBarStyle; label: string }[] = [
  { value: 'alternating', label: 'Alternating bar' },
  { value: 'line', label: 'Line with ticks' },
  { value: 'none', label: 'Ratio only' },
]

/** A point as fractions of the map frame, from its top-left corner. */
export type FramePoint = [number, number]

export interface SheetLayout<Id extends string = PanelId> {
  /** `at`: the arrow's centre; absent keeps the sheet's spot, bottom left in the map. */
  north?: { at?: FramePoint; style?: NorthArrowStyle }
  /** `at`: the bar's top-left corner on the map; absent keeps it in the sheet's footer. */
  scale?: { at?: FramePoint; style?: ScaleBarStyle }
  /**
   * The panels' order along the column or row they share, and each one's share of its length. `fit`: a panel whose
   * contents need more room than its share takes it from panels with room to spare (`fitPanelShares`).
   */
  panels?: { order?: Id[]; sizes?: Partial<Record<Id, number>>; fit?: boolean }
}

/** What a panel is called where its template gives it no title. */
export const PANEL_NAMES: Record<PanelId, string> = {
  blockInfo: 'Block Information',
  source: 'Source line',
  legend: 'Legend',
  roadTable: 'Road Information',
  footer: 'Scale, date and logo',
  comments: 'Block Access Comments',
  notes: 'Notes',
  branding: 'Branding',
  locator: 'Project Location',
}

/** A panel's room on a composed sheet: its share of the run, the share its contents need, and whether it hides some. */
export interface PanelFit<Id extends string = PanelId> {
  id: Id
  name: string
  share: number
  needed: number
  /** Shorter than its contents need: part of them is not printed. */
  hidden: boolean
  /** Even the whole run would not hold them. */
  cannot?: boolean
}

/**
 * Shares in which every panel has at least the room its contents need (`needed`), taken from panels with room to
 * spare, in proportion to what each spares. When the panels together need more than the run, each keeps its need
 * scaled down alike. Shares sum to 1.
 */
export function fitPanelShares(
  shares: Readonly<Record<string, number>>,
  needed: Readonly<Record<string, number>>,
): Record<string, number> {
  const ids = Object.keys(shares)
  const need = (id: string) => Math.max(MIN_PANEL_SHARE, needed[id] ?? 0)
  const short = ids.filter((id) => need(id) > shares[id])
  if (!short.length) return { ...shares }
  const deficit = short.reduce((sum, id) => sum + need(id) - shares[id], 0)
  const spare = Object.fromEntries(ids.map((id) => [id, short.includes(id) ? 0 : Math.max(0, shares[id] - need(id))]))
  const total = Object.values(spare).reduce((a, b) => a + b, 0)
  const take = Math.min(1, total > 0 ? deficit / total : 0)
  const next = Object.fromEntries(ids.map((id) => [id, short.includes(id) ? need(id) : shares[id] - spare[id] * take]))
  const sum = Object.values(next).reduce((a, b) => a + b, 0)
  return Object.fromEntries(ids.map((id) => [id, next[id] / sum]))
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

/**
 * Reads a layout back from storage or a setup file; anything unknown is left out. A sheet other than the block sheet
 * names its own panels and scale bars.
 */
export function parseSheetLayout<Id extends string = PanelId>(
  raw: unknown,
  sheet: { panels: readonly Id[]; scaleStyles?: readonly { value: ScaleBarStyle }[] } = {
    panels: PANELS as unknown as readonly Id[],
  },
): SheetLayout<Id> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const ids = sheet.panels
  const r = raw as Record<string, Record<string, unknown> | undefined>
  const layout: SheetLayout<Id> = {}
  const north = { at: point(r.north?.at), style: oneOf(NORTH_ARROW_STYLES, r.north?.style) }
  if (north.at || north.style)
    layout.north = { ...(north.at ? { at: north.at } : {}), ...(north.style ? { style: north.style } : {}) }
  const scale = { at: point(r.scale?.at), style: oneOf(sheet.scaleStyles ?? SCALE_BAR_STYLES, r.scale?.style) }
  if (scale.at || scale.style)
    layout.scale = { ...(scale.at ? { at: scale.at } : {}), ...(scale.style ? { style: scale.style } : {}) }
  const panels = r.panels
  if (panels && typeof panels === 'object') {
    const order = Array.isArray(panels.order)
      ? [...new Set(panels.order.filter((id): id is Id => ids.includes(id as Id)))]
      : []
    const sizes: Partial<Record<Id, number>> = {}
    if (panels.sizes && typeof panels.sizes === 'object')
      for (const [id, value] of Object.entries(panels.sizes as Record<string, unknown>))
        if (ids.includes(id as Id) && typeof value === 'number' && value > 0 && value <= 1) sizes[id as Id] = value
    const fit = panels.fit === true
    if (order.length || Object.keys(sizes).length || fit)
      layout.panels = {
        ...(order.length ? { order } : {}),
        ...(Object.keys(sizes).length ? { sizes } : {}),
        ...(fit ? { fit } : {}),
      }
  }
  return layout
}

export const isDefaultLayout = (layout: SheetLayout<string> | undefined) =>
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
export function templateShares(panels: readonly { id: string; rect: Rect }[]): Record<string, number> {
  const axis = panelAxis(panels)
  const length = (r: Rect) => (axis === 'row' ? r.w : r.h)
  const total = panels.reduce((sum, p) => sum + length(p.rect), 0)
  return Object.fromEntries(panels.map((p) => [p.id, total > 0 ? length(p.rect) / total : 1 / panels.length]))
}

/** The panels' ids in the layout's order: its own first, then any it does not name, in the template's order. */
export function panelOrder<Id extends string>(
  panels: readonly { id: Id; rect: Rect }[],
  layout?: SheetLayout<Id>['panels'],
): Id[] {
  const axis = panelAxis(panels)
  const start = (r: Rect) => (axis === 'row' ? r.x : r.y)
  const ids = [...panels].sort((a, b) => start(a.rect) - start(b.rect)).map((p) => p.id)
  const named = (layout?.order ?? []).filter((id) => ids.includes(id))
  return [...named, ...ids.filter((id) => !named.includes(id))]
}

/** Each panel's share under the layout: its own size, else the template's, never below `MIN_PANEL_SHARE`, summing to 1. */
export function panelShares<Id extends string>(
  panels: readonly { id: Id; rect: Rect }[],
  layout?: SheetLayout<Id>['panels'],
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
export function arrangePanels<Id extends string, P extends { id: Id; rect: Rect }>(
  panels: readonly P[],
  layout?: SheetLayout<Id>['panels'],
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
export function movePanelBoundary<Id extends string>(
  panels: readonly { id: Id; rect: Rect }[],
  layout: SheetLayout<Id>['panels'] | undefined,
  index: number,
  delta: number,
): SheetLayout<Id>['panels'] {
  const order = panelOrder(panels, layout)
  const shares = panelShares(panels, layout)
  const [a, b] = [order[index], order[index + 1]]
  if (!a || !b) return layout
  const pair = shares[a] + shares[b]
  const next = Math.min(pair - MIN_PANEL_SHARE, Math.max(MIN_PANEL_SHARE, shares[a] + delta))
  return { ...layout, order, sizes: { ...(shares as Record<Id, number>), [a]: next, [b]: pair - next } }
}

/** The layout with `id` moved `step` places along the run (−1 earlier, +1 later). */
export function movePanel<Id extends string>(
  panels: readonly { id: Id; rect: Rect }[],
  layout: SheetLayout<Id>['panels'] | undefined,
  id: Id,
  step: -1 | 1,
): SheetLayout<Id>['panels'] {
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
export function northArrowBox(frame: Rect, k: number, arrowPt: number, layout?: SheetLayout<string>): NorthArrowBox {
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
export function mapScaleBarBox(frame: Rect, k: number, layout?: SheetLayout<string>): Rect | null {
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

export const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))

/** A sentence naming the panels that hide part of their contents, or null when none does. */
export function hiddenPanelsNotice(fit: readonly PanelFit<string>[] | null | undefined): string | null {
  const hidden = (fit ?? []).filter((panel) => panel.hidden)
  if (!hidden.length) return null
  const names = hidden.map((panel) => panel.name)
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]
  return `${list} ${hidden.length === 1 ? 'is' : 'are'} too small to print everything: make room under Layout.`
}
