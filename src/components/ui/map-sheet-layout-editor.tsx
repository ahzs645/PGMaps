import { useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CheckboxField, FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { resolveSheet, type PanelId, type PaperId, type Rect, type SheetTemplate } from '@/lib/mapSheet/layout'
import {
  arrangePanels,
  fitPanelShares,
  isDefaultLayout,
  mapScaleBarBox,
  movePanel,
  movePanelBoundary,
  NORTH_ARROW_STYLES,
  northArrowBox,
  PANEL_NAMES,
  panelAxis,
  panelOrder,
  panelShares,
  SCALE_BAR_STYLES,
  type FramePoint,
  type NorthArrowBox,
  type NorthArrowStyle,
  type PanelFit,
  type ScaleBarStyle,
  type SheetLayout,
} from '@/lib/mapSheet/sheetLayout'

type Placing = 'north' | 'scale'
type Drag<Id extends string> =
  | { kind: 'north' | 'scale'; dx: number; dy: number }
  | { kind: 'boundary'; index: number; start: number; layout: SheetLayout<Id>['panels'] }

/**
 * A sheet as the layout editor draws it: its outline and title block, its panels as its template lays them, and the
 * frame the north arrow and the scale bar are placed on, with where each is drawn under a layout.
 */
export interface LayoutSheet<Id extends string> {
  width: number
  height: number
  /** Drawing units per point at tabloid size, for line weights. */
  k: number
  neatline: Rect
  title: Rect
  panels: readonly { id: Id; rect: Rect; title?: string }[]
  names: Record<Id, string>
  /** The frame under the panels as the layout arranges them (a plot sheet's plan moves with its panel). */
  frame: (arranged: readonly { id: Id; rect: Rect }[]) => Rect
  /** The panel the frame is drawn in, as the frame rather than as a panel. */
  framePanel?: Id
  /** What the frame is called: "map", "plan". */
  frameName: string
  north: (frame: Rect, layout: SheetLayout<Id>) => NorthArrowBox
  /** The scale bar's box on the frame, or null where the layout leaves it off the frame. */
  scale: (frame: Rect, layout: SheetLayout<Id>) => Rect | null
  /** Where the bar is drawn when it is not on the frame (the block sheet's footer). */
  scaleHome?: (arranged: readonly { id: Id; rect: Rect }[]) => Rect | null
  northStyles: readonly { value: NorthArrowStyle; label: string }[]
  scaleStyles: readonly { value: ScaleBarStyle; label: string }[]
  northDefault: NorthArrowStyle
  scaleDefault: ScaleBarStyle
  /** The scale bar's reset: "Back in the footer". */
  scaleResetLabel: string
  /** False for a sheet with no north arrow or scale bar to place (a charts sheet): only its panels are edited. */
  furniture?: boolean
}

/** A block sheet template on its paper, as the layout editor draws it. */
export function blockLayoutSheet(template: SheetTemplate, paper: PaperId, arrowPt: number): LayoutSheet<PanelId> {
  const sheet = resolveSheet(template, paper)
  const { k } = sheet
  return {
    width: sheet.width,
    height: sheet.height,
    k,
    neatline: sheet.neatline,
    title: sheet.title,
    panels: sheet.panels,
    names: PANEL_NAMES,
    frame: () => sheet.frame,
    frameName: 'map',
    north: (frame, layout) => northArrowBox(frame, k, arrowPt, layout),
    scale: (frame, layout) => mapScaleBarBox(frame, k, layout),
    scaleHome: (arranged) => {
      const footer = arranged.find((p) => p.id === 'footer') ?? arranged.find((p) => p.id === 'blockInfo')
      return footer
        ? { x: footer.rect.x + 8 * k, y: footer.rect.y + footer.rect.h - 26 * k, w: footer.rect.w * 0.6, h: 20 * k }
        : null
    },
    northStyles: NORTH_ARROW_STYLES,
    scaleStyles: SCALE_BAR_STYLES,
    northDefault: 'needle',
    scaleDefault: 'alternating',
    scaleResetLabel: 'Back in the footer',
  }
}

const round = (v: number) => Math.round(v * 1000) / 1000

/**
 * The sheet's layout, edited on a drawing of the sheet: drag the north arrow or the scale bar on the map, or click the
 * map to put the one chosen there; drag between two panels to share their room differently, and move a panel along
 * its column or row from the list. Styles and resets sit under the drawing. The drawing is the template's boxes, so it
 * answers at once; the preview beside it prints the sheet itself. Value in, change out (`sheetLayout.ts`).
 */
export function MapSheetLayoutEditor({
  template,
  paper,
  arrowPt,
  ...rest
}: {
  template: SheetTemplate
  paper: PaperId
  /** The sheet's north arrow height at tabloid size (`SheetPreset.northArrowPt`). */
  arrowPt: number
  value: SheetLayout
  onChange: (next: SheetLayout) => void
  /**
   * The panels' room as the last preview printed them (`ComposedSheet.panels`): which hide part of their contents,
   * and what each needs. Absent until a preview has been drawn.
   */
  fit?: readonly PanelFit[] | null
}) {
  return <SheetLayoutEditor sheet={blockLayoutSheet(template, paper, arrowPt)} {...rest} />
}

/** The layout editor over any sheet described as a `LayoutSheet`. */
export function SheetLayoutEditor<Id extends string>({
  sheet,
  value,
  onChange,
  fit,
  hint,
}: {
  sheet: LayoutSheet<Id>
  value: SheetLayout<Id>
  onChange: (next: SheetLayout<Id>) => void
  fit?: readonly PanelFit<Id>[] | null
  /** Said under the editor: how the layout is kept. */
  hint?: string
}) {
  const { k } = sheet
  const svg = useRef<SVGSVGElement>(null)
  const [drag, setDrag] = useState<Drag<Id> | null>(null)
  const [placing, setPlacing] = useState<Placing>('north')
  const axis = panelAxis(sheet.panels)
  const order = panelOrder(sheet.panels, value.panels)
  const own = panelShares(sheet.panels, value.panels)
  const needed = fit ? Object.fromEntries(fit.map((panel) => [panel.id, panel.needed])) : null
  // With *Make room automatically* the sheet prints the fitted shares, so the drawing and the numbers show them.
  const shares = value.panels?.fit && needed ? fitPanelShares(own, needed) : own
  const panels = arrangePanels<Id, LayoutSheet<Id>['panels'][number]>(sheet.panels, {
    ...value.panels,
    order,
    sizes: shares as Partial<Record<Id, number>>,
  })
  const frame = sheet.frame(panels)
  const hidden = (fit ?? []).filter((panel) => panel.hidden && order.includes(panel.id))
  const makeRoom = () =>
    needed &&
    set({
      panels: {
        ...value.panels,
        order,
        sizes: fitPanelShares(own, needed) as Partial<Record<Id, number>>,
      },
    })
  const northStyle = value.north?.style ?? sheet.northDefault
  const scaleStyle = value.scale?.style ?? sheet.scaleDefault
  const furniture = sheet.furniture !== false
  const arrow = sheet.north(frame, value)
  const bar = scaleStyle === 'none' ? null : sheet.scale(frame, value)
  const home = sheet.scaleHome?.(panels) ?? null
  const run = axis
    ? (() => {
        const sorted = [...sheet.panels].sort((a, b) => (axis === 'row' ? a.rect.x - b.rect.x : a.rect.y - b.rect.y))
        const first = sorted[0].rect,
          last = sorted[sorted.length - 1].rect
        return axis === 'row' ? last.x + last.w - first.x : last.y + last.h - first.y
      })()
    : 0

  const set = (patch: Partial<SheetLayout<Id>>) => {
    const next: SheetLayout<Id> = { ...value, ...patch }
    for (const key of ['north', 'scale', 'panels'] as const)
      if (!next[key] || Object.keys(next[key]!).length === 0) delete next[key]
    onChange(next)
  }
  const toSheet = (event: { clientX: number; clientY: number }): [number, number] | null => {
    const element = svg.current
    const matrix = element?.getScreenCTM()
    if (!element || !matrix) return null
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return [point.x, point.y]
  }
  const inFrame = ([x, y]: [number, number]): FramePoint => [
    round(Math.min(1, Math.max(0, (x - frame.x) / frame.w))),
    round(Math.min(1, Math.max(0, (y - frame.y) / frame.h))),
  ]
  const placeNorth = (centre: [number, number]) => set({ north: { ...value.north, at: inFrame(centre) } })
  const placeScale = (corner: [number, number]) => set({ scale: { ...value.scale, at: inFrame(corner) } })

  const startDrag = (event: ReactPointerEvent, next: Drag<Id>) => {
    event.stopPropagation()
    ;(event.target as Element).setPointerCapture?.(event.pointerId)
    setDrag(next)
  }
  const onMove = (event: ReactPointerEvent) => {
    if (!drag) return
    const at = toSheet(event)
    if (!at) return
    if (drag.kind === 'north') placeNorth([at[0] - drag.dx, at[1] - drag.dy])
    else if (drag.kind === 'scale') placeScale([at[0] - drag.dx, at[1] - drag.dy])
    else if (drag.kind === 'boundary' && run > 0) {
      const along = axis === 'row' ? at[0] : at[1]
      set({ panels: movePanelBoundary(sheet.panels, drag.layout, drag.index, (along - drag.start) / run) })
    }
  }
  const onMapClick = (event: ReactMouseEvent) => {
    const at = toSheet(event)
    if (!at) return
    if (placing === 'north') {
      if (northStyle === 'none')
        set({ north: { style: sheet.northDefault === 'none' ? 'needle' : sheet.northDefault, at: inFrame(at) } })
      else placeNorth(at)
    } else {
      if (scaleStyle === 'none')
        set({ scale: { style: sheet.scaleDefault === 'none' ? 'alternating' : sheet.scaleDefault, at: inFrame(at) } })
      else placeScale(at)
    }
  }

  const boundaries = axis
    ? order.slice(0, -1).map((id, index) => {
        const a = panels.find((p) => p.id === id)!.rect
        const b = panels.find((p) => p.id === order[index + 1])!.rect
        return axis === 'row'
          ? { index, x: (a.x + a.w + b.x) / 2 - 3 * k, y: a.y, w: 6 * k, h: a.h, at: (a.x + a.w + b.x) / 2 }
          : { index, x: a.x, y: (a.y + a.h + b.y) / 2 - 3 * k, w: a.w, h: 6 * k, at: (a.y + a.h + b.y) / 2 }
      })
    : []
  // Large enough to read at the drawing's size: the sheet is drawn a few hundred pixels wide.
  const font = sheet.width / 55
  const label = (rect: Rect, text: string) => (
    <text
      x={rect.x + rect.w / 2}
      y={rect.y + Math.min(rect.h / 2, font * 1.2)}
      fontSize={Math.min(font, (rect.w / Math.max(6, text.length)) * 1.8)}
      textAnchor="middle"
      dominantBaseline="middle"
      className="pointer-events-none select-none fill-slate-600"
    >
      {text}
    </text>
  )

  return (
    <section aria-label="Layout" className="grid gap-2 border-t pt-3" data-testid="sheet-layout-editor">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold">Layout</h4>
        <Button
          type="button"
          variant="ghost"
          size="2xs"
          disabled={isDefaultLayout(value)}
          onClick={() => onChange({})}
          data-testid="sheet-layout-reset"
        >
          <RotateCcw aria-hidden="true" />
          Reset layout
        </Button>
      </div>
      {furniture && (
        <SegmentedControl<Placing>
          label="Click the map to place"
          size="sm"
          value={placing}
          onChange={setPlacing}
          options={[
            { value: 'north', label: 'Place north arrow' },
            { value: 'scale', label: 'Place scale bar' },
          ]}
        />
      )}
      <svg
        ref={svg}
        viewBox={`0 0 ${sheet.width} ${sheet.height}`}
        className="w-full touch-none rounded border bg-white"
        role="img"
        aria-label="Sheet layout: drag the north arrow, the scale bar or the lines between panels"
        onPointerMove={onMove}
        onPointerUp={() => setDrag(null)}
        onPointerCancel={() => setDrag(null)}
        data-testid="sheet-layout-drawing"
      >
        <rect {...rectProps(sheet.neatline)} fill="none" stroke="#0f172a" strokeWidth={1.2 * k} />
        <rect {...rectProps(sheet.title)} fill="#fde68a" stroke="#0f172a" strokeWidth={0.8 * k} />
        {panels
          .filter((panel) => panel.id !== sheet.framePanel)
          .map((panel) => (
            <g key={panel.id}>
              <rect {...rectProps(panel.rect)} fill="#ffffff" stroke="#64748b" strokeWidth={0.8 * k} />
              {label(panel.rect, panel.title ?? sheet.names[panel.id])}
            </g>
          ))}
        {furniture && (
          <>
            <rect
              {...rectProps(frame)}
              fill="#f1f5f9"
              stroke="#0f172a"
              strokeWidth={1 * k}
              className="cursor-crosshair"
              onClick={onMapClick}
              data-testid="sheet-layout-map"
            />
            {label(
              frame,
              `${sheet.frameName[0].toUpperCase()}${sheet.frameName.slice(1)}: click to place the ${placing === 'north' ? 'north arrow' : 'scale bar'}`,
            )}
            {boundaries.map((boundary) => (
              <rect
                key={boundary.index}
                x={boundary.x}
                y={boundary.y}
                width={boundary.w}
                height={boundary.h}
                fill="#2563eb"
                fillOpacity={drag?.kind === 'boundary' && drag.index === boundary.index ? 0.6 : 0.25}
                className={axis === 'row' ? 'cursor-ew-resize' : 'cursor-ns-resize'}
                onPointerDown={(event) =>
                  startDrag(event, {
                    kind: 'boundary',
                    index: boundary.index,
                    start: boundary.at,
                    layout: value.panels,
                  })
                }
                data-testid={`sheet-layout-boundary-${boundary.index}`}
              />
            ))}
            {northStyle !== 'none' && (
              <g
                className="cursor-move"
                onPointerDown={(event) => {
                  const at = toSheet(event)
                  if (at)
                    startDrag(event, {
                      kind: 'north',
                      dx: at[0] - arrow.cx,
                      dy: at[1] - (arrow.top + arrow.bottom) / 2,
                    })
                }}
                data-testid="sheet-layout-north"
              >
                <rect
                  x={arrow.cx - arrow.width / 2 - 3 * k}
                  y={arrow.top - 3 * k}
                  width={arrow.width + 6 * k}
                  height={arrow.height + 6 * k}
                  fill="#ffffff"
                  fillOpacity={0.6}
                  stroke="#dc2626"
                  strokeDasharray={`${3 * k} ${2 * k}`}
                  strokeWidth={0.8 * k}
                />
                <ArrowGlyph box={arrow} style={northStyle} />
              </g>
            )}
            {bar ? (
              <g
                className="cursor-move"
                onPointerDown={(event) => {
                  const at = toSheet(event)
                  if (at) startDrag(event, { kind: 'scale', dx: at[0] - bar.x, dy: at[1] - bar.y })
                }}
                data-testid="sheet-layout-scale"
              >
                <rect
                  {...rectProps(bar)}
                  fill="#ffffff"
                  stroke="#2563eb"
                  strokeDasharray={`${3 * k} ${2 * k}`}
                  strokeWidth={0.8 * k}
                />
                <ScaleGlyph rect={bar} k={k} style={scaleStyle} />
              </g>
            ) : (
              home && scaleStyle !== 'none' && <ScaleGlyph rect={home} k={k} style={scaleStyle} />
            )}
          </>
        )}
      </svg>
      {furniture && (
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="grid gap-1">
            <FormField label="North arrow" htmlFor="sheet-layout-north-style">
              <StyledSelect
                id="sheet-layout-north-style"
                className={FORM_INPUT_CLASS}
                value={northStyle}
                onChange={(event) => set({ north: { ...value.north, style: event.target.value as NorthArrowStyle } })}
              >
                {sheet.northStyles.map((style) => (
                  <option key={style.value} value={style.value}>
                    {style.label}
                  </option>
                ))}
              </StyledSelect>
            </FormField>
            <Button
              type="button"
              variant="outline"
              size="2xs"
              className="justify-self-start"
              disabled={!value.north?.at}
              onClick={() => set({ north: value.north?.style ? { style: value.north.style } : undefined })}
              data-testid="sheet-layout-north-reset"
            >
              Back to its own spot
            </Button>
          </div>
          <div className="grid gap-1">
            <FormField label="Scale bar" htmlFor="sheet-layout-scale-style">
              <StyledSelect
                id="sheet-layout-scale-style"
                className={FORM_INPUT_CLASS}
                value={scaleStyle}
                onChange={(event) => set({ scale: { ...value.scale, style: event.target.value as ScaleBarStyle } })}
              >
                {sheet.scaleStyles.map((style) => (
                  <option key={style.value} value={style.value}>
                    {style.label}
                  </option>
                ))}
              </StyledSelect>
            </FormField>
            <Button
              type="button"
              variant="outline"
              size="2xs"
              className="justify-self-start"
              disabled={!value.scale?.at}
              onClick={() => set({ scale: value.scale?.style ? { style: value.scale.style } : undefined })}
              data-testid="sheet-layout-scale-reset"
            >
              {sheet.scaleResetLabel}
            </Button>
          </div>
        </div>
      )}
      {hidden.length > 0 && !value.panels?.fit && (
        <div
          role="status"
          className="grid gap-1.5 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
          data-testid="sheet-layout-hidden"
        >
          <p className="flex gap-1.5">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>
              {hidden.map((panel) => panel.name).join(', ')} {hidden.length === 1 ? 'is' : 'are'} too small to print all
              of {hidden.length === 1 ? 'its' : 'their'} contents
              {hidden.length === 1
                ? `: it needs about ${Math.ceil(hidden[0].needed * 100)} % and has ${Math.round(hidden[0].share * 100)} %.`
                : '.'}
              {hidden.some((panel) => panel.cannot) ? ' Even the whole column would not hold everything.' : ''}
            </span>
          </p>
          <Button
            type="button"
            variant="outline"
            size="2xs"
            className="justify-self-start bg-background"
            onClick={makeRoom}
            data-testid="sheet-layout-make-room"
          >
            Make room
          </Button>
        </div>
      )}
      {axis && (
        <CheckboxField
          label="Make room automatically"
          description="A panel whose contents need more room takes it from panels with room to spare, so nothing is hidden."
          checked={!!value.panels?.fit}
          onCheckedChange={(checked) => {
            const next = { ...value.panels }
            if (checked) next.fit = true
            else delete next.fit
            set({ panels: Object.keys(next).length ? next : undefined })
          }}
          data-testid="sheet-layout-fit"
        />
      )}
      {axis && (
        <div className="grid gap-1" data-testid="sheet-layout-panels">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium">Panels</span>
            <Button
              type="button"
              variant="ghost"
              size="2xs"
              disabled={!value.panels}
              onClick={() => set({ panels: undefined })}
            >
              Reset panels
            </Button>
          </div>
          <ol className="grid gap-1">
            {order.map((id, index) => {
              const panel = panels.find((p) => p.id === id)!
              const name = panel.title ?? sheet.names[id]
              return (
                <li key={id} className="flex items-center gap-1.5 text-xs" data-testid={`sheet-layout-panel-${id}`}>
                  <span className="flex min-w-0 flex-1 items-center gap-1" title={name}>
                    <span className="truncate">{name}</span>
                    {hidden.some((panel) => panel.id === id) && (
                      <AlertTriangle
                        className="size-3 shrink-0 text-amber-600"
                        aria-label="Too small to print all of it"
                      />
                    )}
                  </span>
                  <input
                    aria-label={`${name} size, percent of the panels`}
                    type="number"
                    min={5}
                    max={90}
                    step={1}
                    className={`${FORM_INPUT_CLASS} h-7 !w-16 shrink-0 py-0.5 tabular-nums`}
                    value={Math.round(shares[id] * 100)}
                    disabled={!!value.panels?.fit}
                    onChange={(event) => {
                      const percent = Number(event.target.value)
                      if (!Number.isFinite(percent) || percent < 5 || percent > 90) return
                      // The others share what is left in their present proportions.
                      const share = percent / 100,
                        rest = 1 - shares[id]
                      const sizes = Object.fromEntries(
                        order.map((other) => [
                          other,
                          other === id ? share : rest > 0 ? (shares[other] * (1 - share)) / rest : 0,
                        ]),
                      ) as Partial<Record<Id, number>>
                      set({ panels: { ...value.panels, order, sizes } })
                    }}
                  />
                  <span className="text-2xs text-muted-foreground">%</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-2xs"
                    aria-label={`Move ${name} ${axis === 'row' ? 'left' : 'up'}`}
                    disabled={index === 0}
                    onClick={() => set({ panels: movePanel(sheet.panels, value.panels, id, -1) })}
                  >
                    {axis === 'row' ? <ArrowLeft aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-2xs"
                    aria-label={`Move ${name} ${axis === 'row' ? 'right' : 'down'}`}
                    disabled={index === order.length - 1}
                    onClick={() => set({ panels: movePanel(sheet.panels, value.panels, id, 1) })}
                  >
                    {axis === 'row' ? <ArrowRight aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
                  </Button>
                </li>
              )
            })}
          </ol>
        </div>
      )}
      <p className="text-2xs text-muted-foreground">
        {hint ??
          'Drag the arrow, the scale bar or the blue lines between panels; the preview prints the sheet. Save the setup above to keep this layout as a preset. Every file format prints it.'}
      </p>
    </section>
  )
}

const rectProps = (rect: Rect) => ({ x: rect.x, y: rect.y, width: rect.w, height: rect.h })

/** A scale bar's look, roughly, in the drawing. */
function ScaleGlyph({ rect, k, style }: { rect: Rect; k: number; style: ScaleBarStyle }) {
  const x = rect.x + 6 * k,
    w = Math.min(rect.w - 40 * k, 150 * k),
    y = rect.y + rect.h * 0.6
  if (style === 'solid')
    return <rect x={x} y={y - 2.5 * k} width={w} height={3 * k} fill="#0f172a" className="pointer-events-none" />
  if (style === 'line')
    return (
      <path
        d={`M${x} ${y} H${x + w} M${x} ${y} V${y - 4 * k} M${x + w / 2} ${y} V${y - 4 * k} M${x + w} ${y} V${y - 4 * k}`}
        stroke="#0f172a"
        strokeWidth={1 * k}
        fill="none"
        className="pointer-events-none"
      />
    )
  return (
    <g className="pointer-events-none">
      {[0, 1, 2, 3].map((i) => (
        <rect
          key={i}
          x={x + (i * w) / 4}
          y={y - 2.5 * k}
          width={w / 4}
          height={3 * k}
          fill={i % 2 ? '#ffffff' : '#0f172a'}
          stroke="#0f172a"
          strokeWidth={0.5 * k}
        />
      ))}
    </g>
  )
}

/** The north arrow's look, roughly, in the drawing. */
function ArrowGlyph({ box, style }: { box: NorthArrowBox; style: NorthArrowStyle }) {
  const { cx, top, bottom, width, height } = box
  if (style === 'compass') {
    const cy = top + height * 0.6,
      r = Math.min(width / 2, (bottom - top) * 0.4),
      w = r * 0.28
    return (
      <path
        d={`M${cx} ${cy - r} L${cx + w} ${cy - w} L${cx + r} ${cy} L${cx + w} ${cy + w} L${cx} ${cy + r} L${cx - w} ${cy + w} L${cx - r} ${cy} L${cx - w} ${cy - w} Z`}
        fill="#0f172a"
        className="pointer-events-none"
      />
    )
  }
  if (style === 'arrow') {
    const head = top + height * 0.52,
      shaft = width * 0.16
    return (
      <path
        d={`M${cx} ${top + height * 0.24} L${cx + width / 2} ${head} L${cx + shaft} ${head} L${cx + shaft} ${bottom} L${cx - shaft} ${bottom} L${cx - shaft} ${head} L${cx - width / 2} ${head} Z`}
        fill="#0f172a"
        className="pointer-events-none"
      />
    )
  }
  return (
    <path
      d={`M${cx} ${top + height * 0.2} L${cx + width / 2} ${bottom} L${cx} ${bottom - height * 0.18} L${cx - width / 2} ${bottom} Z`}
      fill="#dc2626"
      className="pointer-events-none"
    />
  )
}
