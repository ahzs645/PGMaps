import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Box, LocateFixed, Orbit, Route, Waves } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { MapSteppedLegend, SelectedItemCard } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { featureCollectionBounds } from '@/lib/geo'
import { formatNumber } from '@/lib/format'
import { DepthProfile } from './Detail'
import { distances, PLATE_CREDIT } from './earthquakeContext'
import type { Earthquake } from './earthquakes'
import { ALASKA_RELEASE, FAULT_COLOR, WEST_RELEASE } from './faultSections'
import { nearestBoundary } from './plateBoundary'
import { utc } from './records'
import { PROFILE_RADII } from './seismic'
import type { EarthquakeSelection } from './useHazards'

type Focus = EarthquakeSelection & { selected: Earthquake }
const EarthquakeVolume = lazy(() => import('./EarthquakeVolume'))

function locate(map: Focus['map'], event: Earthquake, zoom = 5) {
  if (!map) return
  const [lng, lat] = event.geometry.coordinates
  const copy = lng + 360 * Math.round((map.getCenter().lng - lng) / 360)
  map.easeTo({ center: [copy, lat], zoom, duration: 420 })
}

/** Each dot retains its reported depth. All azimuths are collapsed to
 * great-circle distance from the focus event's epicentre. */
function Section({ selected, events, map, select, radius }: Focus) {
  const nearby = useMemo(
    () => distances(events, selected).filter((p) => p.distance <= radius),
    [events, selected, radius],
  )
  const dots = [...nearby, { event: selected, distance: 0 }].flatMap(({ event, distance }) =>
    event.depth === undefined ? [] : [{ event, distance, depth: event.depth }],
  )
  const shallow = Math.min(0, ...dots.map((p) => Math.floor(p.depth)))
  const bottom = Math.max(10, ...dots.map((p) => Math.ceil(p.depth / 10) * 10))
  const y = (depth: number) => 22 + ((depth - shallow) / (bottom - shallow)) * 84
  const ticks = [shallow, (bottom + shallow) / 2, bottom]
  function choose(event: Earthquake) {
    select(event)
    locate(map, event, map?.getZoom())
  }
  return (
    <div className="space-y-1">
      {dots.length > 0 && (
        <svg
          className="w-full rounded-lg border border-border bg-muted/30"
          viewBox="0 0 260 148"
          role="group"
          aria-label="Earthquake depth and distance from selected epicentre"
        >
          <g fontSize="10" fill="currentColor">
            <text x="6" y="12">
              Depth (km)
            </text>
            {ticks.map((d) => (
              <g key={d}>
                <text x="26" y={y(d) + 3} textAnchor="end">
                  {d}
                </text>
                <line x1="34" x2="246" y1={y(d)} y2={y(d)} stroke="currentColor" opacity=".25" />
              </g>
            ))}
            {[0, 0.5, 1].map((t) => (
              <g key={t}>
                <line x1={34 + t * 212} x2={34 + t * 212} y1="22" y2="106" stroke="currentColor" opacity=".15" />
                <text x={34 + t * 212} y="121" textAnchor="middle">
                  {radius * t}
                </text>
              </g>
            ))}
            <text x="140" y="139" textAnchor="middle">
              Epicentral distance (km)
            </text>
          </g>
          {dots.map(({ event, distance, depth }) => {
            const focus = event === selected
            const label = event.title + ' · ' + distance.toFixed(1) + ' km away · ' + depth.toFixed(1) + ' km deep'
            return (
              <circle
                key={event.eventId}
                cx={34 + (distance / radius) * 212}
                cy={y(depth)}
                r={focus ? 6 : Math.max(3, (event.radius ?? 4) * 0.65)}
                fill={event.color}
                stroke={focus ? 'hsl(var(--foreground))' : 'hsl(var(--card))'}
                strokeWidth={focus ? 2 : 1}
                role={focus ? 'img' : 'button'}
                aria-label={label}
                tabIndex={focus || dots.length > 30 ? undefined : 0}
                className={focus ? '' : 'cursor-pointer hover:stroke-foreground focus:stroke-foreground'}
                onClick={focus ? undefined : () => choose(event)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    choose(event)
                  }
                }}
              >
                <title>{label}</title>
              </circle>
            )
          })}
        </svg>
      )}
      <p>
        All directions combined.{' '}
        {nearby.length === 1
          ? '1 other event in range.'
          : nearby.length
            ? nearby.length + ' other events in range.'
            : 'No other matching events in range.'}
      </p>
      {nearby.length > 0 && (
        <StyledSelect
          className="ws-select"
          aria-label="Nearby earthquake"
          value=""
          onChange={(e) => {
            const pick = nearby.find(({ event }) => event.eventId === e.target.value)
            if (pick) choose(pick.event)
          }}
        >
          <option value="">Nearest events by distance</option>
          {nearby.map(({ event, distance }) => (
            <option key={event.eventId} value={event.eventId}>
              {distance.toFixed(1)} km · {event.title}
            </option>
          ))}
        </StyledSelect>
      )}
    </div>
  )
}

