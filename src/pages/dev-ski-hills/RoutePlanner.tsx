import { useMemo, useState } from 'react'
import { ArrowUpDown, BookmarkPlus, ChevronDown, Eye, Link2, Footprints, MapPin, Snowflake } from 'lucide-react'
import { formatDuration, MUNTER_RATES } from '@pgmaps/geo-toolkit/calculations'
import { RouteProfileChart } from '@/components/route-tools/RouteProfileChart'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { StatGroup } from '@/components/ui/stat-group'
import { StyledSelect } from '@/components/ui/styled-select'
import { Link, useLocation } from 'react-router-dom'
import { downloadText } from '@/lib/download'
import { useClipboardText } from '@/hooks/useClipboardText'
import { webLibrary } from '@/lib/library/web/indexedDbBackend'
import { cn } from '@/lib/utils'
import { RatingBadge } from './RatingBadge'
import { skiRouteItem } from './routeLibrary'
import { ENDS, PICKED, minutes, slopeText, routeToolsProfile, touringEstimate, type RoutePlan } from './routePlan'
import { LIFT_COLOR, metres, RATINGS, rise, ROUTE_COLOR } from './skiHill'
import type { WinterHill } from './winterHill'

/** The way from one place on the hill to another by run and lift, and a ride along it. */
export function RoutePlanner({
  hill,
  winter,
  error,
  onRetry,
  plan,
  onSelect,
  onCursor,
  onRide,
  onWatch,
  onSaveToField,
}: {
  /** The hill's name and id, for a route saved to the library. */
  hill: { name: string; id: string }
  /** Null until its files are read, which begins when the planner is first opened. */
  winter: WinterHill | null
  error: string | null
  onRetry: () => void
  plan: RoutePlan
  onSelect: (itemId: string) => void
  /** Share of the way along the route a finger is at in the profile. */
  onCursor: (share: number | null) => void
  onRide: () => void
  /** The same ride, with the rider going along the route by themselves. */
  onWatch: () => void
  onSaveToField?: (route: ReturnType<typeof skiRouteItem>) => void
}) {
  const { route } = plan
  const { copy } = useClipboardText()
  const { hash } = useLocation()
  const profile = useMemo(() => (route ? routeToolsProfile(route.profile, route.lengthM) : null), [route])
  const touring = useMemo(() => (route ? touringEstimate(route.profile) : null), [route])
  // What saving said, for the route it was said of.
  const [saved, setSaved] = useState<{ route: typeof route; text: string; link?: string } | null>(null)
  const share = async () => {
    try {
      const result = plan.share(hill.id, hill.name)
      if (result.kind === 'file') {
        downloadText(result.text, result.name, 'application/json')
        setSaved({ route, text: 'The full route was too large for a link. Send the downloaded PGMaps file.' })
        return
      }
      const copied = await copy(result.link)
      setSaved(
        copied
          ? { route, text: 'Route link copied.' }
          : { route, text: 'Copy the route link below.', link: result.link },
      )
    } catch (error) {
      setSaved({ route, text: error instanceof Error ? error.message : 'Could not share this route.' })
    }
  }
  const save = async (toField = false) => {
    if (!route || !winter) return
    try {
      const item = skiRouteItem({
        hill: hill.name,
        hillId: hill.id,
        start: plan.start?.label ?? 'Start',
        finish: plan.finish?.label ?? 'Finish',
        line: route.geometry.map(winter.placeOf),
        colour: ROUTE_COLOR,
      })
      if (toField && onSaveToField) return onSaveToField(item)
      const [result] = await webLibrary().save([item], { dedupe: true })
      setSaved({ route, text: result.existing ? 'Already in your library.' : 'Saved to your library.' })
    } catch (error) {
      setSaved({ route, text: error instanceof Error ? error.message : 'Could not save to the library.' })
    }
  }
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
                          {plan[id]?.label ?? 'Point on the map'}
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
          {plan.changed && (
            <Link className="text-sm underline" to={{ pathname: '/library', hash }}>
              Preview original route
            </Link>
          )}
          {plan.alternative && (
            <Button size="sm" variant="outline" onClick={plan.acceptAlternative}>
              Finish at {plan.alternative.label}
            </Button>
          )}
          {route && (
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
              {profile && <RouteProfileChart profile={profile} color={ROUTE_COLOR} onScrub={onCursor} />}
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
              <div className="flex flex-wrap gap-2">
                <Button size="sm" className="flex-auto" onClick={onRide}>
                  <Snowflake className="size-4" aria-hidden="true" />
                  Ride this route
                </Button>
                <Button size="sm" variant="outline" className="flex-auto" onClick={onWatch}>
                  <Eye className="size-4" aria-hidden="true" />
                  Watch this route
                </Button>
                <Button size="sm" variant="outline" className="grow" onClick={() => void save()}>
                  <BookmarkPlus className="size-4" aria-hidden="true" />
                  {onSaveToField ? 'Save to map library' : 'Save to library'}
                </Button>
                <Button size="sm" variant="outline" className="grow" onClick={() => void share()}>
                  <Link2 className="size-4" aria-hidden="true" />
                  Share route
                </Button>
              </div>
              {onSaveToField && (
                <Button size="sm" variant="outline" className="w-full" onClick={() => void save(true)}>
                  <BookmarkPlus className="size-4" aria-hidden="true" />
                  Save to Field library
                </Button>
              )}
              {saved?.route === route && (
                <p role="status" className="text-xs text-muted-foreground">
                  {saved.text}
                  {saved.link && (
                    <input
                      readOnly
                      aria-label="Route link"
                      className="w-full"
                      value={saved.link}
                      onFocus={(event) => event.currentTarget.select()}
                    />
                  )}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </SidebarSection>
  )
}
