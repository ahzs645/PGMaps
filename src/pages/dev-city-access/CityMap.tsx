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
import { minutesText, type View } from './text'
import { LINK_COLORS, REASON_LOOK, TIME_CLASSES, timeColor, timeLabels } from './look'

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

type Props = {
  city: CityAccess
  view: View
  need: Need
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

export function CityMap({
  city,
  view,
  need,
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
  const blockState = useMemo(
    () =>
      Object.fromEntries(
        need.minutes.map((minutes, block) => [
          block,
          {
            color: view === 'help' ? REASON_LOOK[need.reason[block]].color : timeColor(minutes, need.standard),
          },
        ]),
      ),
    [need, view],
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
        customAttribution: '© OpenStreetMap, City of Prince George, Statistics Canada',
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
        visible={!building}
        selectedId={selectedBlock}
        onFeatureClick={(id) => onBlock(Number(id))}
        hoverHtml={({ id }) => {
          const block = Number(id)
          return mapTooltipHtml({
            title: `${need.label}: ${minutesText(need.minutes[block])}`,
            subtitle: [city.blocks.area[block], `${formatNumber(city.blocks.people[block])} people`]
              .filter(Boolean)
              .join(' · '),
            footer: view === 'help' ? REASON_LOOK[need.reason[block]].label : undefined,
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
        visible={!building}
        hoverHtml={({ name, kind }) => mapTooltipHtml({ title: String(name), subtitle: String(kind) })}
      />
      <MapLegendPanel
        title={building ? 'Proposed links' : view === 'help' ? 'What would help' : 'Quickest trip'}
        collapsible
        defaultCollapsed="mobile"
      >
        {building ? (
          <>
            <LegendItem label="Built so far" color={LINK_COLORS.built} swatchShape="line" />
            <LegendItem label="Later in the order" color={LINK_COLORS.next} swatchShape="line" />
            <LegendItem label="Adds nothing to this goal" color={LINK_COLORS.rest} swatchShape="line" />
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
        {!building && (
          <LegendItem
            label={need.id === 'everyday' ? 'Supermarkets, clinics and pharmacies' : need.label}
            color="#111827"
          />
        )}
        {!building && (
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
