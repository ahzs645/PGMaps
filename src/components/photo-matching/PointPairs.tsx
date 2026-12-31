/**
 * Points paired between a photo and its scene: the table of each pair's error (WSL Monoplotting Tool, Pic2Map) and the
 * numbered marks on the photo. A pair turned off stays drawn and measured as a check point: the honest test of a solve,
 * since the solve never saw it. The person's mark and the solved spot are joined by a line. A mark can be dragged to
 * correct it, or moved with the arrow keys.
 */
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { worstPoint, type PairResidualRow } from '@/lib/photoMatching/pairResiduals'
import { cn } from '@/lib/utils'

import { KEEP_SIZE } from './PhotoStage'

const px = (value: number | null) => (value === null ? '–' : Number.isFinite(value) ? value.toFixed(1) : 'lost')
/** Whole metres on a hillside, tenths on a building. */
const metres = (value: number | null) => (value === null ? '–' : value < 10 ? value.toFixed(1) : `${Math.round(value)}`)

export function PointPairsTable({
  rows,
  worst = worstPoint(rows),
  onSwitch,
  onRemove,
}: {
  rows: readonly PairResidualRow[]
  /** The point to look at first, where the screen measures that its own way. */
  worst?: string | null
  onSwitch: (id: string, on: boolean) => void
  /** Some comparisons leave pair creation and removal in their map editor. */
  onRemove?: (id: string) => void
}) {
  if (!rows.length)
    return (
      <p className="rounded-md border border-dashed border-border px-2 py-3 text-center text-xs text-muted-foreground">
        No points yet.
      </p>
    )
  return (
    <TableFrame>
      <EngineeringTable aria-label="Paired points">
        <thead>
          <tr>
            <ColumnHeader label="#" className="text-left" />
            <ColumnHeader label="In solve" className="text-left" />
            <ColumnHeader label="Off" unit="px" />
            <ColumnHeader label="Off" unit="m" />
            <ColumnHeader label="Held out" unit="px" />
            {onRemove && <ColumnHeader label="" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={cn(row.id === worst && 'font-semibold')}>
              <td className="text-left">
                <span
                  className={cn(
                    'flex h-5 w-5 items-center justify-center rounded-full text-2xs font-bold',
                    row.on ? 'bg-primary text-primary-foreground' : 'border border-dashed border-border',
                  )}
                >
                  {row.n}
                </span>
              </td>
              <td className="text-left">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={row.on}
                    aria-label={`Use point ${row.n} in the solve`}
                    onChange={(event) => onSwitch(row.id, event.target.checked)}
                  />
                  <span className="text-muted-foreground">
                    {row.on ? (row.stale ? 'not solved yet' : 'yes') : 'check point'}
                    {row.id === worst && ' · farthest off'}
                  </span>
                </label>
              </td>
              <td>{px(row.residualPx)}</td>
              <td>{metres(row.residualMeters)}</td>
              <td>{px(row.heldOutPx)}</td>
              {onRemove && (
                <td>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove pair ${row.n}`}
                    onClick={() => onRemove(row.id)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </EngineeringTable>
    </TableFrame>
  )
}

type Pixel = [number, number]
type Mark = Pick<PairResidualRow, 'id' | 'n' | 'on' | 'pixel'> & Partial<Pick<PairResidualRow, 'solvedPixel'>>

export function PairMarks({
  size,
  marks,
  pending = null,
  pendingLabel = '?',
  onMove,
  onSelect,
  selectedId,
  lineColour,
}: {
  /** The photo's size: marks are in its pixels. */
  size: { width: number; height: number }
  marks: readonly Mark[]
  /** A spot marked on the photo and not in the scene yet. */
  pending?: Pixel | null
  pendingLabel?: string
  /** Takes a mark dragged to another spot. Without it the marks take no clicks. */
  onMove?: (id: string, pixel: Pixel) => void
  /** Select an existing detail without starting a drag. */
  onSelect?: (id: string) => void
  selectedId?: string
  /** The joining lines' colour; the primary colour without one. */
  lineColour?: string
}) {
  const [held, setHeld] = useState<{ id: string; pixel: Pixel } | null>(null)
  const frame = useRef<HTMLDivElement>(null)
  const at = (event: PointerEvent): Pixel | null => {
    const rect = frame.current?.getBoundingClientRect()
    if (!rect?.width || !rect.height) return null
    return inside([
      ((event.clientX - rect.left) * size.width) / rect.width,
      ((event.clientY - rect.top) * size.height) / rect.height,
    ])
  }
  const inside = ([x, y]: Pixel): Pixel => [Math.max(0, Math.min(size.width, x)), Math.max(0, Math.min(size.height, y))]
  const percent = ([x, y]: Pixel) => ({ left: `${(x / size.width) * 100}%`, top: `${(y / size.height) * 100}%` })
  const nudge = (mark: Mark) => (event: KeyboardEvent) => {
    const step = (event.shiftKey ? 10 : 1) * Math.max(1, size.width / 1500)
    const moves: Record<string, Pixel> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    const by = moves[event.key]
    if (!by) return
    event.preventDefault()
    event.stopPropagation()
    onMove?.(mark.id, inside([mark.pixel[0] + by[0], mark.pixel[1] + by[1]]))
  }
  const colour = lineColour ? { stroke: lineColour } : { className: 'stroke-primary' }
  return (
    <div ref={frame} className="pointer-events-none absolute inset-0">
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox={`0 0 ${size.width} ${size.height}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {marks.map((mark) =>
          mark.solvedPixel ? (
            <g key={mark.id} fill="none" {...colour}>
              <line
                x1={mark.pixel[0]}
                y1={mark.pixel[1]}
                x2={mark.solvedPixel.x}
                y2={mark.solvedPixel.y}
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
              />
              <circle
                cx={mark.solvedPixel.x}
                cy={mark.solvedPixel.y}
                r={size.width / 160}
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          ) : null,
        )}
      </svg>
      {marks.map((mark) => {
        const look = {
          className: cn(
            'absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border text-2xs font-bold shadow',
            mark.on
              ? 'border-white bg-primary text-primary-foreground'
              : 'border-dashed border-white bg-background/80 text-foreground',
            onMove &&
              'pointer-events-auto cursor-move touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          ),
          style: { ...percent(held?.id === mark.id ? held.pixel : mark.pixel), scale: KEEP_SIZE },
          title: mark.on ? `Point ${mark.n}` : `Point ${mark.n}, a check point`,
        }
        if (!onMove && onSelect)
          return (
            <button
              key={mark.id}
              type="button"
              {...look}
              className={cn(
                look.className,
                'pointer-events-auto cursor-pointer focus-visible:ring-2 focus-visible:ring-ring',
              )}
              aria-pressed={selectedId === mark.id}
              aria-label={`Select point ${mark.n}`}
              data-zoom-pan-ignore
              onClick={(event) => {
                event.stopPropagation()
                onSelect(mark.id)
              }}
            >
              {mark.n}
            </button>
          )
        if (!onMove)
          return (
            <span key={mark.id} {...look}>
              {mark.n}
            </span>
          )
        return (
          <button
            key={mark.id}
            type="button"
            {...look}
            aria-label={`Move point ${mark.n}`}
            data-zoom-pan-ignore
            onClick={(event) => event.stopPropagation()}
            onKeyDown={nudge(mark)}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return
              event.stopPropagation()
              event.currentTarget.setPointerCapture(event.pointerId)
              setHeld({ id: mark.id, pixel: mark.pixel })
            }}
            onPointerMove={(event) => {
              const pixel = held?.id === mark.id ? at(event) : null
              if (pixel) setHeld({ id: mark.id, pixel })
            }}
            onPointerUp={() => {
              if (held?.id !== mark.id) return
              setHeld(null)
              if (held.pixel !== mark.pixel) onMove(mark.id, held.pixel)
            }}
            onPointerCancel={() => setHeld(null)}
          >
            {mark.n}
          </button>
        )
      })}
      {pending && (
        <span
          className="absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white bg-warning text-2xs font-bold text-white shadow"
          style={{ ...percent(pending), scale: KEEP_SIZE }}
        >
          {pendingLabel}
        </span>
      )}
    </div>
  )
}
