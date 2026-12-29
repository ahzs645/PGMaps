import type { RatingId } from '@/lib/mapApps/trailRatings'
import { useEffect } from 'react'
import { Route } from 'lucide-react'
import { Atom } from 'effect/reactivity'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { MapMarker, MarkerContent, MapRoute } from '@/components/ui/map'
import { ResultRow } from '@/components/ui/result-list'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import type { LoopPlanner } from '@/components/map/useLoopPlanner'
import { routeSorts } from '@/lib/mapApps/trailRoutes'
import {
  hikingLocation,
  locationUnavailable,
  loopNote,
  loopHint,
  loopPickHint,
  updatingLoop,
  loopStarts,
  loopTargets,
  loopSummary,
  loopTrailLabel,
  loopStartLabel,
  loopStrokes,
  loopColour,
  loopExcluded,
  loopIncluded,
  loopHighlight,
  sectionLabel,
  placeColours,
  placeHints,
  planModes,
  routeClimb,
  routeGaps,
  routeHint,
  routeNote,
  routeOtherColour,
  routeRating,
  routeSummary,
  type Place,
  type PlaceRole,
} from '@/lib/mapApps/loopSuggestion'
import { loopAtom } from './state/web'

export async function locateHiker() {
  if (!navigator.geolocation) throw Error(locationUnavailable)
  const point = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, () => reject(Error(locationUnavailable)), {
      enableHighAccuracy: true,
      maximumAge: 15000,
      timeout: 8000,
    })
  })
  return hikingLocation(
    { lon: point.coords.longitude, lat: point.coords.latitude, accuracyM: point.coords.accuracy, at: point.timestamp },
    Date.now(),
  )
}

const placeLabels: Record<PlaceRole, string> = { start: 'Walk start', end: 'Destination' }
function PlaceMarker({ role, point }: { role: PlaceRole; point: Place['point'] }) {
  return (
    <MapMarker longitude={point[0]} latitude={point[1]} className="pointer-events-none">
      <MarkerContent>
        <div
          role="img"
          aria-label={placeLabels[role]}
          className={`size-4 border-2 border-white shadow ${role === 'start' ? 'rounded-full' : 'rounded-[3px]'}`}
          style={{ backgroundColor: placeColours[role] }}
        />
      </MarkerContent>
    </MapMarker>
  )
}

export function LoopLine({ planner: p }: { planner: LoopPlanner }) {
  const { loop, route, routes, selected, excluded, included, from, to } = p
  const line = route ?? loop
  return (
    <>
      {/* Every option stays drawn under the chosen one, so switching never reorders the layers. */}
      {routes.map((option) => (
        <MapRoute
          key={option.id}
          id={'route-option-' + option.id}
          coordinates={option.path}
          width={4}
          color={routeOtherColour}
          opacity={0.85}
          interactive={false}
        />
      ))}
      {line &&
        loopStrokes.map((stroke) => (
          <MapRoute key={stroke.id} {...stroke} coordinates={line.path} opacity={1} interactive={false} />
        ))}
      {included.map((part) => (
        <MapRoute
          key={part.edges[0]}
          id={'loop-via-' + part.edges[0]}
          coordinates={part.path}
          width={6}
          color={loopIncluded}
          opacity={1}
          interactive={false}
        />
      ))}
      {excluded.map((part) => (
        <MapRoute
          key={part.edges[0]}
          id={'loop-avoid-' + part.edges[0]}
          coordinates={part.path}
          width={5}
          color={loopExcluded}
          dashArray={[1.5, 1]}
          opacity={1}
          interactive={false}
        />
      ))}
      {selected && (
        <MapRoute
          id="loop-selected"
          coordinates={selected.path}
          width={7}
          color={loopHighlight}
          opacity={1}
          interactive={false}
        />
      )}
      {!loop && (from || route) && <PlaceMarker role="start" point={from?.point ?? route!.path[0]} />}
      {to && <PlaceMarker role="end" point={to.point} />}
      {loop && (
        <MapMarker longitude={loop.path[0][0]} latitude={loop.path[0][1]} className="pointer-events-none">
          <MarkerContent>
            <div
              role="img"
              aria-label="Loop start and finish"
              className="size-4 rounded-full border-2 border-white shadow"
              style={{ backgroundColor: loopColour }}
            />
          </MarkerContent>
        </MapMarker>
      )}
    </>
  )
}

function LoopChoices({ planner: p }: { planner: LoopPlanner }) {
  return p.choices.length > 1 ? (
    <SegmentedControl label="Loop options" size="sm" value={String(p.index)} options={p.choices} onChange={p.choose} />
  ) : null
}

