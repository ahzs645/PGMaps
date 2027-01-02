/**
 * The measure tool: distance, area or a circle, drawn with `MapSketch` and read in a
 * `MapToolPanel`. `/dev/interact` measures with the same sketch through `MapMeasureOverlay`
 * (its phone sheets); the forestry plans put `MapMeasurePanel` where their other tool cards go.
 *
 * A page keeps the sketch (`useMapSketch`), renders `<MapSketch sketch={…} />` inside its map,
 * and places the panel and a button that starts it. While a measurement is drawing the page's own
 * map clicks stand aside.
 */
import { useEffect, useRef } from 'react'
import { Circle, Pentagon, Redo2, Ruler, Spline, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MapToolPanel } from '@/components/ui/map-tool-panel'
import { MapToolToggle } from '@/components/ui/map-tool-toggle'
import { ReadoutGrid, type ReadoutItem } from '@/components/ui/readout-grid'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { MapSketchController } from '@/components/ui/map-sketch'
import type { SketchController } from '@/components/ui/use-sketch'
import { formatSketchArea, formatSketchDistance, type SketchShape, type SketchStats } from '@/lib/geo/mapSketch'

export const MEASURE_SHAPES: ReadonlyArray<{ value: SketchShape; label: string; icon: typeof Ruler }> = [
  { value: 'line', label: 'Distance', icon: Spline },
  { value: 'polygon', label: 'Area', icon: Pentagon },
  { value: 'circle', label: 'Circle', icon: Circle },
]

/** What a click does next, in the words a card shows. */
export function measureHint(shape: SketchShape, drawing: boolean, points: number, touch = false): string {
  const click = touch ? 'Tap' : 'Click'
  if (!drawing) return 'Measurement shown for this session only.'
  if (shape === 'circle') return points === 0 ? `${click} the centre.` : `${click} the edge to set the radius.`
  if (shape === 'line')
    return points < 2 ? `${click} to add points.` : `${click} to add points; double-click or Finish to end.`
  return points < 3 ? `${click} to add points.` : `${click} the first point or double-click to close.`
}

/** The measured values, each in metres, kilometres or hectares as the size calls for. */
export function measureReadout(shape: SketchShape, stats: SketchStats | null) {
  const distance = (km: number | undefined) => (km === undefined ? '—' : formatSketchDistance(km))
  const area = stats && stats.area > 0 ? formatSketchArea(stats.area) : '—'
  if (shape === 'line') return [{ label: 'Length', value: distance(stats?.length) }]
  if (shape === 'circle')
    return [
      { label: 'Radius', value: distance(stats?.radius) },
      { label: 'Circumference', value: distance(stats?.length) },
      { label: 'Area', value: area },
    ]
  return [
    { label: 'Perimeter', value: distance(stats?.length) },
    { label: 'Area', value: area },
  ]
}

/**
 * Keys while measuring: Escape closes the tool, Backspace takes the last point back and Enter
 * finishes. ⌘/Ctrl+Z stays the page's own undo. `accepts` filters keys a field or dialog keeps.
 */
