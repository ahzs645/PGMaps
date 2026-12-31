import { useMemo, type ReactNode } from 'react'
import { LegendItem, MapLegendNote, MapLegendPanel } from '@/components/ui/map-panels'
import { useClearOfSheets } from '@/components/map/useClearOfSheets'
import { Map as BaseMap, MapControls } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { REASONS } from '@/lib/cityAccess/measures'
import { peopleByReason, type Need } from '@/lib/cityAccess/need'
import type { CityAccess } from '@/lib/cityAccess/types'
import { withBase } from '@/lib/dataUrl'
import { formatNumber } from '@/lib/format'
import { minutesText, percentText, type View } from './text'
import {
  jobColor,
  JOB_CLASSES,
  LINK_COLORS,
  REASON_LOOK,
  riderClass,
  RIDER_CLASSES,
  TIME_CLASSES,
  timeColor,
  timeLabels,
} from './look'

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

type Props = {
  city: CityAccess
  view: View
  need: Need
  /** Jobs in reach of each block, when that is what is asked. */
  jobs: { reached: number[]; limit: number } | null
  route: string | null
  onRoute: (number: string) => void
  /** Each link's place in the chosen order, and how many of the order are built. */
  order: Map<number, number>
  built: number
  selectedBlock: number | null
  selectedLink: number | null
  onBlock: (block: number) => void
  onLink: (link: number) => void
  deferResize: boolean
  children: ReactNode
}

const jobRadius = (widest: number) => ['interpolate', ['linear'], ['sqrt', ['get', 'count']], 0, 1, 50, widest]