function FaultSections({ map, showFaults, faults, updateProfile }: Focus) {
  function fit() {
    if (!map || !faults || faults === 'error') return
    const bounds = featureCollectionBounds(faults.lines)
    if (!bounds) return
    const { clientWidth, clientHeight } = map.getContainer()
    map.fitBounds(bounds, { padding: Math.min(clientWidth / 6, clientHeight / 6, 88), duration: 450 })
  }
  return (
    <>
      <ToggleRow
        icon={Route}
        label="Fault sections"
        tone="violet"
        active={showFaults}
        onClick={() => updateProfile({ showFaults: !showFaults })}
        description="USGS 2023 · western US & Alaska"
      />
      {showFaults &&
        (!faults ? (
          <p>Reading USGS fault sections…</p>
        ) : faults === 'error' ? (
          <p className="text-warning">Fault sections unavailable. Toggle to retry.</p>
        ) : (
          <div className="space-y-1">
            <p className="text-foreground">
              <span
                aria-hidden
                className="mr-1.5 inline-block w-5 align-middle border-t-2"
                style={{ borderColor: FAULT_COLOR }}
              />
              {formatNumber(faults.records.size)} modelled sections. Click a lilac line for its dip and rake.
            </p>
            <p>Coverage near BC is limited. These lines cannot identify the source of an earthquake.</p>
            <TextButton tone="accent" onClick={fit}>
              <LocateFixed size={13} /> View fault coverage
            </TextButton>
            <div className="flex flex-wrap items-center gap-2">
              USGS NSHM · CC0
              <ExternalLink href={WEST_RELEASE}>Western US</ExternalLink>
              <ExternalLink href={ALASKA_RELEASE}>Alaska</ExternalLink>
            </div>
          </div>
        ))}
    </>
  )
}

