import { useNow } from '@/components/ui/light-conditions'
import { useRead } from '@/lib/state/web/hooks'
import { basinAtom } from './state/reads'
import { HydrologyReadings } from '@pgmaps/geo-toolkit/ui/hydrology-readings'
import { Download, ZoomIn } from 'lucide-react'
import { MapPopup, useMap } from '@/components/ui/map'
import { MapFillLayer } from '@/components/ui/map-layers'
import { InlineAlert } from '@/components/ui/map-panels'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import { ResponsiveFeatureDetail, MobileFeatureCard } from '@/components/ui/mobile-feature-card'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { DEFAULT_LOCALE, formatNumber } from '@/lib/format'
import { isStream, itemKey, gaugeColor, stale, type Gauge, type Item, type Stream } from './hydrology'
import { useState } from 'react'
import { basinUrl } from './sources'

export const measure = (value: number | null, unit: string, digits = 2) =>
  value === null ? 'Unavailable' : formatNumber(value, { maximumFractionDigits: digits }) + unit
export const updateTime = (date: string | null) =>
  date
    ? new Date(date).toLocaleString(DEFAULT_LOCALE, { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' }) +
      ' UTC'
    : 'Time unavailable'

function StreamDetails({ stream, local }: { stream: Stream; local: boolean }) {
  const [show, setShow] = useState(false)
  const p = stream.properties
  const url = local ? null : basinUrl(p)
  const basin = useRead(basinAtom(show ? url : null))
  const props = basin.data?.features[0].properties
  return (
    <>
      <HydrologyReadings feature={stream} />
      {url && (
        <TextButton aria-pressed={show} onClick={() => setShow(!show)}>
          {show ? 'Hide' : 'Show'} upstream boundary
        </TextButton>
      )}
      {show && basin.loading && <InlineAlert loading>Tracing upstream…</InlineAlert>}
      {basin.error && (
        <InlineAlert tone="warning">
          Boundary unavailable. <TextButton onClick={basin.retry}>Retry</TextButton>
        </InlineAlert>
      )}
      {basin.data && (
        <>
          <MapFillLayer
            data={basin.data}
            layerOrder={0}
            fillColor="#0f9cab"
            fillOpacity={0.18}
            lineColor="#0d748a"
            lineOpacity={1}
            lineWidth={2}
          />
          <div className="flex justify-between gap-1">
            <span title="This delineation at the outlet can differ from the segment estimate.">
              Outlet boundary {props && typeof props.area_ha === 'number' && measure(props.area_ha / 100, ' km²')}
            </span>
            <TextButton
              onClick={() =>
                downloadText(
                  JSON.stringify({ ...basin.data, source: 'BC Freshwater Atlas via Hillcrest fwapg · OGL-BC' }),
                  `catchment-${p.id}.geojson`,
                  'application/geo+json',
                )
              }
            >
              Save boundary
            </TextButton>
          </div>
        </>
      )}
    </>
  )
}

function GaugeDetails({ gauge, local }: { gauge: Gauge; local: boolean }) {
  const p = gauge.properties
  const now = useNow(true).getTime()
  return (
    <>
      <HydrologyReadings feature={gauge} gaugeColor={gaugeColor(gauge)} />
      <p className="text-muted-foreground">
        {local ? 'Source' : 'RFC'} update · {updateTime(p.updatedAt)}
      </p>
      {stale(p.updatedAt, now) && (
        <InlineAlert tone="warning">No recent update. Check the source before using this reading.</InlineAlert>
      )}
      {!local && (
        <ExternalLink href={`https://wateroffice.ec.gc.ca/report/real_time_e.html?stn=${encodeURIComponent(p.id)}`}>
          Water Survey of Canada hydrograph
        </ExternalLink>
      )}
    </>
  )
}

export type Selection = { item: Item; point: [number, number] }
export function Details({
  selection: { item, point },
  local,
  source,
  onClose,
}: {
  selection: Selection
  local: boolean
  source: string
  onClose: () => void
}) {
  const { map } = useMap()
  const { id, name } = item.properties
  const description =
    (isStream(item) ? (local ? 'Segment' : 'FWA segment') : local ? 'Gauge' : 'WSC gauge') + ' · ' + id
  const body = (
    <div className="space-y-2 text-xs" key={itemKey(item)}>
      {isStream(item) ? <StreamDetails stream={item} local={local} /> : <GaugeDetails gauge={item} local={local} />}
      <div className="flex flex-wrap items-center gap-3 border-t pt-2">
        <TextButton onClick={() => map?.easeTo({ center: point, zoom: Math.min(map.getZoom() + 2, 18) })}>
          <ZoomIn className="size-3.5" />
          Zoom
        </TextButton>
        <TextButton
          onClick={() =>
            downloadText(
              JSON.stringify({ type: 'FeatureCollection', source, features: [item] }),
              'selection.geojson',
              'application/geo+json',
            )
          }
        >
          <Download className="size-3.5" />
          GeoJSON
        </TextButton>
        <ExternalLink href={`https://www.google.com/maps/search/?api=1&query=${point[1]},${point[0]}`}>
          Google Maps
        </ExternalLink>
      </div>
    </div>
  )
  return (
    <ResponsiveFeatureDetail
      popup={
        <MapPopup
          longitude={point[0]}
          latitude={point[1]}
          closeOnClick={false}
          onClose={onClose}
          key={itemKey(item)}
          className="max-h-[min(460px,calc(50cqh-3rem))] w-[286px] overflow-y-auto rounded-xl shadow-xl"
        >
          <MapPopupCard title={name} eyebrow={description} onClose={onClose}>
            {body}
          </MapPopupCard>
        </MapPopup>
      }
      card={
        <MobileFeatureCard
          cardKey={itemKey(item)}
          title={name}
          subtitle={description}
          initialVisibleHeight={360}
          onClose={onClose}
        >
          {body}
        </MobileFeatureCard>
      }
    />
  )
}
