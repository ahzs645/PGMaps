import { useEffect } from 'react'
import { Route } from 'lucide-react'
import { Atom } from 'effect/reactivity'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { MapMarker, MarkerContent, MapRoute } from '@/components/ui/map'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import type { LoopPlanner } from '@/components/map/useLoopPlanner'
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

export function LoopLine({ planner: { loop, selected, excluded, included } }: { planner: LoopPlanner }) {
  return (
    <>
      {loop &&
        loopStrokes.map((stroke) => (
          <MapRoute key={stroke.id} {...stroke} coordinates={loop.path} opacity={1} interactive={false} />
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

export function LoopBar({ planner: p }: { planner: LoopPlanner }) {
  return (
    <div className="border-b px-3 py-1">
      <div className="mx-auto max-w-lg">
        {!p.selected && p.loop && (
          <div className="flex flex-wrap items-center justify-center gap-1">
            <Button variant="ghost" onClick={() => p.setOpen(true)}>
              <span className="flex flex-col text-xs">
                <strong>{p.updating ? updatingLoop : loopSummary(p.loop)}</strong>
                <span className="text-muted-foreground">{loopStartLabel(p.loop, p.start)}</span>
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

export function LoopPlan({ planner: p, onOpen }: { planner: LoopPlanner; onOpen(): void }) {
  const [, run] = useOwnedRun(loopAtom)
  const { request, loop, limits } = p
  useEffect(() => {
    if (!request) return
    run(request)
    return () => run(Atom.Reset)
  }, [request, run])
  return (
    <Popover
      open={p.open}
      onOpenChange={(open) => {
        if (open) onOpen()
        p.setOpen(open)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          size="icon"
          variant={loop ? 'secondary' : 'ghost'}
          title={loop ? loopSummary(loop) : 'Plan a loop'}
          aria-label="Plan a loop"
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
        <h2 className="font-semibold">Plan a loop</h2>
        <SegmentedControl label="Start near" options={loopStarts} value={p.start} onChange={p.chooseStart} />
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
                  <span>{loopStartLabel(loop, p.start)}</span>
                </div>
              </div>
            )}
            <SectionEdit planner={p} />
          </>
        ) : (
          <>
            <div className="flex gap-2">
              <Button variant="outline" disabled={!!request} onClick={p.pickOnMap}>
                Pick trail on map
              </Button>
              <Button className="flex-1" disabled={!!request} onClick={p.plan}>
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
      </PopoverContent>
    </Popover>
  )
}