function EventReport(props: Focus) {
  const { selected, select, map, radius, showPlates, showShaking, updateProfile, boundaries, shake } = props
  const setRadius = (radius: number) => updateProfile({ radius })
  const [volume, setVolume] = useState(false)
  const plate = useMemo(
    () => (boundaries && boundaries !== 'error' ? nearestBoundary(selected.geometry.coordinates, boundaries) : null),
    [boundaries, selected],
  )
  const rows = selected.rows.flatMap(([label, value]) =>
    value === undefined || value === null || value === '' ? [] : [{ label, value }],
  )
  const bands =
    shake && shake !== 'error'
      ? shake.contours?.features
          .map(({ properties }) => ({
            label: properties.label.split(' ')[0],
            color: properties.color,
          }))
          .sort((a, b) => Number(a.label) - Number(b.label))
      : []
  return (
    <>
      <SelectedItemCard
        title={selected.title}
        subtitle={selected.subtitle}
        rows={rows}
        onClear={() => select(null)}
        clearLabel="Clear earthquake"
        className="space-y-2 p-2"
      >
        {selected.note && <p className="text-[11px] text-muted-foreground">{selected.note}</p>}
        <div className="flex items-center justify-between gap-2">
          <TextButton tone="accent" onClick={() => locate(map, selected, 6)}>
            <LocateFixed size={13} /> Locate
          </TextButton>
          {selected.url && <ExternalLink href={selected.url}>USGS event</ExternalLink>}
        </div>
      </SelectedItemCard>
      {selected.depth !== undefined && selected.depth >= 0 && (
        <>
          <Button size="sm" className="w-full" variant="secondary" onClick={() => setVolume(true)}>
            <Box size={14} /> 3D earthquake view
          </Button>
          {volume && (
            <Suspense fallback={<p>Opening 3D view…</p>}>
              <EarthquakeVolume
                key={selected.eventId}
                map={map}
                focus={selected}
                events={props.events}
                windowLabel={props.windowLabel}
                radius={radius}
                onRadius={setRadius}
                onClose={() => setVolume(false)}
              />
            </Suspense>
          )}
        </>
      )}
      <p className="text-xs font-semibold text-foreground">Depth profile</p>
      <SegmentedControl
        label="Profile radius"
        size="sm"
        value={String(radius)}
        onChange={(v) => setRadius(Number(v))}
        options={PROFILE_RADII}
      />
      <Section {...props} />
      <ToggleRow
        active={showShaking && !!selected.hasShakeMap}
        disabled={!selected.hasShakeMap}
        icon={Waves}
        label="ShakeMap contours"
        tone="cyan"
        onClick={() => updateProfile({ showShaking: !showShaking })}
        description={selected.hasShakeMap ? 'Estimated intensity (MMI)' : 'No ShakeMap in this USGS report'}
      />
      {showShaking &&
        selected.hasShakeMap &&
        (!shake ? (
          <p>Reading USGS intensity…</p>
        ) : shake === 'error' ? (
          <p className="text-warning">USGS intensity data unavailable.</p>
        ) : (
          <div className="space-y-1">
            {bands?.length ? <MapSteppedLegend bands={bands} /> : <p>No intensity lines in this product.</p>}
            {shake.peak !== undefined && shake.peak >= 1 && (
              <p>Grid maximum {shake.peak.toFixed(1)} MMI, including offshore areas.</p>
            )}
            <p>
              USGS {shake.review} · {utc(shake.asOf) ?? 'time unavailable'}
            </p>
          </div>
        ))}
      <ToggleRow
        icon={Orbit}
        label="Plate boundaries"
        tone="amber"
        active={showPlates}
        onClick={() => updateProfile({ showPlates: !showPlates })}
        description="PB2002 global model"
      />
      {showPlates &&
        (!boundaries ? (
          <p>Reading boundary lines…</p>
        ) : boundaries === 'error' ? (
          <p className="text-warning">Plate boundaries unavailable.</p>
        ) : (
          <div className="space-y-1">
            {plate && (
              <p className="text-foreground">
                The nearest modelled boundary, between {plate.names} ({plate.code}), lies{' '}
                {plate.km < 10 ? 'within 10 km of' : 'about ' + Math.round(plate.km / 10) * 10 + ' km from'} the
                epicentre.
              </p>
            )}
            <p>Dashed amber lines show regional boundaries. The model cannot identify the fault behind this event.</p>
            <ExternalLink href="https://github.com/fraxen/tectonicplates">{PLATE_CREDIT}</ExternalLink>
          </div>
        ))}
      <FaultSections {...props} />
      {selected.depth !== undefined && selected.depth >= 0 && (
        <DepthProfile depth={selected.depth} color={selected.color} />
      )}
    </>
  )
}

export function EarthquakePanel(props: EarthquakeSelection) {
  const { selected, events, map, select } = props
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (selected) container.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  if (!events.length) return null
  return (
    <div className="space-y-2">
      <div ref={container}>
        <StyledSelect
          aria-label="Select earthquake"
          className="ws-select"
          value={selected?.eventId ?? ''}
          onChange={(e) => {
            const event = events.find((item) => item.eventId === e.target.value)
            select(event ?? null)
            if (event) locate(map, event)
          }}
        >
          <option value="">Choose an earthquake</option>
          {events
            .slice()
            .reverse()
            .map((event) => (
              <option key={event.eventId} value={event.eventId}>
                {event.title}
              </option>
            ))}
        </StyledSelect>
      </div>
      {selected ? (
        <EventReport {...props} selected={selected} />
      ) : (
        <p>Select a map marker or choose an event to explore depth, energy and nearby reports.</p>
      )}
    </div>
  )
}
