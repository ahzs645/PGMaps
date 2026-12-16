import { useMemo, useState } from 'react'
import { Bus, CircleDot, Eye, EyeOff, Maximize2, Route as RouteIcon, Waypoints, X } from 'lucide-react'
import { useReducedMotion } from '@pgmaps/geo-toolkit/ui/motion'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { MapTableBridge, defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { MobileFeatureCard, ResponsiveFeatureDetail } from '@/components/ui/mobile-feature-card'
import { MapPopup, MapScaleBar } from '@/components/ui/map'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import { SharedMap, usePersistentMap } from '@/components/ui/persistent-map'
import { useObserveMapViewport } from '@/components/ui/map-viewport'
import { InlineAlert, MapOverlay, MapSidebarShell, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { PG_CENTER } from '@/components/ui/map-styles'
import { ListHeader, ListState, ResultRow } from '@/components/ui/result-list'
import { AppSelect } from '@/components/ui/select'
import { StatGroup } from '@/components/ui/stat-group'
import { TabBar } from '@/components/ui/tab-bar'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { SelectAllActions, TextButton, ExternalLink } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { cn } from '@/lib/utils'
import { distanceKm } from '@/lib/geo'
import { formatLength } from '@/lib/format'
import { DATASETS } from '@/lib/dataCatalog'
import { useRead } from '@/lib/state/web/hooks'
import { transitStops } from '@/lib/mapApps/transitLegend'
import { transitAssignmentsAtom, transitRoutesAtom } from './state/transit'
import { useTransitData } from '@/maps/scorebuilder/hooks/useTransitData'
import type { MapMode, Point } from './lib/transitiveBundling'
import { TransitLayer } from './transit/TransitLayer'
import {
  byId,
  describe,
  exchangeLetters,
  GUIDE,
  joinStops,
  readRoutes,
  stopKind,
  type Place,
  type Stop,
} from './transit/network'

const TABS = [
  { value: 'routes', label: 'Routes', icon: RouteIcon },
  { value: 'exchanges', label: 'Exchanges', icon: Waypoints },
  { value: 'stops', label: 'Stops', icon: CircleDot },
] as const
const CATEGORIES = Object.entries(transitStops).map(([id, item]) => ({ id, ...item }))

const yesNo = (value: boolean | undefined) => (value == null ? null : value ? 'Yes' : 'No')
const STOP_COLUMNS = [
  textColumn<Stop>('name', 'Stop', (s) => s.name, { width: 240 }),
  textColumn<Stop>('id', 'Stop ID', (s) => s.id, { width: 110 }),
  textColumn<Stop>('routes', 'Routes', (s) => s.routes.join(', ')),
  textColumn<Stop>('type', 'Type', (s) => describe(s).split(' · ')[0], { width: 130 }),
  textColumn<Stop>('status', 'Status', (s) => s.city?.status, { width: 100 }),
  textColumn<Stop>('shelter', 'Shelter/exchange', (s) => yesNo(s.exchange ? true : s.city?.hasShelter), { width: 150 }),
  textColumn<Stop>('accessible', 'Accessible proxy', (s) => yesNo(s.city?.accessible), { width: 150 }),
  numberColumn<Stop>('weekdayTrips', 'Weekday trips', (s) => s.city?.weekdayTrips),
  numberColumn<Stop>('trips', 'Busiest weekday trips', (s) => s.trips),
  numberColumn<Stop>('serviceSpanHours', 'Service span (h)', (s) => s.city?.serviceSpanHours),
  textColumn<Stop>('frequent', 'Frequent', (s) => yesNo(s.city?.frequent), { width: 100 }),
]

function Shield({ id }: { id: string }) {
  const route = byId.get(id)!
  return (
    <span
      className="fixed-palette inline-flex h-6 min-w-9 items-center justify-center rounded-md px-1.5 text-[13px] font-bold tabular-nums ring-1 ring-black/5 dark:ring-white/20"
      style={{ backgroundColor: route.color, color: route.ink }}
    >
      {id}
    </span>
  )
}

function Shields({ ids }: { ids: string[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {ids.map((id) => (
        <Shield key={id} id={id} />
      ))}
    </span>
  )
}

function toggle(items: Set<string>, id: string) {
  const next = new Set(items)
  if (!next.delete(id)) next.add(id)
  return next
}

function nearestStop(center: Point, stops: Stop[]) {
  let best: Stop | undefined
  let meters = Infinity
  for (const stop of stops) {
    const d = distanceKm(center, [stop.longitude, stop.latitude]) * 1000
    if (d < meters) {
      best = stop
      meters = d
    }
  }
  return best && { stop: best, meters }
}

export default function TransitDataSection() {
  const { map } = usePersistentMap()
  const reduced = useReducedMotion()
  const city = useTransitData(true)
  const routes = useRead(transitRoutesAtom)
  const service = useRead(transitAssignmentsAtom)
  const shapes = useMemo(() => readRoutes(routes.data ?? null), [routes.data])
  const { stops, exchanges } = useMemo(() => joinStops(city.stops, service.data ?? null), [city.stops, service.data])
  const available = useMemo(() => GUIDE.filter((r) => shapes.some((shape) => shape.id === r.id)), [shapes])
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>('routes')
  const [mode, setMode] = useState<MapMode>('auto')
  const [stopMode, setStopMode] = useState<'auto' | 'show' | 'hide'>('auto')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [hidden, setHidden] = useState(new Set<string>())
  const [categories, setCategories] = useState(new Set<string>())
  const [focus, setFocus] = useState<string | null>(null)
  // City amenities and schedule assignments arrive independently. Resolve a
  // selection against the latest records, including a stop opened by URL.
  const [selection, setSelection] = useState<{ id: string } | { name: string } | null>(null)
  const selected =
    selection &&
    ('id' in selection
      ? (stops.find((s) => s.id === selection.id) ?? null)
      : (exchanges.find((e) => e.name === selection.name) ?? null))
  const [center, setCenter] = useState<Point>(PG_CENTER)
  const [sheet, setSheet] = useState<{ target: 'collapsed' | 'full'; key: number }>()
  function snap(target: 'collapsed' | 'full') {
    setSheet((current) => ({ target, key: (current?.key ?? 0) + 1 }))
  }
  useObserveMapViewport(
    map,
    () => {
      if (map) setCenter(map.getCenter().toArray())
    },
    { enabled: tab === 'stops', events: ['moveend'], initial: 'always' },
  )

  const search = query.toLowerCase().trim()
  const routeList = available.filter((r) => tab !== 'routes' || (r.id + ' ' + r.name).toLowerCase().includes(search))
  const filtered = useMemo(() => {
    const stopQuery = tab === 'stops' ? query.toLowerCase().trim() : ''
    return stops.filter((stop) => {
      if (hidden.size && !stop.routes.some((id) => !hidden.has(id))) return false
      if (focus && !stop.routes.includes(focus)) return false
      if (filter === 'active' && stop.city?.status !== 'ACT') return false
      if (filter === 'shelter' && stopKind(stop) !== 'shelter') return false
      if (filter === 'accessible' && !stop.city?.accessible) return false
      if (categories.has(stopKind(stop))) return false
      return (
        !stopQuery ||
        [stop.name, stop.id, describe(stop), stop.city?.status].join(' ').toLowerCase().includes(stopQuery)
      )
    })
  }, [stops, hidden, focus, filter, categories, tab, query])
  const nearest = tab === 'stops' ? nearestStop(center, filtered) : undefined
  const current = focus ? byId.get(focus) : null
  const filteredExchanges = exchanges.filter((e) => e.stops.some((s) => filtered.includes(s)))
  const loading = city.loading || routes.loading || service.loading

  function selectPlace(place: Place | null) {
    setSelection(place && ('id' in place ? { id: place.id } : { name: place.name }))
    if (!place) return
    if (focus && !place.routes.includes(focus)) setFocus(null)
    snap('collapsed')
  }

  const tableSources = useMemo(
    () => [
      defineTableSource<Stop>({
        id: 'stops',
        label: 'Transit stops',
        color: '#0d9488',
        shape: 'point',
        rows: filtered,
        columns: STOP_COLUMNS,
        getRowId: (s) => s.id,
        getRowCenter: (s) => [s.longitude, s.latitude],
        status: city.loading || service.loading ? 'loading' : city.error && service.error ? 'error' : 'ready',
        emptyMessage: city.error && service.error ? 'Stops unavailable.' : 'No stops match these filters.',
        exportFileName: 'pg-transit-stops',
      }),
    ],
    [filtered, city.loading, city.error, service.loading, service.error],
  )
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: selected && 'id' in selected ? selected.id : null,
    flyOnSelect: false, // TransitLayer moves to the selected stop, including its bay.
    onSelectRow: (stop: Stop) => {
      if (stopMode === 'hide') setStopMode('auto')
      selectPlace(stop)
    },
  })

  function highlight(id: string | null) {
    setSelection(null)
    setFocus(focus === id ? null : id)
    if (id && hidden.has(id)) setHidden(toggle(hidden, id))
    if (id) {
      snap('collapsed')
      const bounds = map?.getBounds()
      if (id !== focus && bounds && !shapes.some((s) => s.id === id && s.coordinates.some((p) => bounds.contains(p))))
        fit(id)
    }
  }

  function fit(id: string | null) {
    if (!map) return
    // Route 161 reaches Burns Lake. Include it at full extent only when
    // the rider explicitly asks for the regional route.
    const points = shapes.filter((s) => (id ? s.id === id : s.id !== '161')).flatMap((s) => s.coordinates)
    if (!points.length) return
    const lng = points.map((p) => p[0]),
      lat = points.map((p) => p[1])
    setSelection(null)
    map.fitBounds(
      [
        [Math.min(...lng), Math.min(...lat)],
        [Math.max(...lng), Math.max(...lat)],
      ],
      {
        padding: {
          top: map.getCanvas().clientWidth < 640 ? 160 : 100,
          left: 40,
          right: 48,
          bottom: map.getCanvas().clientWidth < 640 ? 120 : 55,
        },
        maxZoom: 15,
        duration: reduced ? 0 : 450,
      },
    )
  }

  const title = selected && selected.name + ('stops' in selected ? ' Exchange' : '')
  const eyebrow = selected && ('id' in selected ? 'Stop ' + selected.id : 'Exchange ' + exchangeLetters[selected.name])
  const description = selected && ('id' in selected ? describe(selected) : 'Scheduled routes by bay · BC Transit')
  const detail = selected && (
    <>
      {'stops' in selected ? (
        selected.stops.map((stop) => (
          <button
            type="button"
            key={stop.id}
            className="flex w-full items-center justify-between gap-3 rounded-md py-1 hover:bg-muted"
            onClick={() => selectPlace(stop)}
          >
            <span className="shrink-0 text-xs font-semibold">{stop.name.split('Exchange ').pop()}</span>
            <Shields ids={stop.routes} />
          </button>
        ))
      ) : (
        <div className="space-y-1 text-muted-foreground">
          {selected.city && (
            <p>
              Status {selected.city.status} · {selected.city.weekdayTrips} weekday trips
            </p>
          )}
          {selected.trips != null && selected.trips !== selected.city?.weekdayTrips && (
            <p>{selected.trips} trips on the busiest weekday</p>
          )}
        </div>
      )}
      {selected.routes.length > 0 && routes.data && (
        <div className="space-y-1.5 border-t pt-2">
          <span className="text-muted-foreground">Highlight a route</span>
          <div className="flex flex-wrap gap-1.5">
            {selected.routes.map((id) => (
              <button type="button" key={id} aria-label={'Highlight route ' + id} onClick={() => highlight(id)}>
                <Shield id={id} />
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )

  const subtitle = `${available.length} routes · ${exchanges.length} exchanges · ${stops.length} stops`
  return (
    <MapSectionLayout
      table={table}
      mobilePeekTitle={current ? `${current.id} · ${current.name}` : 'Prince George Transit'}
      mobilePeekSubtitle={subtitle}
      mobileSnapKey={sheet?.key}
      mobileSnapTo={sheet?.target}
      sidebar={
        <MapSidebarShell
          className={MAP_SIDEBAR_CLASS}
          title="Prince George Transit"
          subtitle={loading ? 'Loading network…' : subtitle}
          icon={Bus}
          iconClassName="bg-teal-500/10 text-teal-700 dark:text-teal-300"
          dataset={DATASETS.transit}
        >
          <div className="sticky top-0 z-20 bg-background">
            <TabBar
              value={tab}
              onChange={(next) => {
                setTab(next)
                if (next === 'stops') snap('full')
                setQuery('')
              }}
              options={TABS}
              label="Transit directory"
              variant="underline"
              idPrefix="transit"
              stretch
            />
          </div>
          {(routes.error || city.error || service.error) && (
            <InlineAlert className="m-3" tone="error">
              {routes.error && (
                <>
                  Route shapes unavailable. <TextButton onClick={routes.retry}>Retry routes</TextButton>
                  <br />
                </>
              )}
              {service.error && (
                <>
                  Stop assignments unavailable. <TextButton onClick={service.retry}>Retry assignments</TextButton>
                  <br />
                </>
              )}
              {city.error && 'City stop amenities unavailable.'}
            </InlineAlert>
          )}
          <div role="tabpanel" id={'transit-panel-' + tab} aria-labelledby={'transit-tab-' + tab}>
            {tab === 'routes' && (
              <>
                <SidebarSection className="space-y-3 p-3">
                  <SearchInput
                    aria-label="Search routes"
                    placeholder="Route number or destination"
                    value={query}
                    onClear={() => setQuery('')}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      {available.filter((r) => !hidden.has(r.id)).length} of {available.length} routes shown
                    </span>
                    <SelectAllActions
                      allSelected={!hidden.size && !focus}
                      noneSelected={hidden.size === available.length}
                      onAll={() => {
                        setHidden(new Set())
                        highlight(null)
                      }}
                      onNone={() => {
                        setHidden(new Set(available.map((r) => r.id)))
                        highlight(null)
                      }}
                    />
                  </div>
                </SidebarSection>
                <ListState
                  loading={routes.loading}
                  loadingLabel="Loading routes…"
                  empty={!routeList.length && !routes.error}
                  emptyLabel="No matching routes."
                >
                  {routeList.map((route) => {
                    const isHidden = hidden.has(route.id)
                    return (
                      <div key={route.id} className="flex items-center border-b border-border/60 pr-1">
                        <ResultRow
                          className={cn('min-w-0 flex-1 items-center gap-3 py-2.5', isHidden && 'opacity-50')}
                          title={route.name}
                          leading={<Shield id={route.id} />}
                          selected={focus === route.id}
                          accent="teal"
                          aria-label={'Focus route ' + route.id + ' ' + route.name}
                          onClick={() => highlight(route.id)}
                        />
                        <button
                          type="button"
                          className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                          aria-label={(isHidden ? 'Show' : 'Hide') + ' route ' + route.id}
                          onClick={() => {
                            setHidden(toggle(hidden, route.id))
                            if (focus === route.id) highlight(null)
                          }}
                        >
                          {isHidden ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    )
                  })}
                </ListState>
                <SidebarSection className="space-y-2 text-xs leading-relaxed text-muted-foreground">
                  <p>
                    Choose a route to highlight it. Use the eye to hide individual lines. Auto switches from a
                    simplified diagram to street geometry as you zoom in.
                  </p>
                  <ExternalLink href="https://www.bctransit.com/prince-george/schedules-and-maps/">
                    BC Transit schedules and rider’s guide
                  </ExternalLink>
                </SidebarSection>
              </>
            )}
            {tab === 'exchanges' && (
              <>
                <SidebarSection className="p-3 text-xs leading-relaxed text-muted-foreground">
                  Select an exchange for bay details. Routes come from the BC Transit schedule snapshot. Check the{' '}
                  <ExternalLink href="https://www.bctransit.com/prince-george/schedules-and-maps/">
                    current guide
                  </ExternalLink>{' '}
                  before travelling.
                </SidebarSection>
                {exchanges.map((place) => (
                  <ResultRow
                    key={place.name}
                    leading={
                      <span className="grid size-6 place-items-center rounded-full border-2 border-foreground text-xs font-bold">
                        {exchangeLetters[place.name]}
                      </span>
                    }
                    title={place.name + ' Exchange'}
                    meta={<Shields ids={place.routes} />}
                    accent="teal"
                    selected={selected === place}
                    onClick={() => selectPlace(place)}
                    className="border-b border-border/60"
                  />
                ))}
              </>
            )}
            {tab === 'stops' && (
              <>
                <SidebarSection className="space-y-3 p-3">
                  <StatGroup
                    size="sm"
                    columns={3}
                    items={[
                      { label: 'City stops', value: city.stops.length },
                      { label: 'Accessible', value: city.stops.filter((s) => s.accessible).length },
                      { label: 'Shelters / exchanges', value: city.stops.filter((s) => s.hasShelter).length },
                    ]}
                  />
                  <SegmentedControl
                    label="Stop visibility"
                    value={stopMode}
                    options={[
                      { value: 'auto', label: 'Auto' },
                      { value: 'show', label: 'Show stops' },
                      { value: 'hide', label: 'Hide stops' },
                    ]}
                    onChange={(value) => {
                      setStopMode(value)
                      selectPlace(null)
                    }}
                  />
                  <SearchInput
                    aria-label="Search stops"
                    onFocus={() => snap('full')}
                    placeholder="Stop name or ID"
                    value={query}
                    onClear={() => setQuery('')}
                    onChange={(e) => {
                      setQuery(e.target.value)
                      selectPlace(null)
                    }}
                  />
                  <AppSelect
                    value={filter}
                    triggerAriaLabel="Filter stops"
                    onValueChange={(value) => {
                      setFilter(value)
                      selectPlace(null)
                    }}
                    options={[
                      { value: 'all', label: 'All stops' },
                      { value: 'active', label: 'Active city stops' },
                      { value: 'shelter', label: 'Shelters and exchanges' },
                      { value: 'accessible', label: 'Accessible city stops' },
                    ]}
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {CATEGORIES.map((c) => (
                      <ToggleRow
                        key={c.id}
                        active={!categories.has(c.id)}
                        layout="tile"
                        label={c.label}
                        tone="teal"
                        leading={<span className="size-2.5 rounded-full border-2" style={{ borderColor: c.color }} />}
                        onClick={() => {
                          setCategories(toggle(categories, c.id))
                          selectPlace(null)
                        }}
                      />
                    ))}
                  </div>
                  {nearest && (
                    <InlineAlert
                      title={`Nearest match · ${nearest.meters < 1 ? '0 m' : formatLength(nearest.meters)} from map centre`}
                    >
                      <TextButton onClick={() => selectPlace(nearest.stop)} className="text-left">
                        {nearest.stop.name}
                      </TextButton>
                      <p>
                        The city plan uses 400 m as a walking reference. Distances here are straight-line estimates.
                      </p>
                    </InlineAlert>
                  )}
                </SidebarSection>
                <ListState
                  loading={loading}
                  loadingLabel="Loading stops…"
                  empty={!filtered.length}
                  emptyLabel="No stops match these filters."
                >
                  <ListHeader
                    sticky={false}
                    count={filtered.length}
                    noun={['stop', 'stops']}
                    aside={focus ? 'Route ' + focus : null}
                  />
                  <VirtualResultList
                    items={filtered}
                    getKey={(stop) => stop.id}
                    estimateSize={70}
                    label="Transit stops"
                  >
                    {(stop) => (
                      <ResultRow
                        title={stop.name}
                        subtitle={describe(stop)}
                        trailing={stop.id}
                        selected={selected === stop}
                        onClick={() => selectPlace(stop)}
                        accent="teal"
                      />
                    )}
                  </VirtualResultList>
                </ListState>
              </>
            )}
          </div>
        </MapSidebarShell>
      }
    >
      <div className="relative h-full">
        <SharedMap loading={loading} loadingLabel="Loading transit network">
          <MapTableBridge table={table} />
          <MapScaleBar position="bottom-left" />
          <TransitLayer
            shapes={shapes}
            allExchanges={exchanges}
            mode={mode}
            hidden={hidden}
            focus={focus}
            selected={selected}
            stops={filtered}
            exchanges={filteredExchanges}
            stopMode={stopMode}
            onPick={(hit) => {
              if (hit && 'place' in hit) selectPlace(hit.place)
              else if (hit) highlight(hit.route)
              else if (selected) selectPlace(null)
              else highlight(null)
            }}
          />
          {selected && (
            <ResponsiveFeatureDetail
              popup={
                <MapPopup
                  longitude={selected.longitude}
                  latitude={selected.latitude}
                  closeOnClick={false}
                  onClose={() => selectPlace(null)}
                  className="max-h-[45dvh] w-60 overflow-auto rounded-xl"
                >
                  <MapPopupCard
                    title={title}
                    eyebrow={eyebrow}
                    onClose={() => selectPlace(null)}
                    subtitle={description}
                  >
                    {detail}
                  </MapPopupCard>
                </MapPopup>
              }
              card={
                <MobileFeatureCard
                  cardKey={'id' in selected ? selected.id : selected.name}
                  title={title}
                  subtitle={eyebrow + ' · ' + description}
                  onClose={() => selectPlace(null)}
                >
                  {detail}
                </MobileFeatureCard>
              }
            />
          )}
        </SharedMap>
        <MapOverlay
          position="top-center"
          className="flex items-center gap-1 rounded-xl bg-background/95 p-1 shadow-md max-md:top-16"
        >
          <SegmentedControl
            label="Map detail"
            value={mode}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'diagram', label: 'Diagram' },
              { value: 'streets', label: 'Streets' },
            ]}
            onChange={setMode}
            variant="solid"
            fullWidth={false}
            className="bg-transparent p-0"
          />
          <button
            type="button"
            title={focus ? 'Fit route' : 'Fit city network'}
            aria-label={focus ? 'Fit route' : 'Fit city network'}
            className="grid size-8 shrink-0 place-items-center rounded-lg hover:bg-muted"
            onClick={() => fit(focus)}
          >
            <Maximize2 size={16} />
          </button>
        </MapOverlay>
        {current && (
          <MapOverlay
            position="top-center"
            className="top-16 flex max-w-[80%] items-center gap-2 rounded-xl bg-background px-2 py-1.5 shadow-md max-md:top-28"
          >
            <Shield id={current.id} />
            <span className="truncate text-sm font-semibold">{current.name}</span>
            <button
              type="button"
              className="grid size-7 shrink-0 place-items-center rounded-md hover:bg-muted"
              aria-label="Clear route focus"
              onClick={() => highlight(null)}
            >
              <X size={16} />
            </button>
          </MapOverlay>
        )}
      </div>
    </MapSectionLayout>
  )
}
