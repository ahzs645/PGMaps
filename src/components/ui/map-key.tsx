import { useState } from 'react'
import { useElementSize } from '@/hooks/useElementSize'
import { SelectField } from './form-field'
import { useMap } from './map-context'
import { MapGradientLegendItem, MapLegendPanel, MapSwatch } from './map-panels'
import { cn } from '@/lib/utils'

export type LegendPlacement = 'map' | 'sidebar' | 'hidden'

export function LegendPlacementField({
  value,
  onChange,
}: {
  value: LegendPlacement
  onChange: (value: LegendPlacement) => void
}) {
  return (
    <SelectField label="Legends" value={value} onChange={(e) => onChange(e.target.value as LegendPlacement)}>
      <option value="map">On each map</option>
      <option value="sidebar">Together in sidebar</option>
      <option value="hidden">Hidden</option>
    </SelectField>
  )
}

export interface KeyItem {
  label: string
  color: string
  shape?: 'dot' | 'line' | 'square'
}

export interface MapKeyData {
  title: string
  items: KeyItem[]
  /** Only continuous measures use a blended ramp. Class breaks stay discrete. */
  scale?: {
    colors: readonly string[]
    /** What the ramp shows, above it, where the legend holds something else as well. */
    label?: string
    minLabel: string
    /** The value of the middle colour, where it is not halfway between the ends. */
    midLabel?: string
    maxLabel: string
    description: string
  }
}

/** A lone scale fits directly on the map without a heading or a panel. */
export function MapKey({ legend, overlaySize }: { legend: MapKeyData; overlaySize?: 'sm' | 'md' | 'lg' }) {
  const { scale, items } = legend
  const singleScale = overlaySize && !items.length
  return (
    <>
      {scale?.label && !singleScale && <p className="mb-1 text-xs font-medium">{scale.label}</p>}
      {scale && (
        <MapGradientLegendItem
          variant={singleScale ? 'overlay' : 'stacked'}
          overlaySize={overlaySize}
          colors={scale.colors}
          minLabel={scale.minLabel}
          maxLabel={scale.maxLabel}
          ticks={scale.midLabel ? [scale.minLabel, scale.midLabel, scale.maxLabel] : undefined}
          role="img"
          aria-label={scale.description}
          className={singleScale ? 'bg-background/95 text-foreground shadow-sm' : scale.label ? 'mb-2' : undefined}
        />
      )}
      {!!items.length && (
        <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs tabular-nums" role="list" aria-label={legend.title}>
          {items.map(({ label, color, shape }) => (
            <span role="listitem" key={label} className="flex min-w-0 items-center gap-1">
              <MapSwatch shape={shape} color={color} />
              {label}
            </span>
          ))}
        </div>
      )}
    </>
  )
}

/** Fit the legend to the pane even when a wide screen contains several small maps. */
export function MapPaneLegend({ legend }: { legend: MapKeyData }) {
  const { map } = useMap()
  const { width, height } = useElementSize(map?.getContainer() ?? null)
  const [choice, setChoice] = useState<boolean>()
  const count = legend.items.length + Number(!!legend.scale)
  if (!count) return null
  if (count === 1) {
    return (
      <MapLegendPanel
        width="fit"
        className={cn(
          'pointer-events-none shadow-sm',
          legend.scale && 'border-0 bg-transparent p-0 workspace-desktop:p-0',
        )}
      >
        <MapKey legend={legend} overlaySize={width < 340 ? 'sm' : 'md'} />
      </MapLegendPanel>
    )
  }
  // A scale beside the items makes the panel taller, over a selection in the middle of the map.
  const small = width < 340 || height < (legend.scale ? 345 : 285)
  const collapsed = choice ?? (small || legend.items.length > 8)
  return (
    <MapLegendPanel
      width="fit"
      role="group"
      aria-label={legend.title + ' legend'}
      title={
        collapsed && width >= 150 ? (
          <span className="flex items-center gap-1.5">
            Legend
            <span aria-hidden className="flex overflow-hidden rounded-sm">
              {legend.items.slice(0, 6).map(({ color, label }) => (
                <span key={label} className="h-2 w-1.5" style={{ backgroundColor: color }} />
              ))}
            </span>
          </span>
        ) : (
          'Legend'
        )
      }
      collapsible
      collapsed={collapsed}
      onCollapsedChange={setChoice}
      className={cn(
        // Taller, it would reach the zoom buttons above it.
        height < 338 ? 'max-h-[max(4rem,calc(100%_-_7rem))]' : 'max-h-[calc(100%_-_10rem)]',
        'shadow-sm',
        height < 200 &&
          !collapsed &&
          'max-h-[max(3.25rem,calc(100%_-_6rem))] px-1.5 py-1 workspace-desktop:px-1.5 workspace-desktop:py-1',
      )}
    >
      <MapKey legend={legend} />
    </MapLegendPanel>
  )
}
