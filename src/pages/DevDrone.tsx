import { useEffect, useMemo, useRef, useState } from 'react'
import { ClipboardCheck, CloudSun, Crosshair, Drone, LocateFixed, MapPin, MapPinned, Wind } from 'lucide-react'
import { MapTimeline } from '@pgmaps/geo-toolkit/ui/map-timeline'
import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { MapTableBridge, defineTableSource, useMapTable } from '@/components/map/useMapTable'
import type { Places } from './dev-drone/aviation'
import { Button } from '@/components/ui/button'
import { Map, MapControls, MapMarker, MarkerContent, MarkerTooltip, type MapRef } from '@/components/ui/map'
import { MapOverlay, MapSidebarShell, MapSteppedLegend, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { MapDrawCapture } from './dev-forestry/MapDrawCapture'
import { useReferences } from './dev-drone/useReferences'
import { useAviation } from './dev-drone/useAviation'
import { useWildfires } from './dev-drone/useWildfires'
import {
  AviationLayers,
  BASEMAPS,
  BasemapLayers,
  ForecastMarkers,
  RadarLayer,
  STYLES,
  type Basemap,
} from './dev-drone/MapLayers'
import { WeatherPanel } from './dev-drone/WeatherPanel'
import { SelectField } from '@/components/ui/form-field'
import { TabBar } from '@/components/ui/tab-bar'
import { AircraftPanel, Checklist, Comparison } from './dev-drone/FlightPlan'
import { effectiveLimits, manual, type Aircraft } from './dev-drone/planning'
import { SpaceWeather, useKpForecast } from './dev-drone/SpaceWeather'
import { WindPanel } from './dev-drone/WindPanel'
import { useFeed, useSnapshot } from './dev-drone/useFeed'
import {
  buckets,
  FORECAST,
  forecastUrl,
  formatReading,
  parseForecast,
  parseRadar,
  RADAR_URL,
  clock,
  currentHour,
  forecastDays,
  metricAt,
  type Height,
  type Site,
  type WeatherLayer,
} from './dev-drone/weather'

const PRINCE_GEORGE = { lat: 53.917, lng: -122.75 }
const loadForecast = async (r: Response) => ({ samples: parseForecast(await r.json()), fetchedAt: Date.now() / 1000 })
const loadRadar = async (r: Response) => parseRadar(await r.json())

const sections = [
  { value: 'forecast', label: 'Forecast', icon: CloudSun },
  { value: 'wind', label: 'Wind', icon: Wind },
  { value: 'aircraft', label: 'Aircraft', icon: Drone },
  { value: 'zones', label: 'Zones', icon: MapPinned },
  { value: 'checks', label: 'Checks', icon: ClipboardCheck },
] as const
type Section = (typeof sections)[number]['value']

export default function DevDrone() {
  const map = useRef<MapRef>(null)
  const [site, setSite] = useState(PRINCE_GEORGE)
  const [placing, setPlacing] = useState(false)
  const [base, setBase] = useState<Basemap>('street')
  const [layer, setLayer] = useState<WeatherLayer>('wind')
  const [section, setSection] = useState<Section>('forecast')
  const [selectedHour, setHour] = useState<number>()
  const [height, setHeight] = useState<Height>(10)
  const [aircraftId, setAircraftId] = useState('')
  const [limits, setLimits] = useState(manual)
  const models = useSnapshot<Aircraft[]>('models.json')
  const aircraft = models.data?.find((m) => m.id === aircraftId)
  const effective = effectiveLimits(aircraft, limits)
  const kp = useKpForecast()
  const [now, setNow] = useState(() => Date.now() / 1000)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now() / 1000), 60000)
    return () => clearInterval(timer)
  }, [])
  const [radarIndex, setRadarIndex] = useState<number>()
  const aviation = useAviation(site, map)
  const sources = useMemo(() => {
    type Facility = Places['features'][number]
    return [
      defineTableSource<Facility>({
        id: 'aviation-sites',
        label: 'Aviation sites',
        rows: aviation.places.features,
        columns: [
          textColumn<Facility>('code', 'Identifier', (f) => f.properties.id),
          textColumn<Facility>('name', 'Site', (f) => f.properties.name),
          textColumn<Facility>('kind', 'Type', (f) => f.properties.kind),
          numberColumn<Facility>('latitude', 'Latitude', (f) => f.geometry.coordinates[1]),
          numberColumn<Facility>('longitude', 'Longitude', (f) => f.geometry.coordinates[0]),
        ],
        getRowId: (f) => f.properties.id,
        getRowCenter: (f) => [f.geometry.coordinates[0], f.geometry.coordinates[1]],
      }),
    ]
  }, [aviation.places])
  const table = useMapTable({ sources, url: false })
  const fires = useWildfires(site, map)
  const references = useReferences(site)
  const metric = layer === 'radar' || layer === 'off' ? null : layer

  const url = useMemo(() => forecastUrl(site), [site])
  const forecast = useFeed(metric ? url : null, loadForecast)
  const radar = useFeed(layer === 'radar' ? RADAR_URL : null, loadRadar)
  const active = layer === 'radar' ? radar : forecast
  const samples = forecast.data?.samples
  const sample = samples?.[0]
  const frames = radar.data
  const days = useMemo(() => forecastDays(sample?.hourly.time ?? []), [sample])
  const hour = sample
    ? Math.min(selectedHour ?? currentHour(sample.hourly.time, now), sample.hourly.time.length - 1)
    : 0
  const dayIndex = Math.max(
    0,
    days.findIndex((d) => hour < d.end),
  )
  const day = days[dayIndex]
  const stamp = sample?.hourly.time[hour]
  const times = useMemo(
    () =>
      buckets(
        layer === 'radar'
          ? (frames?.map((f) => f.time) ?? [])
          : (sample?.hourly.time.slice(day?.start, day?.end) ?? []),
      ),
    [layer, frames, sample, day],
  )
  const last = Math.max(times.length - 1, 0)
  const index = layer === 'radar' ? Math.min(radarIndex ?? last, last) : hour - (day?.start ?? 0)
  const frame = layer === 'radar' ? frames?.[index] : null
  const description = metric ? FORECAST[metric] : null
  const value =
    metric && description && sample
      ? formatReading(metricAt(sample, metric, hour, height), description.unit, metric === 'pressure' ? 0 : 1)
      : ''
  const histogram = useMemo(() => {
    if (!sample || (metric !== 'wind' && metric !== 'precipitation')) return
    const values = new globalThis.Map<string, number>()
    for (const [i, bucket] of times.entries()) {
      const amount = metricAt(sample, metric, day.start + i, height)
      // The toolkit treats absent bars as zero. Suppress incomplete series.
      if (amount === null) return
      values.set(bucket.key, amount)
    }
    return values
  }, [metric, sample, times, height, day])
  const title = description
    ? description.label + (value ? ' · ' + value : '')
    : layer === 'radar'
      ? 'Past radar'
      : 'Drone forecast'

  function place({ lat, lng }: Site) {
    setHour(undefined)
    setSite({ lat, lng: ((lng + 540) % 360) - 180 })
    setPlacing(false)
  }

  const panelStart = useRef<HTMLDivElement>(null)
  function changeSection(next: Section) {
    panelStart.current?.scrollIntoView({ block: 'nearest' })
    if (next === 'wind') setLayer('wind')

    setSection(next)
  }
  const comparison = sample && day && (
    <Comparison
      sample={sample}
      hour={hour}
      start={day.start}
      end={day.end}
      now={now}
      height={height}
      model={aircraft}
      limits={effective}
      at={kp.at}
      onHour={setHour}
      onEdit={section === 'forecast' ? () => changeSection('aircraft') : undefined}
    />
  )
  const sidebar = (
    <MapSidebarShell
      title="Drone forecast"
      subtitle="Weather, aircraft limits and airspace"
      icon={Drone}
      iconClassName="bg-sky-700 text-white"
    >
      <SidebarSection title="Map type" className="space-y-3">
        <SegmentedControl size="sm" label="Map type" options={BASEMAPS} value={base} onChange={setBase} />
        <p className="text-xs leading-5 text-muted-foreground">
          No live airspace or NOTAM feed. Check{' '}
          <a
            className="font-medium text-foreground underline"
            target="_blank"
            rel="noreferrer"
            href="https://portal.navdrone.ca/"
          >
            NAV Drone
          </a>{' '}
          and{' '}
          <a
            className="font-medium text-foreground underline"
            target="_blank"
            rel="noreferrer"
            href="https://spaces.navcanada.ca/workspace/notam"
          >
            NAV CANADA NOTAMs
          </a>{' '}
          before flying.
        </p>
      </SidebarSection>
      <SidebarSection
        title="Forecast pin"
        icon={MapPin}
        className="space-y-2"
        actions={
          <button
            className="flex items-center gap-1 text-xs font-medium tabular-nums hover:underline"
            title="Centre on pin"
            onClick={() => map.current?.easeTo({ center: site })}
          >
            <LocateFixed size={14} />
            {site.lat.toFixed(4)}, {site.lng.toFixed(4)}
          </button>
        }
      >
        <div className="flex gap-2">
          <Button size="sm" variant={placing ? 'default' : 'outline'} onClick={() => setPlacing(!placing)}>
            <Crosshair />
            {placing ? 'Cancel placement' : 'Place on map'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const center = map.current?.getCenter()
              if (center) place(center)
            }}
          >
            Use map centre
          </Button>
        </div>
      </SidebarSection>
      <div ref={panelStart} />
      <TabBar
        className="sticky top-0 z-10 bg-background"
        idPrefix="drone"
        label="Drone planning"
        options={sections}
        stretch
        stacked
        variant="underline"
        value={section}
        onChange={changeSection}
      />
      {day && metric && (section === 'forecast' || section === 'wind' || section === 'aircraft') && (
        <div className="px-3 pt-3">
          <SegmentedControl
            label="Forecast day"
            size="sm"
            options={days.map((d, i) => ({ value: String(i), label: d.label }))}
            value={String(dayIndex)}
            onChange={(v) => {
              const d = days[Number(v)]
              setHour(Math.min(d.end - 1, d.start + index))
            }}
          />
        </div>
      )}
      {sections.map(({ value }) => (
        <div
          key={value}
          id={'drone-panel-' + value}
          role="tabpanel"
          aria-labelledby={'drone-tab-' + value}
          hidden={value !== section}
        >
          {value === 'forecast' && (
            <>
              <WeatherPanel
                layer={layer}
                onChange={setLayer}
                sample={sample}
                hour={hour}
                height={height}
                setHeight={setHeight}
                day={dayIndex}
                label={times[index]?.label}
                loading={active.loading}
                failed={active.failed}
                refresh={() => {
                  if (layer === 'radar') setRadarIndex(undefined)
                  else setHour(undefined)
                  active.refresh()
                }}
              >
                {forecast.data && day && (
                  <div className="space-y-2">
                    <div className="md:hidden">
                      <SelectField
                        label="Forecast hour · Pacific"
                        value={index}
                        onChange={(event) => setHour(day.start + Number(event.target.value))}
                      >
                        {times.map((t, i) => (
                          <option key={t.key} value={i}>
                            {t.tickLabel}
                          </option>
                        ))}
                      </SelectField>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Fetched {clock(forecast.data.fetchedAt)} PT
                      {stamp !== undefined && stamp + 3600 <= now ? ' · Past hour selected' : ''}
                    </p>
                  </div>
                )}
                {section === 'forecast' && comparison}
              </WeatherPanel>
              {stamp !== undefined && <SpaceWeather site={site} time={stamp} kp={kp} />}
            </>
          )}
          {value === 'wind' &&
            section === value &&
            (sample && day ? (
              <WindPanel
                sample={sample}
                start={day.start}
                end={day.end}
                hour={hour}
                height={height}
                setHeight={setHeight}
                setHour={setHour}
              />
            ) : (
              <p className="p-4 text-xs">
                {forecast.failed ? (
                  <button className="underline" onClick={forecast.refresh}>
                    Forecast unavailable. Retry
                  </button>
                ) : (
                  'Loading forecast…'
                )}
              </p>
            ))}
          {value === 'aircraft' && (
            <>
              <AircraftPanel
                models={models.data}
                model={aircraft}
                onModel={setAircraftId}
                limits={limits}
                onLimits={setLimits}
                failed={models.failed}
                retry={models.refresh}
              />
              {comparison && section === 'aircraft' && (
                <div className="p-3">
                  <p className="mb-2 text-xs font-medium">{times[index]?.label}</p>
                  {comparison}
                </div>
              )}
            </>
          )}
          {value === 'zones' && (
            <>
              {references.sidebar}
              {fires.sidebar}
              {aviation.sidebar}
            </>
          )}
          {value === 'checks' && (
            <Checklist
              site={site}
              stamp={stamp}
              key={JSON.stringify([site, aircraftId, stamp, height, limits])}
              label={
                (aircraft ? aircraft.brand + ' ' + aircraft.model : 'Custom aircraft') +
                ' · ' +
                (stamp ? times[index]?.label : 'No forecast time')
              }
            />
          )}
        </div>
      ))}
    </MapSidebarShell>
  )

  return (
    <MapSectionLayout
      sidebar={sidebar}
      table={table}
      desktopSidebarWidth={398}
      mobileInitialSheetState="collapsed"
      mobileSnapTo={placing ? 'collapsed' : undefined}
      mobileSnapKey={placing ? 'placing' : 'viewing'}
      selectedFeatureMobilePeek={{ title: 'Drone forecast', subtitle: layer === 'off' ? 'Weather layers off' : title }}
    >
      <Map
        ref={map}
        styles={STYLES}
        center={PRINCE_GEORGE}
        zoom={9}
        minZoom={2}
        maxZoom={19}
        renderWorldCopies={false}
        controls={<MapControls position="top-right" showCompass showLocate />}
      >
        <MapTableBridge table={table} />
        <BasemapLayers base={base} />
        {frame && <RadarLayer path={frame.path} />}
        {references.layers}
        {fires.layer}
        <AviationLayers places={aviation.places} zones={aviation.zones} />
        {metric && samples && (
          <ForecastMarkers site={site} samples={samples} metric={metric} hour={hour} height={height} />
        )}
        <MapDrawCapture active={placing} onPoint={([lng, lat]) => place({ lng, lat })} />
        <MapMarker longitude={site.lng} latitude={site.lat} draggable onDragEnd={place} className="z-10">
          <MarkerContent className="flex size-10 cursor-grab items-center justify-center rounded-full border-2 border-white bg-sky-700 text-white shadow-lg">
            <Drone aria-label="Forecast pin" size={23} />
            {value && (
              <span className="absolute bottom-11 whitespace-nowrap rounded-full bg-sky-800 px-2.5 py-1 text-xs font-semibold tabular-nums text-white shadow">
                {value}
              </span>
            )}
          </MarkerContent>
          <MarkerTooltip>Drag to move the forecast pin</MarkerTooltip>
        </MapMarker>
        <MapOverlay position="top-left" className="pointer-events-none !top-16 max-w-[240px] px-3 py-2 text-xs">
          <p className="font-semibold">{placing ? 'Click to place the forecast pin' : title}</p>
          <p className="mt-1 text-muted-foreground">
            {active.failed
              ? 'Data unavailable'
              : active.loading
                ? 'Loading weather…'
                : description
                  ? (metric === 'wind'
                      ? height + ' m wind' + (height === 20 ? ' (estimated)' : '') + ' · arrows show flow'
                      : description.detail) +
                    ' · ' +
                    description.unit
                  : frame
                    ? 'Observation · coverage varies'
                    : 'Weather layers off'}
          </p>
          {metric && description && sample && (
            <MapSteppedLegend
              className="mt-2 w-[210px]"
              bands={description.scale.bins.map((bin, i) => ({
                color: bin.color,
                label: i === 0 ? '<' + bin.max : bin.min + '+',
              }))}
            />
          )}
          {references.summary}
          {aviation.matches.length > 0 && (
            <p className="mt-1 font-medium text-amber-800 dark:text-amber-300">
              Pin inside {aviation.matches.length} imported {aviation.matches.length === 1 ? 'zone' : 'zones'}
            </p>
          )}
          <p className="mt-1 text-muted-foreground">No live airspace or NOTAM feed</p>
        </MapOverlay>
        {times.length > 0 && (
          <MapTimeline
            key={layer === 'radar' ? 'radar' : 'forecast'}
            buckets={times}
            label={layer === 'radar' ? 'Radar time' : 'Forecast time'}
            value={index}
            onValueChange={layer === 'radar' ? setRadarIndex : (i) => setHour((day?.start ?? 0) + i)}
            summary={layer === 'radar' ? 'RainViewer · observations' : 'Open-Meteo · hourly forecast'}
            values={histogram}
            formatValue={(v) => v.toFixed(1)}
            valueLabel={description?.unit}
            minLabelPx={55}
          />
        )}
      </Map>
    </MapSectionLayout>
  )
}
