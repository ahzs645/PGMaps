import { AccessPanel, useAccessLayers } from './AccessLayers'
import { useMemo, useState } from 'react'
import { ArrowUpDown, Footprints, MapPin, Route, Signpost } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { distanceText, type Stop, type Walking, type XY } from './walking'
import { networkSlopes, walkProfile, type GroundHeight, type WalkProfile } from './campusGround'
import { WalkSlope } from './WalkSlope'
export type TrailMode = 'walk' | 'original' | 'review'
export function useTrailPlanner(network: Walking, collapse: () => void, ground?: GroundHeight) {
  const access = useAccessLayers()
  const { walkBetween, decisions, walks, anchor, nameOf, pathLength } = network
  const [mode, setMode] = useState<TrailMode>('walk')
  const [selected, select] = useState('')
  const [start, setFrom] = useState<Stop>()
  const [end, setTo] = useState<Stop>()
  // The paths may have been edited since these were chosen.
  const from = useMemo(() => start && network.again(start), [network, start])
  const to = useMemo(() => end && network.again(end), [network, end])
  const route = useMemo(() => (from && to ? walkBetween(from, to) : undefined), [from, to, walkBetween])
  const profile = useMemo(() => (route && ground ? walkProfile(route.coordinates, ground) : undefined), [route, ground])
  const slopes = useMemo(() => (ground ? networkSlopes(network, ground) : undefined), [network, ground])
  // The place on the walk that the profile's pointer is over.
  const [spot, setSpot] = useState<XY>()
  const review = mode === 'review' ? decisions.get(selected) : undefined
  const original = mode === 'original' ? walks.paths[selected] : undefined
  function change(next: TrailMode) {
    setMode(next)
    select('')
  }
  function clear() {
    setFrom(undefined)
    setTo(undefined)
    select('')
  }
  function pick(stop: Stop) {
    if (from && to) {
      setFrom(stop)
      setTo(undefined)
    } else if (!from) setFrom(stop)
    else setTo(stop)
  }
  function example(id: string) {
    setFrom(anchor('P01'))
    setTo(anchor(id))
    collapse()
  }
  const title =
    mode === 'walk'
      ? route
        ? distanceText(route.metres) + ' · Outdoor walk'
        : from
          ? to
            ? 'Continue indoors'
            : 'Choose an outdoor destination'
          : 'Choose a start and destination'
      : review
        ? review.id + ' · ' + review.title
        : original
          ? nameOf(selected)
          : mode === 'review'
            ? '35 connection decisions'
            : '19 paths and one bus shelter'
  const subtitle =
    mode === 'walk'
      ? route?.floorSensitive
        ? 'Floor 2 transition unresolved'
        : route
          ? distanceText(route.metres)
          : route === null
            ? 'Open campus directions for the indoor connection'
            : 'Tap a path or use the list'
      : review
        ? review.outcome
        : original
          ? distanceText(pathLength(selected))
          : 'Tap the map to inspect'
  return {
    network,
    access,
    mode,
    change,
    from,
    to,
    setFrom,
    setTo,
    pick,
    route,
    profile,
    slopes,
    spot,
    setSpot,
    review,
    original,
    selected,
    select,
    clear,
    example,
    title,
    subtitle,
  }
}
export type Planner = ReturnType<typeof useTrailPlanner>

function StopPicker({
  network: { anchor, choices, nameOf },
  label,
  value,
  onChange,
}: {
  network: Walking
  label: string
  value?: Stop
  onChange: (stop?: Stop) => void
}) {
  return (
    <SelectField
      label={label}
      value={value?.id ?? ''}
      onChange={(e) => onChange(e.target.value ? anchor(e.target.value) : undefined)}
    >
      <option value="">Tap a path or choose a stop</option>
      {value && !choices.includes(value.id) && (
        <option value={value.id} disabled>
          {value.name}
        </option>
      )}
      {choices.map((id) => (
        <option key={id} value={id}>
          {nameOf(id)}
        </option>
      ))}
    </SelectField>
  )
}

function RouteSummary({
  network: { nameOf },
  route,
  profile,
  onPoint,
}: {
  network: Walking
  route: NonNullable<Planner['route']>
  profile?: WalkProfile
  onPoint: (at?: XY) => void
}) {
  return (
    <SidebarSection title="Walking route" icon={Route} className="space-y-3">
      <div role="status" className="flex items-baseline justify-between gap-2">
        <strong className="text-xl tabular-nums">{distanceText(route.metres)}</strong>
      </div>
      {!route.metres && <p className="text-sm">Both stops are at the same point.</p>}
      {profile && route.metres > 0 && <WalkSlope profile={profile} onPoint={onPoint} />}
      {(route.floorSensitive || route.warnings.length > 0) && (
        <InlineAlert title="Route assumptions" tone="warning">
          {route.floorSensitive && (
            <p>The Building 8 bus loop path mentions Floor 2. The level change is unresolved.</p>
          )}
          {route.warnings.map((message) => (
            <p key={message}>{message}</p>
          ))}
        </InlineAlert>
      )}
      <ol className="space-y-2 text-xs">
        {route.steps.map((step, i) => (
          <li key={i} className="flex items-baseline justify-between gap-3">
            <span>{nameOf(step.id)}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">{distanceText(step.metres)}</span>
          </li>
        ))}
      </ol>
    </SidebarSection>
  )
}