function SectionEdit({ planner: p }: { planner: LoopPlanner }) {
  if (p.selected)
    return (
      <div className="flex flex-wrap items-center justify-between gap-1 text-sm">
        <strong className="min-w-0 flex-1 truncate">{sectionLabel(p.selected)}</strong>
        <Button size="sm" variant="ghost" onClick={p.cancelSelection}>
          Cancel
        </Button>
        <div className="flex w-full gap-2">
          {p.canExclude && (
            <Button size="sm" variant="outline" onClick={p.exclude}>
              Exclude section
            </Button>
          )}
          <Button className="flex-1" size="sm" onClick={p.marked ? p.remove : p.include}>
            {p.marked ? 'Remove choice' : 'Include trail'}
          </Button>
        </div>
      </div>
    )
  if (p.picking)
    return (
      <div className="flex items-center gap-2 text-sm">
        <span aria-live="polite">{p.error || loopPickHint}</span>
        <Button className="ml-auto" size="sm" variant="ghost" onClick={p.clear}>
          Cancel
        </Button>
      </div>
    )
  return (
    <>
      {p.noMatch ? (
        <p role="alert" className="text-sm">
          {p.updating ? updatingLoop : p.noMatchMessage}
        </p>
      ) : null}
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {p.canUndo ? (
          <>
            <span>{p.editSummary}</span>
            <Button size="sm" variant="outline" onClick={p.undo}>
              Undo
            </Button>
          </>
        ) : (
          <span>{loopHint}</span>
        )}
        <Button className="ml-auto" size="sm" variant="ghost" onClick={p.clear}>
          Clear loop
        </Button>
      </div>
    </>
  )
}

function PlacingHint({ planner: p }: { planner: LoopPlanner }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span aria-live="polite">{placeHints[p.placing!]}</span>
      <Button className="ml-auto" size="sm" variant="ghost" onClick={p.cancelPlacing}>
        Cancel
      </Button>
    </div>
  )
}

function RouteBar({ planner: p }: { planner: LoopPlanner }) {
  if (!p.route) return null
  return (
    <div className="flex flex-wrap items-center justify-center gap-1">
      <Button variant="ghost" onClick={() => p.setOpen(true)}>
        <span className="flex flex-col text-xs">
          <strong>{routeSummary(p.route)}</strong>
          <span className="text-muted-foreground">{routeClimb(p.route)}</span>
        </span>
      </Button>
      <Button size="sm" variant="outline" onClick={() => p.setOpen(true)}>
        {p.routes.length > 1 ? p.routes.length + ' options' : 'Details'}
      </Button>
      <Button size="sm" variant="ghost" onClick={p.clear}>
        Clear
      </Button>
    </div>
  )
}

/** Shown under the toolbar while the planner is out of the way of the map. */
export function LoopBar({ planner: p }: { planner: LoopPlanner }) {
  if (p.placing || p.route)
    return (
      <div className="border-b px-3 py-1">
        <div className="mx-auto max-w-lg">{p.placing ? <PlacingHint planner={p} /> : <RouteBar planner={p} />}</div>
      </div>
    )
  return (
    <div className="border-b px-3 py-1">
      <div className="mx-auto max-w-lg">
        {!p.selected && p.loop && (
          <div className="flex flex-wrap items-center justify-center gap-1">
            <Button variant="ghost" onClick={() => p.setOpen(true)}>
              <span className="flex flex-col text-xs">
                <strong>{p.updating ? updatingLoop : loopSummary(p.loop)}</strong>
                <span className="text-muted-foreground">{loopStartLabel(p.loop)}</span>
              </span>
            </Button>
            <LoopChoices planner={p} />
          </div>
        )}
        <SectionEdit planner={p} />
      </div>
    </div>
  )
}

function PlaceRow({ planner: p, role, place }: { planner: LoopPlanner; role: PlaceRole; place?: Place }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="w-20 shrink-0 text-muted-foreground">{role === 'start' ? 'Start' : 'Destination'}</span>
      <span className="min-w-0 flex-1 truncate">{place?.name ?? 'Not chosen'}</span>
      <Button
        size="sm"
        variant="outline"
        aria-label={(place ? 'Change ' : 'Choose ') + (role === 'start' ? 'start' : 'destination')}
        onClick={() => p.choosePlace(role)}
      >
        {place ? 'Change' : 'Choose on map'}
      </Button>
    </div>
  )
}

