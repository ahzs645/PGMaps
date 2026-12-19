import { useMemo } from 'react'
import { ArrowUpDown, ChevronDown, Footprints, MapPin, Snowflake } from 'lucide-react'
import { formatDuration, MUNTER_RATES } from '@pgmaps/geo-toolkit/calculations'
import { TrailProfile } from '@/components/map/TrailProfile'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { StatGroup } from '@/components/ui/stat-group'
import { StyledSelect } from '@/components/ui/styled-select'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { cn } from '@/lib/utils'
import { RatingBadge } from './RatingBadge'
import { evenHeights, touringEstimate, type RouteEnd, type RoutePlan } from './routePlan'
import { LIFT_COLOR, metres, RATINGS, rise, ROUTE_COLOR } from './skiHill'
import type { WinterHill } from './winterHill'

const ENDS: ReadonlyArray<{ id: RouteEnd; label: string }> = [
  { id: 'start', label: 'Start' },
  { id: 'finish', label: 'Finish' },
]
const PICKED = 'picked'
const minutes = (seconds: number) =>
  seconds < 90 ? `${Math.round(seconds)} s` : `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`

const slopeText = (up: number) => (Math.abs(up) < 0.5 ? 'level' : `${rise(Math.abs(up))} ${up > 0 ? 'up' : 'down'}`)

