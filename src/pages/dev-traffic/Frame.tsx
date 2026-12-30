import { useIsMobile } from '@/hooks/useIsMobile'
import { MapTableBridge, type MapTableController } from '@/components/map/useMapTable'
import { useMemo, useEffect, type ReactNode } from 'react'
import { MapSectionLayout, MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { Map, MapControls, MapScaleBar, MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import { MapSidebarShell } from '@/components/ui/map-panels'
import { StyledSelect } from '@/components/ui/form-field'
import { ExternalLink } from '@/components/ui/text-button'
import { query } from './database'
import { MapCircleLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { TrafficSources } from './TrafficSources'
import { views, ViewPicker, type ViewProps, type View } from './ViewPicker'
import type { Study } from './model'

export type AnalysisProps = ViewProps & { view: Exclude<View, 'volumes'> }
type Coords = [number, number]
function Follow({ center, zoom }: { center: Coords; zoom: number }) {
  const { map } = useMap()
  const mobile = useIsMobile()
  const [lng, lat] = center
  useEffect(() => {
    map?.easeTo({
      center: [lng, lat],
      zoom,
      duration: 380,
      offset: [0, mobile ? -map.getContainer().clientHeight * 0.21 : 0],
    })
  }, [map, lng, lat, zoom, mobile])
  return null
}

export function Frame({
  db,
  view,
  onView,
  center,
  zoom,
  children,
  mapContent,
  table,
  peek,
  subtitle,
}: AnalysisProps & {
  center: Coords
  zoom: number
  children: ReactNode
  table?: MapTableController
  mapContent: ReactNode
  peek: string
  subtitle: string
}) {
  const item = views.find((v) => v.value === view)!
  return (
    <MapSectionLayout
      table={table}
      desktopSidebarWidth={410}
      mobileSnapTo="half"
      mobileSnapKey={view}
      mobilePeekTitle={peek}
      mobilePeekSubtitle={subtitle}
      sidebar={
        <MapSidebarShell
          className={MAP_SIDEBAR_CLASS}
          title={view === 'vehicles' ? 'Vehicle mix' : item.label}
          icon={item.icon}
          iconClassName="bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
          actions={
            <>
              {table?.button}
              <TrafficSources db={db} />
            </>
          }
        >
          <div className="space-y-4 p-4 text-sm tabular-nums">{children}</div>
        </MapSidebarShell>
      }
    >
      <Map
        center={center}
        zoom={zoom}
        styles={mapStyles}
        controls={<MapControls position="top-right" showZoom showFullscreen />}
      >
        {table && <MapTableBridge table={table} />}
        <Follow center={center} zoom={zoom} />
        {mapContent}
        <ViewPicker view={view} onView={onView} />
        <MapScaleBar />
      </Map>
    </MapSectionLayout>
  )
}
const mapStyles = { light: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json' }

export function Pin({ position, value, caption }: { position: Coords; value: string; caption: string }) {
  return (
    <MapMarker longitude={position[0]} latitude={position[1]}>
      <MarkerContent>
        <div className="pointer-events-none flex -translate-y-[calc(50%-8px)] flex-col items-center">
          <div className="mb-1 rounded-xl border-2 border-white bg-indigo-700 px-3 py-2 text-center text-white shadow-lg">
            <div className="whitespace-nowrap text-base font-bold tabular-nums">{value}</div>
            <div className="whitespace-nowrap text-[11px]">{caption}</div>
          </div>
          <span className="size-4 rounded-full border-[3px] border-white bg-indigo-700 shadow-md" />
        </div>
      </MarkerContent>
    </MapMarker>
  )
}

export function StudySelect({ items, study, choose }: { items: Study[]; study: Study; choose: (id: string) => void }) {
  return (
    <label className="block space-y-1 text-xs font-medium">
      <span>Location and survey date</span>
      <StyledSelect aria-label="Location and survey date" value={study.id} onChange={(e) => choose(e.target.value)}>
        {items.map((s) => (
          <option key={s.id} value={s.id}>
            {s.title} · {s.day} · {s.source}
          </option>
        ))}
      </StyledSelect>
    </label>
  )
}

export function StudySource({ db, study }: Pick<AnalysisProps, 'db'> & { study: Study }) {
  const note = query<{ detail: string }>(
    db,
    `SELECT detail FROM survey_imports JOIN sources ON id='survey-'||survey
     WHERE url=? AND status IN ('turns','pedestrian observations') AND detail<>''`,
    [study.url],
  )[0]?.detail
  return (
    <>
      {note && <p className="text-xs leading-relaxed text-muted-foreground">{note}</p>}
      <ExternalLink href={study.url}>
        {study.source === 'BC' ? 'Original survey archive (ZIP)' : 'City count sheet (PDF)'}
      </ExternalLink>
    </>
  )
}

export function StudyMap({
  items,
  study,
  choose,
  caption,
  value,
}: {
  items: Study[]
  study: Study
  choose: (id: string) => void
  caption: string
  value: string
}) {
  // Show a single marker per coordinate. The selector retains every survey date.
  const data = useMemo(() => {
    const points = new globalThis.Map<string, Study>()
    for (const s of items) {
      const key = [s.lon, s.lat].join(',')
      if (!points.has(key)) points.set(key, s)
    }
    return {
      type: 'FeatureCollection' as const,
      features: Array.from(points.values(), (s) => ({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [s.lon, s.lat] },
        properties: { id: s.id, title: s.title, day: s.day },
      })),
    }
  }, [items])
  return (
    <>
      <MapCircleLayer
        data={data}
        color="#6551c9"
        radius={7}
        strokeWidth={2}
        onFeatureClick={choose}
        hoverHtml={(p) => mapTooltipHtml({ title: String(p.title), subtitle: String(p.day) })}
      />
      <Pin position={[study.lon, study.lat]} value={value} caption={caption} />
    </>
  )
}
