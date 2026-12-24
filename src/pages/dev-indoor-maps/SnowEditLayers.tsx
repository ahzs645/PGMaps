import { useMemo } from 'react'
import { useAtom } from '@effect/atom-react'
import { ListChecks, RouteIcon, Snowflake, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MapLineLayer } from '@/components/ui/map-layers'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { cn } from '@/lib/utils'
import { apart, current, nearestOn, type PathDesk } from './pathDraft'
import { snowColours, snowLines, type SnowEnd } from './snow'
import { endPlace, snowPoints, snowRoute, snowRoutes, spanLines, spanSnow } from './snowDraft'
import type { PickItem } from './state/editorView'
import { pathToolAtom } from './state/paths'
import type { XY } from './walking'

const chosenColour = '#ea580c'
const idle = '#94a3b8'
const lines = (rows: { id: string; at: XY[] }[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: rows.map(({ id, at }) => ({
    type: 'Feature',
    properties: { id },
    geometry: { type: 'LineString', coordinates: at },
  })),
})
const nothing = () => undefined

/** The priorities as they are now, on the editor's own straight lines. */
export function useSnowLines(desk: PathDesk, nameOf: (id: string) => string) {
  return useMemo(
    () =>
      snowLines(
        { walks: current(desk), curves: new Map(), nameOf },
        desk.edits.snow ?? { walks: {}, sections: {} },
        desk.roads,
        nothing,
      ),
    // Its name only shows where the lines answer a tap, which they do not here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [desk.edits, desk.roads, desk.walks],
  )
}

/** The map while snow clearing is set: paths, roads and walks to choose from, and the points a section runs between. */
export function SnowEditLayers({
  desk,
  nameOf,
  pixel,
  offer,
  onChoose,
}: {
  desk: PathDesk
  nameOf: (id: string) => string
  /** Metres to one pixel now. */
  pixel: () => number
  offer: (items: PickItem[], at: XY | null, only: () => void) => void
  onChoose: () => void
}) {
  const [tool, setTool] = useAtom(pathToolAtom)
  const { join, show } = tool
  const { id, from, to, section } = tool.snow ?? {}
  const routes = useMemo(() => snowRoutes(desk, nameOf), [desk, nameOf])
  const route = id ? snowRoute(desk, id, nameOf) : undefined
  const all = useMemo(() => routes.map((r) => ({ ...r, places: spanLines(desk, r) })), [routes, desk])
  const tappable = useMemo(() => lines(all.flatMap(({ id, places }) => places.map((at) => ({ id, at })))), [all])
  // The paths are drawn already. The roads and the other walks only show here.
  const others = useMemo(
    () => lines(all.flatMap(({ id, kind, places }) => (kind === 'Path' ? [] : places.map((at) => ({ id, at }))))),
    [all],
  )
  const span = from !== undefined && to !== undefined ? { from, to } : undefined
  const chosen = route
    ? lines(
        spanLines(desk, route, section ? (span ?? { from, to: from }) : undefined).map((at) => ({ id: route.id, at })),
      )
    : lines([])
  const priority = route && span && spanSnow(desk, route, span)

  function pick(end: SnowEnd) {
    if (!id || end === from || end === to) return
    // The first tap is the start. Any after it is where the section ends, until that is right.
    const next = from === undefined ? { from: end } : { from, to: end }
    setTool({ join, show, snow: { id, section: true, ...next } })
    if (from !== undefined) onChoose()
  }
  function tap(tapped: string, at: XY | null) {
    if (route && section) {
      if (!at) return
      const points = snowPoints(desk, route).map(({ end }) => ({
        end,
        away: apart(desk, endPlace(desk, route.id, end)!, at),
      }))
      const nearest = points.sort((a, b) => a.away - b.away)[0]
      return nearest && pick(nearest.end)
    }
    const open = (one: string) => {
      setTool({ join, show, snow: { id: one } })
      onChoose()
    }
    const metres = pixel()
    const under = at
      ? all
          .flatMap((r) => {
            const away = Math.min(
              ...r.places.flatMap((line) => line.slice(1).map((end, i) => nearestOn(desk, at, line[i], end).away)),
            )
            return away <= 12 * metres ? [{ ...r, away }] : []
          })
          .sort((a, b) => a.away - b.away)
      : []
    const meant = under.filter(({ away }) => away <= under[0].away + 4 * metres)
    offer(
      meant.map((r) => ({
        id: r.id,
        kind: r.kind,
        name: r.name,
        detail: r.kind + ' · ' + r.id,
        icon: r.kind === 'Road' ? RouteIcon : Snowflake,
        open: () => open(r.id),
      })),
      at,
      () => open(meant[0]?.id ?? tapped),
    )
  }
  return (
    <>
      <MapLineLayer
        data={others}
        layerOrder={19}
        color={idle}
        width={3}
        opacity={0.9}
        sourceTolerance={0}
        interactive={false}
      />
      <MapLineLayer
        data={chosen}
        layerOrder={22}
        color={chosenColour}
        width={16}
        opacity={0.55}
        sourceTolerance={0}
        interactive={false}
      />
      <MapLineLayer
        data={tappable}
        layerOrder={42}
        sourceTolerance={0}
        color="#000000"
        width={15}
        opacity={0}
        onFeatureClick={(tapped, { lngLat }) => tap(tapped, lngLat)}
      />
      {/* A phone's panel is away while the points are tapped. */}
      {route && section && !span && (
        <div
          data-map-chrome
          className="absolute inset-x-2 bottom-2 z-40 space-y-2 rounded-lg border bg-background p-3 text-sm text-foreground shadow-lg md:hidden"
        >
          <p role="status">
            {from === undefined ? 'Tap the point where the section starts.' : 'Tap the point where it ends.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={onChoose}>
              <ListChecks /> Choose from a list
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setTool({ join, show, snow: { id: route.id } })}>
              <X /> Cancel
            </Button>
          </div>
        </div>
      )}
      {route &&
        section &&
        snowPoints(desk, route).map(({ end }, i) => {
          const at = endPlace(desk, route.id, end)!
          const on = end === from || end === to
          return (
            <MapMarker key={end} longitude={at[0]} latitude={at[1]}>
              <MarkerContent>
                <button
                  type="button"
                  aria-label={
                    (end === from ? 'Section starts at point ' : end === to ? 'Section ends at point ' : 'Point ') +
                    (i + 1)
                  }
                  aria-pressed={on}
                  data-testid="snow-point"
                  className={cn(
                    'block rounded-full border-2 border-white shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    on ? 'size-6 ring-2 ring-foreground' : 'size-3.5',
                  )}
                  style={{
                    backgroundColor: typeof priority === 'number' && on ? snowColours[priority].line : chosenColour,
                  }}
                  onClick={(e) => {
                    e.stopPropagation()
                    pick(end)
                  }}
                />
              </MarkerContent>
            </MapMarker>
          )
        })}
    </>
  )
}
