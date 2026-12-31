import { useEffect, useImperativeHandle, useState, useSyncExternalStore, type Ref } from 'react'
import { useMap } from '@pgmaps/geo-toolkit/map/map-context'
import { mapSize } from '@pgmaps/geo-toolkit/map/map-size'
import { cn } from '@/lib/utils'
import {
  defaultScale,
  defaultScaleWidth,
  scaleGroups,
  scaleReading,
  scaleSample,
  scaleSettings,
  type ScaleSettings,
} from '@/lib/mapApps/scale'
import { ActionMenu, type ActionMenuItem } from './action-menu'
import { MAP_CHROME_SURFACE, MAP_OVERLAY_Z } from './map-overlay'
import { greatCircleMeters, scaleBarFor, type ScaleBar } from './map-scale'

const key = 'pgmaps.mapScale'
const listeners = new Set<() => void>()
function readScale() {
  try {
    return scaleSettings(JSON.parse(localStorage.getItem(key) ?? 'null'))
  } catch {
    return defaultScale
  }
}
let current = readScale()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function save(settings: ScaleSettings) {
  current = settings
  try {
    localStorage.setItem(key, JSON.stringify(settings))
  } catch {
    // Keep the preference for this page when storage is unavailable.
  }
  for (const listener of listeners) listener()
}

const corners = {
  'bottom-left':
    'bottom-[calc(var(--map-timeline-height,0px)_+_var(--map-bottom-left-controls-height,0px)_+_0.5rem)] left-2 workspace-mobile:bottom-[calc(var(--map-mobile-sheet-visible-height,0px)_+_var(--map-safe-bottom-offset,0px)_+_var(--map-timeline-height,0px)_+_max(0.75rem,var(--map-legend-stack-height,0px)_+_0.5rem,var(--map-bottom-left-controls-height,0px)_+_0.5rem))]',
  'bottom-right':
    'bottom-[calc(var(--map-timeline-height,0px)_+_var(--map-legend-panel-visible-height,0px)_+_var(--map-bottom-right-controls-height,0px)_+_0.5rem)] right-2 workspace-mobile:bottom-[calc(var(--map-mobile-sheet-visible-height,0px)_+_var(--map-safe-bottom-offset,0px)_+_var(--map-timeline-height,0px)_+_var(--map-legend-panel-visible-height,0px)_+_var(--map-bottom-right-controls-height,0px)_+_0.5rem)]',
}
type Props = {
  position?: keyof typeof corners
  maxWidth?: number
  hideAbovePitch?: number
  className?: string
}

const useScaleSettings = () =>
  useSyncExternalStore(
    subscribe,
    () => current,
    () => defaultScale,
  )

/** Measure the same mid-screen span as MapLibre Native, even on rotated maps. */
export function MapScaleBar({
  position = 'bottom-left',
  maxWidth = defaultScaleWidth,
  hideAbovePitch,
  className,
}: Props) {
  const { map, isLoaded } = useMap()
  const [metric, setMetric] = useState<ScaleBar | null>(null)
  useEffect(() => {
    if (!map || !isLoaded) return
    function measure() {
      if (!map) return
      const sample = scaleSample(mapSize(map).height, map.getPitch(), maxWidth, hideAbovePitch)
      if (!sample) {
        setMetric(null)
        return
      }
      const span = greatCircleMeters(map.unproject(sample.start), map.unproject(sample.end))
      setMetric(scaleBarFor(span / sample.width, sample.width))
    }
    measure()
    map.on('move', measure)
    map.on('resize', measure)
    return () => {
      map.off('move', measure)
      map.off('resize', measure)
    }
  }, [map, isLoaded, maxWidth, hideAbovePitch])
  if (!isLoaded || !map) return null
  return <ScaleControl metric={metric} position={position} maxWidth={maxWidth} className={className} />
}

/** Told how many metres of ground are across one of the picture's pixels. */
export type PictureScale = (metresPerPixel: number) => void

/**
 * The same scale, units and menu for a picture no `Map` draws: a three.js scene or a canvas with a level view. The
 * picture calls the `ref` with its scale whenever it is drawn, so a zoom renders the bar and not the page.
 */
export function PictureScaleBar({
  ref,
  position = 'bottom-left',
  maxWidth = defaultScaleWidth,
  className,
}: Omit<Props, 'hideAbovePitch'> & { ref: Ref<PictureScale> }) {
  const [metresPerPixel, setScale] = useState(0)
  useImperativeHandle(ref, () => setScale, [])
  const metric = metresPerPixel > 0 ? scaleBarFor(metresPerPixel, maxWidth) : null
  return <ScaleControl metric={metric} position={position} maxWidth={maxWidth} className={className} />
}

function ScaleControl({
  metric,
  position,
  maxWidth,
  className,
}: {
  metric: ScaleBar | null
  position: keyof typeof corners
  maxWidth: number
  className?: string
}) {
  const settings = useScaleSettings()
  const bar = scaleReading(metric, settings.unit, scaleBarFor, maxWidth)
  if (!bar) return null
  const items: ActionMenuItem[] = []
  for (const group of scaleGroups(settings, save)) {
    if (items.length) items.push({ id: 'divider', type: 'separator' })
    items.push({ id: group.id, type: 'label', label: group.label })
    for (const choice of group.choices) {
      items.push({
        id: choice.id,
        label: choice.label,
        checked: choice.selected,
        radio: true,
        onSelect: choice.onPress,
        preview: 'preview' in choice ? <ScaleMark design={choice.preview} pixels={56} /> : undefined,
      })
    }
  }
  return (
    <div
      data-map-chrome=""
      data-map-scale={bar.meters}
      className={cn(
        'absolute pointer-events-auto text-foreground',
        MAP_CHROME_SURFACE.control,
        MAP_OVERLAY_Z.controls,
        corners[position],
        className,
      )}
    >
      <ActionMenu
        label={'Map scale, ' + bar.label}
        items={items}
        align={position === 'bottom-left' ? 'start' : 'end'}
        width={280}
        openOnContextMenu
        triggerClassName="flex h-full min-h-7 touch:min-h-9 cursor-pointer flex-col items-center justify-center rounded-md px-2 py-1 text-3xs leading-3 tabular-nums hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        trigger={
          <>
            <span className="whitespace-nowrap">{bar.label}</span>
            <ScaleMark design={settings.style} pixels={bar.pixels} />
          </>
        }
      />
    </div>
  )
}

function ScaleMark({ design, pixels }: { design: ScaleSettings['style']; pixels: number }) {
  return design === 'line' ? (
    <span className="mt-0.5 block h-1.5 border-x-2 border-b-2 border-foreground" style={{ width: pixels }} />
  ) : (
    <span className="mt-0.5 flex h-1.5 border border-foreground bg-background" style={{ width: pixels }}>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="flex-1 odd:bg-foreground" />
      ))}
    </span>
  )
}