export function useMeasureKeys(
  sketch: Pick<MapSketchController, 'undo' | 'finish' | 'canFinish'>,
  { active, onClose, accepts }: { active: boolean; onClose: () => void; accepts?: (event: KeyboardEvent) => boolean },
) {
  const latest = useRef({ sketch, onClose, accepts })
  useEffect(() => {
    latest.current = { sketch, onClose, accepts }
  })
  useEffect(() => {
    if (!active) return
    const keyDown = (event: KeyboardEvent) => {
      const { sketch, onClose, accepts } = latest.current
      const target = event.target as Element | null
      if (accepts ? !accepts(event) : target?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === 'Escape') onClose()
      else if (event.key === 'Backspace') sketch.undo()
      else if (event.key === 'Enter' && sketch.canFinish) sketch.finish()
      else return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('keydown', keyDown, true)
    return () => window.removeEventListener('keydown', keyDown, true)
  }, [active])
}

/** How a measure card reads a kind of sketch: its shapes, the next click and the values. */
export interface MeasureKind<S extends string, Stats> {
  /** Leave the icons out of four or more, which would not fit beside their labels. */
  shapes: ReadonlyArray<{ value: S; label: string; icon?: typeof Ruler }>
  hint: (shape: S, drawing: boolean, points: number) => string
  readout: (shape: S, stats: Stats | null) => ReadoutItem[]
  /** Narrowest column of the values, for longer names or numbers. */
  columnWidth?: string
  help: string
  /** The button that ends a drawing, for a shape that does not end by itself. */
  finish: (shape: S) => string
}

const ON_MAP: MeasureKind<SketchShape, SketchStats> = {
  shapes: MEASURE_SHAPES,
  hint: measureHint,
  readout: measureReadout,
  help: "Measures along the ground's map projection, great-circle, without terrain. A polygon's area is its plan area. The measurement is not saved.",
  finish: (shape) => (shape === 'polygon' ? 'Close polygon' : shape === 'circle' ? 'Set circle' : 'Finish line'),
}

type PanelProps = { onClose: () => void; className?: string; compact?: boolean }

/** `MeasurePanel` for a sketch on a map. */
export function MapMeasurePanel(props: PanelProps & { sketch: MapSketchController }) {
  return <MeasurePanel kind={ON_MAP} {...props} />
}

/**
 * The measure tool's card: the shape, what to click, the values and Undo / Redo / Finish. Picking
 * another shape starts again. Closing it clears the measurement. Everything that depends on what is measured is in `kind`,
 * so a 3D scene has the same card with its own shapes and values.
 */
export function MeasurePanel<P extends number[], S extends 'line' | 'polygon' | 'circle' | 'height' | 'angle', Stats>({
  sketch,
  kind,
  onClose,
  className,
  compact,
}: PanelProps & { sketch: SketchController<P, S, Stats>; kind: MeasureKind<S, Stats> }) {
  const { state, stats } = sketch
  const drawing = state.mode === 'drawing'
  return (
    <MapToolPanel
      title="Measure"
      icon={Ruler}
      aria-label="Measure"
      data-testid="map-measure-panel"
      help={kind.help}
      helpLabel="About measuring"
      onClose={onClose}
      closeLabel="Close measure"
      hint={kind.hint(state.shape, drawing, state.points.length)}
      className={className}
      compact={compact}
      actions={
        <>
          <Button
            size="xs"
            variant="ghost"
            aria-label="Undo point"
            title="Undo point · Backspace"
            disabled={!sketch.canUndo}
            onClick={sketch.undo}
          >
            <Undo2 className="size-3.5" />
          </Button>
          <Button
            size="xs"
            variant="ghost"
            className="mr-auto"
            aria-label="Redo point"
            title="Redo point"
            disabled={!sketch.canRedo}
            onClick={sketch.redo}
          >
            <Redo2 className="size-3.5" />
          </Button>
          {drawing ? (
            <Button size="xs" disabled={!sketch.canFinish} onClick={sketch.finish}>
              {kind.finish(state.shape)}
            </Button>
          ) : (
            <Button size="xs" variant="outline" onClick={() => sketch.start(state.shape)}>
              Measure again
            </Button>
          )}
        </>
      }
    >
      <SegmentedControl
        label="Measure"
        size="sm"
        value={state.shape}
        options={kind.shapes}
        onChange={(shape) => sketch.start(shape)}
      />
      {/* The points are numbered on the map, so the card keeps its width for the values. */}
      <ReadoutGrid
        data-testid="map-measure-readout"
        minColumnWidth={kind.columnWidth ?? '6.5rem'}
        className="text-xs"
        items={kind.readout(state.shape, stats)}
      />
    </MapToolPanel>
  )
}

/**
 * A Measure button for a map's control stack (`MapControls`), the Layers button's size. It shows
 * pressed while the tool is open.
 */
export function MapMeasureControl({
  active,
  onToggle,
  disabled,
  title = 'Measure distance or area',
}: {
  active: boolean
  onToggle: () => void
  disabled?: boolean
  title?: string
}) {
  return (
    <MapToolToggle icon={Ruler} label="Measure" active={active} onToggle={onToggle} disabled={disabled} title={title} />
  )
}