export function CityMap({
  city,
  view,
  need,
  jobs,
  route,
  onRoute,
  order,
  built,
  selectedBlock,
  selectedLink,
  onBlock,
  onLink,
  deferResize,
  children,
}: Props) {
  const building = view === 'build'
  const riding = view === 'bus'
  const shading = !building && !riding
  const { total, sites } = city.jobs
  const blockState = useMemo(
    () =>
      Object.fromEntries(
        need.minutes.map((minutes, block) => [
          block,
          {
            color: jobs
              ? jobColor(jobs.reached[block] / total)
              : view === 'help'
                ? REASON_LOOK[need.reason[block]].color
                : timeColor(minutes, need.standard),
          },
        ]),
      ),
    [need, view, jobs, total],
  )
  const [linkColor, linkWidth] = useMemo(() => {
    const steps = [...order.keys()]
    const pick = <T,>(done: T, next: T, rest: T) => [
      'case',
      ['in', ['get', 'id'], ['literal', steps.slice(0, built)]],
      done,
      ['in', ['get', 'id'], ['literal', steps.slice(built)]],
      next,
      rest,
    ]
    return [pick(LINK_COLORS.built, LINK_COLORS.next, LINK_COLORS.rest), pick(5, 2.5, 1.2)]
  }, [order, built])
  const [routeColor, routeWidth, ridersOf] = useMemo(() => {
    const byRoute = <T,>(value: (daily: number) => T, none: T) => [
      'match',
      ['get', 'routeShortName'],
      ...city.buses.routes.flatMap(({ number, daily }) => [number, value(daily)]),
      none,
    ]
    const none = riderClass(0)
    return [
      byRoute((daily) => riderClass(daily).color as string, none.color),
      byRoute((daily) => riderClass(daily).width as number, none.width),
      new Map(city.buses.routes.map((one) => [one.number, one])),
    ]
  }, [city])
  const jobSites = useMemo(
    (): GeoJSON.FeatureCollection => ({
      ...EMPTY,
      features: sites.map(({ point, jobs: count }, id) => ({
        type: 'Feature',
        properties: { id, count },
        geometry: { type: 'Point', coordinates: point },
      })),
    }),
    [sites],
  )
  const busyStops = useMemo(
    (): GeoJSON.FeatureCollection => ({
      ...EMPTY,
      features: city.buses.stops.map(({ id, name, daily, point }) => ({
        type: 'Feature',
        properties: { id, name, daily },
        geometry: { type: 'Point', coordinates: point },
      })),
    }),
    [city],
  )
  const places = useMemo((): GeoJSON.FeatureCollection => {
    const wanted = city.services.filter((service) =>
      need.id === 'everyday' ? service.everyday : service.id === need.id,
    )
    return {
      ...EMPTY,
      features: wanted.flatMap((service) =>
        service.places.map(({ name, point }, i) => ({
          type: 'Feature' as const,
          properties: { id: `${service.id}-${i}`, name, kind: service.label },
          geometry: { type: 'Point' as const, coordinates: point },
        })),
      ),
    }
  }, [city, need.id])
  const labels = timeLabels(need.standard)
  const reasons = new Set(peopleByReason(need).map((row) => row.reason))
  return (
    <BaseMap
      bounds={city.bbox}
      fitBoundsOptions={{ padding: 24 }}
      deferResize={deferResize}
      controls={<MapControls position="top-right" showLocate showFullscreen />}
      attributionControl={{
        compact: true,
        customAttribution: '© OpenStreetMap, City of Prince George, Statistics Canada, BC Transit',
      }}
    >
      <ClearOfSheets />
      {children}
      <MapFillLayer
        data={withBase(`/data/city-access/${city.city}-blocks.geojson`)}
        layerOrder={10}
        fillColor={['coalesce', ['feature-state', 'color'], '#cbd5e1']}
        featureState={blockState}
        fillOpacity={0.7}
        lineColor="#334155"
        lineWidth={0.4}
        lineOpacity={0.35}
        visible={shading}
        selectedId={selectedBlock}
        onFeatureClick={(id) => onBlock(Number(id))}
        hoverHtml={({ id }) => {
          const block = Number(id)
          return mapTooltipHtml({
            title: jobs
              ? `${formatNumber(jobs.reached[block])} jobs in ${jobs.limit} min · ${percentText(jobs.reached[block] / total)}`
              : `${need.label}: ${minutesText(need.minutes[block])}`,
            subtitle: [city.blocks.area[block], `${formatNumber(city.blocks.people[block])} people`]
              .filter(Boolean)
              .join(' · '),
            footer: view === 'help' && !jobs ? REASON_LOOK[need.reason[block]].label : undefined,
          })
        }}
      />
      <MapLineLayer
        data={withBase(`/data/city-access/${city.city}-links.geojson`)}
        layerOrder={20}
        pickPriority={1}
        color={linkColor}
        width={linkWidth}
        opacity={0.95}
        visible={building}
        selectedId={selectedLink}
        onFeatureClick={(id) => onLink(Number(id))}
        hoverHtml={({ id }) => {
          const link = city.links.links[Number(id)]
          const place = order.get(Number(id))
          return mapTooltipHtml({
            title: link.name,
            subtitle: `${link.km.toFixed(1)} km`,
            footer: place === undefined ? 'Adds nothing to this goal' : `Number ${place + 1} in the order`,
          })
        }}
      />
      <MapCircleLayer
        data={places}
        layerOrder={30}
        pickPriority={2}
        color="#111827"
        radius={5}
        strokeColor="#ffffff"
        strokeWidth={1.5}
        visible={shading && !jobs}
        hoverHtml={({ name, kind }) => mapTooltipHtml({ title: String(name), subtitle: String(kind) })}
      />
      <MapCircleLayer
        data={jobSites}
        layerOrder={30}
        pickPriority={2}
        color="#f97316"
        opacity={0.7}
        // The area stands for the jobs, and grows as the map comes closer so the shading shows from afar.
        radius={['interpolate', ['linear'], ['zoom'], 10, jobRadius(9), 14, jobRadius(26)]}
        strokeColor="#7c2d12"
        strokeWidth={0.5}
        visible={shading && !!jobs}
        hoverHtml={({ count }) =>
          mapTooltipHtml({ title: `About ${formatNumber(Number(count))} jobs`, subtitle: 'Estimated within its tract' })
        }
      />
      <MapLineLayer
        data={withBase('/data/transit/prince_george_gtfs_routes.geojson')}
        layerOrder={20}
        pickPriority={1}
        idProperty="routeShortName"
        color={routeColor}
        width={routeWidth}
        opacity={route ? ['case', ['==', ['get', 'routeShortName'], route], 1, 0.25] : 0.85}
        visible={riding}
        selectedId={route}
        onFeatureClick={onRoute}
        hoverHtml={({ routeShortName, routeLongName }) => {
          const riders = ridersOf.get(String(routeShortName))
          return mapTooltipHtml({
            title: `${routeShortName} ${routeLongName}`,
            subtitle: riders
              ? `${formatNumber(riders.daily)} boardings a weekday in ${city.buses.when}`
              : 'Riders not published',
          })
        }}
      />
      <MapCircleLayer
        data={busyStops}
        layerOrder={30}
        pickPriority={2}
        color="#111827"
        radius={6}
        strokeWidth={1.5}
        visible={riding}
        hoverHtml={({ name, daily }) =>
          mapTooltipHtml({
            title: String(name),
            subtitle: `${Math.round(Number(daily))} boardings a day in ${city.buses.when}`,
            footer: 'Had no shelter or bench',
          })
        }
      />
      <MapLegendPanel
        title={
          riding
            ? `Bus riders, ${city.buses.when}`
            : building
              ? 'Proposed links'
              : jobs
                ? `Jobs within ${jobs.limit} minutes`
                : view === 'help'
                  ? 'What would help'
                  : 'Quickest trip'
        }
        collapsible
        defaultCollapsed="mobile"
      >
        {riding ? (
          <>
            {RIDER_CLASSES.map(({ color, label }) => (
              <LegendItem key={color} label={label} color={color} swatchShape="line" />
            ))}
            <LegendItem label="Busy stop without a shelter or bench" color="#111827" />
          </>
        ) : building ? (
          <>
            <LegendItem label="Built so far" color={LINK_COLORS.built} swatchShape="line" />
            <LegendItem label="Later in the order" color={LINK_COLORS.next} swatchShape="line" />
            <LegendItem label="Adds nothing to this goal" color={LINK_COLORS.rest} swatchShape="line" />
          </>
        ) : jobs ? (
          <>
            {JOB_CLASSES.map(({ color, label }) => (
              <LegendItem key={color} label={label} color={color} swatchShape="square" />
            ))}
            <LegendItem label="Where the jobs are, by size" color="#f97316" />
          </>
        ) : view === 'help' ? (
          REASONS.filter((reason) => reasons.has(reason)).map((reason) => (
            <LegendItem
              key={reason}
              label={REASON_LOOK[reason].label}
              color={REASON_LOOK[reason].color}
              swatchShape="square"
            />
          ))
        ) : (
          TIME_CLASSES.map(({ color }, i) => (
            <LegendItem key={color} label={labels[i]} color={color} swatchShape="square" />
          ))
        )}
        {shading && !jobs && (
          <LegendItem
            label={need.id === 'everyday' ? 'Supermarkets, clinics and pharmacies' : need.label}
            color="#111827"
          />
        )}
        {shading && (
          <MapLegendNote>Shaded by census block. Big blocks at the edge of the city hold few people.</MapLegendNote>
        )}
      </MapLegendPanel>
    </BaseMap>
  )
}

function ClearOfSheets() {
  useClearOfSheets()
  return null
}
