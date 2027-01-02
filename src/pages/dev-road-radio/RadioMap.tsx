import { useEffect, useMemo, type ReactNode } from 'react'
import { useClearOfSheets } from '@/components/map/useClearOfSheets'
import { Map, MapScaleBar, useMap, WORKSPACE_MAP_CONTROLS } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer, MapPolygonLabels } from '@/components/ui/map-layers'
import { basemapStyles } from '@/components/ui/map-satellite-imagery'
import { LegendItem, MapLegendNote, MapLegendPanel } from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { featuresBounds } from '@/lib/featureBounds'
import { districtSource, palette, pointSource, type Atlas, type RecordRow, type District, type Point } from './model'

import { inks, layerNames, type Visibility, type Kind } from './layerModel'
const province: [number, number, number, number] = [-139.1, 48.2, -114, 60.1]
const radius = ['interpolate', ['linear'], ['zoom'], 3, 2.5, 6, 4, 9, 6.5]
const colors = ['match', ['get', 'category'], ...Object.entries(palette).flat(), '#64748b']
export type Focus = { areas: District[]; point?: Point }
function Camera({ focus }: { focus: Focus }) {
  const { map, isLoaded } = useMap()
  const [lng, lat] = focus.point ?? []
  useClearOfSheets(lng != null && lat != null ? { lng, lat } : null)
  useEffect(() => {
    if (!map || !isLoaded) return
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450
    if (focus.point) map.easeTo({ center: focus.point, zoom: Math.max(map.getZoom(), 8.5), duration })
    else map.fitBounds(featuresBounds(focus.areas) ?? province, { padding: 24, duration })
  }, [map, isLoaded, focus])
  return null
}

type Props = {
  atlas: Atlas
  district: string
  focus: Focus
  selected?: RecordRow
  shown: RecordRow[]
  observations: RecordRow[]
  visible: Visibility
  personal: boolean
  choose: (r: RecordRow) => void
  chooseDistrict: (code: string) => void
  children: ReactNode
}
export function RadioMap({
  atlas,
  district,
  focus,
  selected,
  shown,
  observations,
  visible,
  personal,
  choose,
  chooseDistrict,
  children,
}: Props) {
  const areas = useMemo(() => districtSource(atlas.data.districts), [atlas])
  // Keep personal coordinates off the public map. Pan, selection and search leave both sources intact.
  const points = useMemo(() => pointSource(atlas.labels), [atlas])
  const notes = useMemo(() => pointSource(personal ? observations : []), [personal, observations])
  const filter = useMemo(() => ['in', ['get', 'id'], ['literal', shown.map((r) => r.id)]], [shown])
  const active = useMemo(() => new Set(shown.map((r) => r.id)), [shown])
  return (
    <Map
      bounds={province}
      fitBoundsOptions={{ padding: 20 }}
      renderWorldCopies={false}
      controls={WORKSPACE_MAP_CONTROLS}
      fallbackStyles={basemapStyles('none')}
      attributionControl={{
        compact: true,
        customAttribution:
          '© Province of British Columbia · ISED' +
          (visible.km && !personal
            ? ' · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>'
            : ''),
      }}
    >
      <Camera focus={focus} />
      {children}
      <MapScaleBar position="bottom-left" />
      <MapFillLayer
        data={areas}
        layerOrder={1}
        fillColor="#248779"
        fillOpacity={district ? ['case', ['==', ['get', 'id'], district], 0.18, 0.02] : 0.075}
        lineWidth={1}
        lineColor="#498f83"
        selectedId={district || null}
        interactive={!personal}
        hoverHtml={(p) =>
          mapTooltipHtml({ title: String(p.name), subtitle: 'Natural resource district', footer: 'Select to filter' })
        }
        onFeatureClick={(id) => chooseDistrict(String(id))}
      />
      <MapCircleLayer
        sourceKey="road-radio-labels"
        layerOrder={2}
        data={points}
        visible={!personal && visible.labels}
        pickPriority={2}
        color={colors}
        radius={radius}
        strokeWidth={0.9}
        filter={filter}
        selectedId={selected?.id}
        onFeatureClick={(id) => {
          const r = atlas.records.get(String(id))
          if (r && active.has(r.id)) choose(r)
        }}
        hoverHtml={({ id }) => {
          const r = atlas.records.get(String(id))
          return r
            ? mapTooltipHtml({
                title: r.name,
                subtitle: r.channel + ' · ' + atlas.channels.get(r.channel)?.mhz + ' MHz',
                lines: [r.sheet?.name + ' · ' + r.date],
                footer: r.status + ' · Map text only',
              })
            : null
        }}
      />
      <MapCircleLayer
        sourceKey="road-radio-notes"
        layerOrder={3}
        data={notes}
        visible={personal}
        pickPriority={3}
        color={palette['Personal note']}
        radius={6}
        selectedId={personal ? selected?.id : null}
        onFeatureClick={(id) => {
          const r = observations.find((n) => n.id === id)
          if (r) choose(r)
        }}
        hoverHtml={({ id }) => {
          const r = observations.find((n) => n.id === id)
          return r
            ? mapTooltipHtml({
                title: r.name,
                subtitle: r.channel + ' · ' + r.date,
                footer: 'Personal observation · unverified',
              })
            : null
        }}
      />
      <MapPolygonLabels
        items={personal || visible.labels ? shown : []}
        minZoom={7}
        getId={(r) => r.id}
        getLabel={(r) =>
          r.status === 'Conflict' ? 'Check sources' : r.status === 'Proposed' ? r.channel + ' (proposed)' : r.channel
        }
        getAnchor={(r) => r.point ?? null}
        className="-translate-y-4"
      />
      <MapLegendPanel title={personal ? 'Personal notes' : 'Planning layers'} collapsible defaultCollapsed="mobile">
        {personal ? (
          <LegendItem color={palette['Personal note']} label="Unverified observation" />
        ) : (
          <>
            {(Object.keys(visible) as Kind[])
              .filter((k) => k !== 'labels' && visible[k])
              .map((k) => (
                <LegendItem key={k} color={inks[k]} label={layerNames[k]} />
              ))}
            {visible.labels && (
              <>
                <LegendItem color={palette.Road} label="Road or stretch" />
                <LegendItem color={palette.Area} label="Area or location" />
              </>
            )}
            <LegendItem color={palette.Conflict} label="Source conflict" />
            <LegendItem color={palette.Proposed} label="Proposed" />
            <MapLegendNote>
              Teal district outlines are administrative. Traced shapes are candidates. Follow posted signs.
            </MapLegendNote>
          </>
        )}
      </MapLegendPanel>
    </Map>
  )
}
