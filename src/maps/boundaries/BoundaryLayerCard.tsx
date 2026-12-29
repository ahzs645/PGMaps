import type { ReactNode } from 'react'
import { ArrowDown, ArrowUp, GripVertical, Loader2, X } from 'lucide-react'
import { LevelPicker } from '@/components/LevelPicker'
import { InfoTip } from '@/components/ui/info-tip'
import {
  areaLiesInside,
  getStudyAreaLevelLabel,
  levelRelation,
  relationText,
  type AreaRef,
  type BoundarySource,
  type RegionLevel,
  type StudyAreaRegion,
} from '@/lib/studyArea'
import { cn } from '@/lib/utils'

const iconButton =
  'flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40 md:size-6'

interface BoundaryLayerCardProps {
  source: BoundarySource
  label: string
  color: string
  level: RegionLevel
  count: (level: RegionLevel) => number | null
  onLevelChange: (level: RegionLevel) => void
  /** What is on the map: how many areas, how much land. */
  summary: ReactNode
  loading: boolean
  /** The layer is cut to the areas inside this one. */
  within: AreaRef | null
  onClearWithin: () => void
  opacity: number
  onOpacityChange: (value: number) => void
  onRemove: () => void
  /** What to know about the source, behind an (i). */
  help?: ReactNode
  /** Left out for a layer alone on the map, which has no order. */
  order?: { top: boolean; bottom: boolean; onRaise: () => void; onLower: () => void }
  drag: {
    active: boolean
    onStart: () => void
    onDrop: (from: BoundarySource) => void
    onEnd: () => void
  }
  /** The selected area's path, and a level's own key. */
  children?: ReactNode
}

/** One layer of the boundary map, with everything that belongs to it: its level, its place and its fill. */
export function BoundaryLayerCard({
  source,
  label,
  color,
  level,
  count,
  onLevelChange,
  summary,
  loading,
  within,
  onClearWithin,
  opacity,
  onOpacityChange,
  onRemove,
  help,
  order,
  drag,
  children,
}: BoundaryLayerCardProps) {
  const relation = levelRelation(source)
  return (
    <div
      data-boundary-layer={source}
      onDragOver={(event) => {
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      }}
      onDrop={(event) => {
        event.preventDefault()
        drag.onDrop(event.dataTransfer.getData('text/plain') as BoundarySource)
      }}
      className={cn('space-y-2 rounded-md border bg-card p-2.5', drag.active && 'opacity-50')}
    >
      <div className="flex items-center gap-1.5">
        {order && (
          <span
            draggable
            onDragStart={(event) => {
              drag.onStart()
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', source)
            }}
            onDragEnd={drag.onEnd}
            title="Drag to reorder"
            className="hidden shrink-0 cursor-grab text-muted-foreground active:cursor-grabbing md:block"
          >
            <GripVertical className="size-4" aria-hidden="true" />
          </span>
        )}
        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
        <span className="min-w-0 flex-1 text-xs font-semibold text-foreground">{label}</span>
        {help && <InfoTip label={`About ${label.toLowerCase()}`}>{help}</InfoTip>}
        {loading && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-label="Loading" />}
        {order && (
          <>
            <button
              type="button"
              onClick={order.onRaise}
              disabled={order.top}
              aria-label={`Move ${label} up`}
              title="Draw above the layer over it"
              className={iconButton}
            >
              <ArrowUp className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={order.onLower}
              disabled={order.bottom}
              aria-label={`Move ${label} down`}
              title="Draw below the layer under it"
              className={iconButton}
            >
              <ArrowDown className="size-3.5" />
            </button>
          </>
        )}
        <button type="button" onClick={onRemove} aria-label={`Remove ${label}`} title="Remove" className={iconButton}>
          <X className="size-3.5" />
        </button>
      </div>
      <LevelPicker
        source={source}
        sourceLabel={label}
        level={level}
        count={count}
        // Here both are every dissemination area in BC.
        sameHere={['bcDaSimplified']}
        onChange={onLevelChange}
      />
      {within && (
        <div className="flex items-center justify-between gap-2 rounded-md bg-muted px-2 py-1 text-xs">
          <span className="min-w-0 text-foreground">
            Only inside {within.name}
            <span className="text-muted-foreground"> ({getStudyAreaLevelLabel(within.level)})</span>
          </span>
          <button
            type="button"
            onClick={onClearWithin}
            className="min-h-11 shrink-0 font-medium text-foreground underline-offset-2 hover:underline md:min-h-6"
          >
            Show all
          </button>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {summary}
        {relation === 'overlapping' && ` ${relationText.overlapping}`}
      </p>
      {children}
      <label className="flex min-h-11 items-center gap-2 text-xs text-muted-foreground md:min-h-6">
        Opacity
        <input
          type="range"
          min={0.04}
          max={0.65}
          step={0.01}
          value={opacity}
          onChange={(event) => onOpacityChange(Number(event.target.value))}
          className="min-w-0 flex-1 accent-primary"
          aria-label={`${label} fill opacity`}
        />
        <span className="w-9 text-right tabular-nums">{Math.round(opacity * 100)}%</span>
      </label>
    </div>
  )
}

/** The areas of a layer inside one parent, or all of them where the layer's level does not lie inside it. */
export const regionsInside = (regions: StudyAreaRegion[], within: AreaRef | null) =>
  within
    ? regions.filter((region) => areaLiesInside({ ...region, properties: region.feature.properties ?? {} }, within))
    : regions