function RouteChoices({ planner: p, rating }: { planner: LoopPlanner; rating: RatingId }) {
  const { route } = p
  if (!route)
    return (
      <>
        <Button className="w-full" disabled={!!p.request || !!p.missing} onClick={p.findRoutes}>
          {p.request ? 'Finding…' : 'Find routes'}
        </Button>
        <p className="text-xs text-muted-foreground">{routeNote}</p>
      </>
    )
  const gaps = routeGaps(route)
  return (
    <>
      {p.routes.length > 1 && (
        <SegmentedControl label="Sort routes" size="sm" options={routeSorts} value={p.sort} onChange={p.chooseSort} />
      )}
      <div role="group" aria-label="Routes" className="divide-y border-y">
        {p.routes.map((option) => (
          <ResultRow
            key={option.id}
            title={routeSummary(option)}
            subtitle={[routeClimb(option), routeRating(option, rating)].filter(Boolean).join(' · ')}
            meta={option.names.slice(0, 3).join(', ') + (option.names.length > 3 ? '…' : '')}
            selected={option === route}
            onClick={() => p.chooseRoute(option)}
          />
        ))}
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {p.routes.length > 1 && <span>{routeHint}</span>}
        <Button className="ml-auto" size="sm" variant="ghost" onClick={p.clear}>
          Clear
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {gaps && gaps + ' '}
        {routeNote}
      </p>
    </>
  )
}

export function LoopPlan({ planner: p, rating, onOpen }: { planner: LoopPlanner; rating: RatingId; onOpen(): void }) {
  const [, run] = useOwnedRun(loopAtom)
  const { request, loop, route } = p
  useEffect(() => {
    if (!request) return
    run(request)
    return () => run(Atom.Reset)
  }, [request, run])
  return (
    <Popover
      open={p.open && !p.placing}
      onOpenChange={(open) => {
        if (open) onOpen()
        p.setOpen(open)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          size="icon"
          variant={loop || route ? 'secondary' : 'ghost'}
          title={loop ? loopSummary(loop) : route ? routeSummary(route) : 'Plan a walk'}
          aria-label="Plan a walk"
        >
          <Route />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="max-h-[70dvh] w-80 max-w-[calc(100vw-1rem)] space-y-3 overflow-y-auto p-4"
        onInteractOutside={(event) => {
          if (event.target instanceof Element && event.target.closest('.maplibregl-canvas')) event.preventDefault()
        }}
      >
        <h2 className="font-semibold">Plan a walk</h2>
        <SegmentedControl label="Kind of walk" options={planModes} value={p.mode} onChange={p.chooseMode} />
        <SegmentedControl label="Start near" options={loopStarts} value={p.start} onChange={p.chooseStart} />
        {p.start === 'place' && <PlaceRow planner={p} role="start" place={p.from} />}
        {p.mode === 'route' ? (
          <>
            <PlaceRow planner={p} role="end" place={p.to} />
            {p.error && (
              <p role="alert" className="text-sm">
                {p.error}
              </p>
            )}
            <RouteChoices planner={p} rating={rating} />
          </>
        ) : (
          <LoopChoice planner={p} />
        )}
      </PopoverContent>
    </Popover>
  )
}

function LoopChoice({ planner: p }: { planner: LoopPlanner }) {
  const { request, loop, limits } = p
  return (
    <>
      <SegmentedControl label="Loop target" options={loopTargets} value={p.target} onChange={p.chooseTarget} />
      <div className="flex items-center gap-4 py-2">
        <Slider
          aria-label={p.target === 'time' ? 'Minutes' : 'Kilometres'}
          value={[p.value]}
          onValueChange={([v]) => p.change(v)}
          min={limits.min}
          max={limits.max}
          step={limits.step}
        />
        <span className="w-[4.5em] shrink-0 text-right text-sm font-medium whitespace-nowrap tabular-nums">
          {p.valueLabel}
        </span>
      </div>
      {p.error && (
        <p role="alert" className="text-sm">
          {p.error}
        </p>
      )}
      {loop || p.noMatch || p.selected ? (
        <>
          <LoopChoices planner={p} />
          {loop && (
            <div className="space-y-1 border-t pt-2 text-sm" aria-live="polite">
              <div className="flex flex-wrap justify-between gap-1">
                <strong>{p.updating ? updatingLoop : loopSummary(loop)}</strong>
                <span>{loopStartLabel(loop)}</span>
              </div>
            </div>
          )}
          <SectionEdit planner={p} />
        </>
      ) : (
        <>
          <div className="flex gap-2">
            <Button variant="outline" disabled={!!request || !!p.missing} onClick={p.pickOnMap}>
              Pick trail on map
            </Button>
            <Button className="flex-1" disabled={!!request || !!p.missing} onClick={p.plan}>
              {request ? 'Finding…' : 'Find loop'}
            </Button>
          </div>
        </>
      )}
      {loop ? (
        <DisclosureRow title={loopTrailLabel(loop)} className="border-t">
          {loop.names.length > 0 && (
            <ul className="divide-y text-sm">
              {loop.names.map((name) => (
                <li key={name} className="py-1 break-words">
                  {name}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">{loopNote}</p>
        </DisclosureRow>
      ) : (
        <p className="text-xs text-muted-foreground">{loopNote}</p>
      )}
    </>
  )
}