export function TrailPanel({ plan: p, onDirections }: { plan: Planner; onDirections: () => void }) {
  const { mode, from, to, route, review, original } = p
  const { walks, totalLength, nameOf, originalChoices, pathLength, networkLength } = p.network
  // Coloured by slope, the paths do not tell the added approaches apart.
  const sloped = mode === 'walk' && p.access.slope && !!p.slopes
  return (
    <>
      {mode === 'walk' ? (
        <>
          <SidebarSection
            title="Outdoor directions"
            icon={Footprints}
            className="space-y-3"
            actions={(from || to) && <TextButton onClick={p.clear}>Clear</TextButton>}
          >
            <StopPicker network={p.network} label="Walk from" value={from} onChange={p.setFrom} />
            <StopPicker network={p.network} label="Walk to" value={to} onChange={p.setTo} />
            <div className="flex items-center justify-between gap-3">
              {p.network.choices.includes('L12') && (
                <TextButton onClick={() => p.example('L12')}>Bus shelter → Parking lot C</TextButton>
              )}
              <Button
                className="ml-auto"
                aria-label="Swap walking stops"
                variant="outline"
                size="icon-xs"
                disabled={!from && !to}
                onClick={() => {
                  p.setFrom(to)
                  p.setTo(from)
                }}
              >
                <ArrowUpDown />
              </Button>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">
              Tap two points on a path to measure a walk. Listed stops mark a point along each trace. Slopes come from
              LiDAR ground, which does not show stairs or curbs. Entrances and access are unconfirmed.
            </p>
            {(from || to) && (
              <Button variant="outline" className="w-full" onClick={onDirections}>
                <Route />
                Use in campus directions
              </Button>
            )}
            {route === null && (
              <InlineAlert title="Indoor connection required" tone="warning">
                {p.network.component(from!) === p.network.component(p.network.anchor('L16')) ||
                p.network.component(to!) === p.network.component(p.network.anchor('L16'))
                  ? 'The 35.7 m gap crosses Building 4. Use campus directions to preview a route through the corridors via 04-238.'
                  : 'Use campus directions to reach these walks through the teaching buildings. Check door access and opening hours.'}
              </InlineAlert>
            )}
          </SidebarSection>
          {route && <RouteSummary network={p.network} route={route} profile={p.profile} onPoint={p.setSpot} />}
        </>
      ) : mode === 'review' ? (
        <SidebarSection title="Connection review" icon={Signpost} className="space-y-3">
          <p className="text-sm">
            35 decisions on the original drawing. The working map uses 20 short links and 5 crossings for planning.
            These are unverified on site.
          </p>
          <SelectField label="Proposed connection" value={p.selected} onChange={(e) => p.select(e.target.value)}>
            <option value="">All 35 locations</option>
            {walks.review.map((d) => (
              <option key={d.id} value={d.id}>
                {d.id} · {d.title}
              </option>
            ))}
          </SelectField>
          {review && (
            <div className="space-y-2 text-sm" role="status">
              <strong>{review.outcome}</strong>
              {review.nearby && (
                <p className="text-xs">
                  Within 3 m of the original point · {review.nearby.map((i) => 'P' + i).join(', ') || 'No snow band'}
                </p>
              )}
              {review.gapMetres !== undefined && (
                <p>{review.gapMetres ? review.gapMetres.toFixed(2) + ' m gap' : 'Drawn crossing'}</p>
              )}
              <p>{review.reason}</p>
              {review.floorSensitive && <p>Level change unresolved.</p>}
            </div>
          )}
          <TextButton onClick={() => p.select('M01')}>Inspect the Building 4 gap</TextButton>
        </SidebarSection>
      ) : (
        <SidebarSection title="Original KML" icon={MapPin} className="space-y-3">
          <p className="text-sm">19 paths · {distanceText(totalLength)} · 1 bus shelter</p>
          <SelectField label="Original trace" value={p.selected} onChange={(e) => p.select(e.target.value)}>
            <option value="">All original traces</option>
            {originalChoices.map((id) => (
              <option key={id} value={id}>
                {id} · {nameOf(id)}
              </option>
            ))}
          </SelectField>
          {original && (
            <div className="space-y-1 text-sm" role="status">
              <strong>{original.originalName}</strong>
              <p>
                {p.selected === 'P01'
                  ? 'Original shelter point'
                  : distanceText(pathLength(p.selected)) + ' · ' + original.coordinates.length + ' original points'}
              </p>
            </div>
          )}
          <p className="text-xs leading-5 text-muted-foreground">
            The original coordinates are unchanged. Crossings and nearby endpoints stay separate.
          </p>
        </SidebarSection>
      )}
      <AccessPanel access={p.access} walk={mode === 'walk'} slopes={p.slopes} />
      <SidebarSection title="UNBC Trail Map" icon={MapPin} className="space-y-3">
        {mode === 'walk' ? (
          <p className="text-sm">
            {p.network.choices.length - 1} paths · {distanceText(networkLength)}
          </p>
        ) : (
          <p className="text-sm">19 traced paths · {distanceText(totalLength)}</p>
        )}
        <div className="space-y-2 text-xs">
          {!sloped && (
            <div className="flex items-center gap-2">
              <span className="h-1 w-6 rounded bg-teal-600" />
              {mode === 'walk' ? 'Revised walking paths' : 'Original path'}
            </div>
          )}
          {mode === 'walk' && (
            <>
              {!sloped && (
                <div className="flex items-center gap-2">
                  <span className="h-1 w-6 rounded bg-indigo-500" />
                  {p.network.choices.length - p.network.originalChoices.length} added paths
                </div>
              )}
              <p>Dashes show entrance links. Check crossings, doors and levels on site.</p>
            </>
          )}
          {mode === 'review' && <p>Gold points mark the 35 proposals. Select one for the recorded decision.</p>}
        </div>
        {mode === 'walk' && <TextButton onClick={() => p.example('L16')}>Bus shelter → EFL to Building 4</TextButton>}
      </SidebarSection>
    </>
  )
}