/** The way from one place on the hill to another by run and lift, and a ride along it. */
export function RoutePlanner({
  winter,
  error,
  onRetry,
  plan,
  onSelect,
  onCursor,
  onRide,
}: {
  /** Null until its files are read, which begins when the planner is first opened. */
  winter: WinterHill | null
  error: string | null
  onRetry: () => void
  plan: RoutePlan
  onSelect: (itemId: string) => void
  /** Share of the way along the route a finger is at in the profile. */
  onCursor: (share: number | null) => void
  onRide: () => void
}) {
  const { resolvedTheme, forcedTheme } = useTheme()
  const { route } = plan
  const heights = useMemo(() => (route ? evenHeights(route.profile) : null), [route])
  const touring = useMemo(() => (route ? touringEstimate(route.profile) : null), [route])
  const groups = useMemo(
    () =>
      (['Hill', 'Runs', 'Lifts'] as const).map((group) => ({
        group,
        places: winter?.places.filter((place) => place.group === group) ?? [],
      })),
    [winter],
  )

  return (
    <SidebarSection
      title="Route planner"
      actions={
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={plan.open}
          aria-label={plan.open ? 'Close the route planner' : 'Open the route planner'}
          onClick={plan.toggle}
        >
          {plan.open ? 'Close' : 'Plan a route'}
          <ChevronDown className={cn('size-4 transition-transform', plan.open && 'rotate-180')} aria-hidden="true" />
        </Button>
      }
      className={plan.open ? undefined : 'py-2 [&>div]:mb-0'}
    >
      {plan.open && !winter && (
        <div className="pt-3">
          {error ? (
            <InlineAlert tone="error" title="Could not load the route planner">
              <p className="mb-2">{error}</p>
              <Button size="sm" variant="outline" onClick={onRetry}>
                Try again
              </Button>
            </InlineAlert>
          ) : (
            <p role="status" className="text-xs text-muted-foreground">
              Reading the hill’s runs and lifts…
            </p>
          )}
        </div>
      )}
      {plan.open && winter && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 space-y-2">
              {ENDS.map(({ id, label }) => (
                <div key={id} className="flex items-center gap-2">
                  <span className="w-11 shrink-0 text-xs text-muted-foreground">{label}</span>
                  <div className="min-w-0 flex-1">
                    <StyledSelect
                      aria-label={label}
                      value={plan[id]?.place ?? PICKED}
                      onChange={(event) => plan.choose(id, event.target.value)}
                    >
                      {plan[id]?.place == null && (
                        <option value={PICKED} disabled>
                          Point on the map
                        </option>
                      )}
                      {groups.map(({ group, places }) => (
                        <optgroup key={group} label={group}>
                          {places.map((place) => (
                            <option key={place.id} value={place.id}>
                              {place.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </StyledSelect>
                  </div>
                  <Button
                    size="icon"
                    variant={plan.picking === id ? 'default' : 'outline'}
                    aria-label={`Pick the ${label.toLowerCase()} on the map`}
                    title={`Pick the ${label.toLowerCase()} on the map`}
                    aria-pressed={plan.picking === id}
                    onClick={() => plan.setPicking(plan.picking === id ? null : id)}
                  >
                    <MapPin className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Swap the start and finish"
              title="Swap the start and finish"
              onClick={plan.swap}
            >
              <ArrowUpDown className="size-4" aria-hidden="true" />
            </Button>
          </div>
          {plan.problem && <InlineAlert tone="warning">{plan.problem}</InlineAlert>}
          {route && heights && (
            <>
              <StatGroup
                variant="tiles"
                size="sm"
                columns={4}
                aria-label="The route"
                items={[
                  { label: 'Time', value: minutes(route.timeS), compact: true },
                  { label: 'Length', value: metres(route.lengthM) },
                  { label: 'Down', value: rise(route.descentM) },
                  { label: 'Up', value: rise(route.ascentM) },
                ]}
              />
              <TrailProfile
                samples={heights}
                distance={route.lengthM}
                dark={(forcedTheme ?? resolvedTheme) === 'dark'}
                color={ROUTE_COLOR}
                onScrub={async (reading) => onCursor(reading?.fraction ?? null)}
              />
              {touring && (
                <section aria-labelledby="ski-route-touring" className="space-y-1.5">
                  <h3 id="ski-route-touring" className="text-xs font-medium text-foreground">
                    On skins, without the lifts
                  </h3>
                  <StatGroup
                    variant="tiles"
                    size="sm"
                    columns={3}
                    aria-label="The route on skins"
                    items={[
                      { label: 'Time', value: formatDuration(touring.hours), compact: true },
                      { label: 'Up', value: rise(touring.ascentMeters) },
                      { label: 'Down', value: rise(touring.descentMeters) },
                    ]}
                  />
                  <p className="text-xs text-muted-foreground">
                    Munter method estimate: every climb skinned at {MUNTER_RATES['ski-tour']} units an hour, lift lines
                    included, and every descent skied at {MUNTER_RATES['ski-descent']} (a unit is 1 km, 100 m up or 200
                    m down). No breaks, route finding or conditions. A resort sets its own rules for going uphill.
                  </p>
                </section>
              )}
              <ol className="-mx-4 divide-y divide-border border-y border-border">
                {route.steps.map((step, i) => {
                  const item = step.featureId ? winter.itemOf(step.featureId) : null
                  return (
                    <li key={i}>
                      <ResultRow
                        title={step.name}
                        subtitle={[metres(step.lengthM), slopeText(step.elevationDeltaM)].filter(Boolean).join(' · ')}
                        leading={
                          step.kind === 'run' ? (
                            <RatingBadge
                              rating={RATINGS.find((r) => r.id === step.difficulty)?.id ?? null}
                              className="mt-0.5 size-4"
                              spoken
                            />
                          ) : step.kind === 'lift' ? (
                            <span className="mt-2 block h-1 w-4 rounded-full" style={{ backgroundColor: LIFT_COLOR }} />
                          ) : (
                            <Footprints className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
                          )
                        }
                        trailing={minutes(step.timeS)}
                        disabled={!item}
                        onClick={() => item && onSelect(item)}
                      />
                    </li>
                  )
                })}
              </ol>
              <Button size="sm" className="w-full" onClick={onRide}>
                <Snowflake className="size-4" aria-hidden="true" />
                Ride this route
              </Button>
            </>
          )}
        </div>
      )}
    </SidebarSection>
  )
}
