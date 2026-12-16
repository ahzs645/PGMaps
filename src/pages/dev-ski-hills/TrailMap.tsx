import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { LIFT_COLOR, pointAlong, ROUTE_COLOR, SkiMapView, difficultyStyle, type Vec2 } from '@hart-ski-hill'
import '@hart-ski-hill/map.css'
import { Maximize, Minus, Plus } from 'lucide-react'
import { useWorkspace, useWorkspaceInteractions } from '@pgmaps/geo-toolkit/workspace/workspace-context'
import { watchVisibleMapArea } from '@/components/map/visibleMapArea'
import { Button } from '@/components/ui/button'
import { MapControlButton } from '@/components/ui/map-control-button'
import { MapOverlayRoot } from '@/components/ui/map-overlays'
import { LegendItem, MapLegendPanel } from '@/components/ui/map-panels'
import { cn } from '@/lib/utils'
import type { RoutePlan } from './routePlan'
import { RATINGS, type Rating, type SkiItem } from './skiHill'
import type { WinterHill } from './winterHill'

const ZOOM_STEP = 1.35

/** The drawn winter map. The page's list, filters and choice drive it as they do the terrain map. */
export function TrailMap({
  winter,
  selectedId,
  shown,
  plan,
  cursor,
  routeCursor,
  hideLegend,
  onSelect,
}: {
  winter: WinterHill
  selectedId: string | null
  /** What the list shows; the map draws the rest faint. */
  shown: readonly SkiItem[]
  plan: RoutePlan
  /** A longitude and latitude to mark. */
  cursor: [number, number] | null
  /** A share of the way along the route to mark. */
  routeCursor: number | null
  hideLegend: boolean
  onSelect: (itemId: string | null) => void
}) {
  const stage = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<SkiMapView | null>(null)
  const workspace = useWorkspace()
  const interactions = useWorkspaceInteractions()
  const { hill } = winter

  const pressed = useRef<(point: Vec2, drawnId: string | null) => void>(() => {})
  useEffect(() => {
    pressed.current = (point, drawnId) => {
      if (plan.picking) plan.pick(point)
      else onSelect(drawnId ? winter.itemOf(drawnId) : null)
    }
  })

  useEffect(() => {
    const element = stage.current
    if (!element) return
    const map = new SkiMapView(element, hill, {
      onClick: (point, feature) => pressed.current(point, feature?.id ?? null),
      onHover: (feature) => map.setHighlight(feature?.id ?? null),
    })
    // The legend has the right corner.
    map.setLayers({ scaleSide: 'left' })
    setView(map)
    return () => {
      setView(null)
      map.destroy()
    }
  }, [hill])

  useEffect(() => {
    const element = stage.current
    if (!view || !element) return
    const area = watchVisibleMapArea({ getContainer: () => element }, workspace?.root, interactions, () =>
      view.setInsets(area.insets()),
    )
    view.setInsets(area.insets())
    return area.stop
  }, [view, workspace?.root, interactions])

  useEffect(() => {
    if (!view) return
    const ids = selectedId ? winter.drawn(selectedId) : []
    view.setSelected(ids)
    if (!ids.length) return
    // After the phone's card has said how much of the map it takes.
    const timer = setTimeout(() => view.reveal(ids[0]), 120)
    return () => clearTimeout(timer)
  }, [view, winter, selectedId])

  useEffect(() => {
    const kept = new Set(shown.flatMap((item) => winter.drawn(item.id)))
    view?.setFaded([...hill.runs, ...hill.lifts].map((f) => f.id).filter((id) => !kept.has(id)))
  }, [view, winter, hill, shown])

  const { open, route, start, finish } = plan
  useEffect(() => {
    view?.setRoute(route)
    view?.setMarkers(open ? { start: start?.point, end: finish?.point } : {})
  }, [view, open, route, start, finish])

  useEffect(() => {
    view?.setCursor(
      cursor
        ? hill.projection.toLocal(cursor[0], cursor[1])
        : route && routeCursor != null
          ? pointAlong(route.geometry, routeCursor)
          : null,
    )
  }, [view, hill, cursor, route, routeCursor])

  const ratings = RATINGS.filter((r) => hill.runs.some((run) => run.difficulty === r.id))
  const color = (rating: Rating) => difficultyStyle(rating).color
  return (
    <MapOverlayRoot
      initializeVariables={false}
      className="overflow-hidden"
      // The credit's height, which the legend sits above as it does on the terrain map.
      style={{ '--map-bottom-right-controls-height': '1.25rem' } as CSSProperties}
    >
      <div ref={stage} className={cn('absolute inset-0', plan.picking && 'is-picking')} />
      <div className="absolute right-2 top-[calc(var(--map-mobile-toolbar-height,0px)_+_0.5rem)] z-10 flex flex-col gap-1.5">
        <MapControlButton label="Zoom in" onClick={() => view?.zoomBy(ZOOM_STEP)}>
          <Plus className="size-4" aria-hidden="true" />
        </MapControlButton>
        <MapControlButton label="Zoom out" onClick={() => view?.zoomBy(1 / ZOOM_STEP)}>
          <Minus className="size-4" aria-hidden="true" />
        </MapControlButton>
        <MapControlButton label="Show the whole hill" onClick={() => view?.fitView()}>
          <Maximize className="size-4" aria-hidden="true" />
        </MapControlButton>
      </div>
      <p className="absolute bottom-[var(--map-mobile-sheet-visible-height,0px)] right-0 z-10 bg-background/80 px-1.5 py-0.5 text-2xs text-foreground workspace-desktop:bottom-0">
        ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="hover:underline">
          OpenStreetMap contributors
        </a>
        , LiDARBC, NRCan
      </p>
      {plan.picking && (
        <div
          role="status"
          className="absolute left-1/2 top-[calc(var(--map-mobile-toolbar-height,0px)_+_0.5rem)] z-10 flex w-max max-w-[calc(100%-7rem)] -translate-x-1/2 items-center gap-2 rounded-md border border-border bg-background py-1 pl-3 pr-1 text-sm shadow-sm"
        >
          Choose the {plan.picking} on the map
          <Button size="sm" variant="ghost" onClick={() => plan.setPicking(null)}>
            Cancel
          </Button>
        </div>
      )}
      {!hideLegend && (
        <MapLegendPanel title="Legend" width="fit" collapsible defaultCollapsed="mobile">
          {ratings.map((r) => (
            <LegendItem
              key={r.id}
              // With the white edge it has on the map, or black is lost on a dark panel.
              swatch={
                <span
                  className="block h-1 w-4 rounded-full ring-1 ring-white"
                  style={{ backgroundColor: color(r.id) }}
                />
              }
              color={color(r.id)}
              label={r.label}
            />
          ))}
          <LegendItem swatchShape="line" color={LIFT_COLOR} label="Lift" />
          {route && <LegendItem swatchShape="line" color={ROUTE_COLOR} label="Planned route" />}
          <LegendItem swatchShape="dashed-line" color="#285d8f" label="Ski area boundary" />
        </MapLegendPanel>
      )}
    </MapOverlayRoot>
  )
}
