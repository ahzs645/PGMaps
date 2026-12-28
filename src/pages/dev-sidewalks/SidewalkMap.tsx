import { useMemo, type ReactNode } from 'react'
import { useClearOfSheets } from '@/components/map/useClearOfSheets'
import { Map as BaseMap, MapControls } from '@/components/ui/map'
import { MapCircleLayer, MapLineLayer } from '@/components/ui/map-layers'
import { useFlyToSelection } from '@/components/ui/map-fly-to'
import { LegendItem, MapLegendNote, MapLegendPanel } from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { VERDICTS, verdictOf, type Traveller, type Verdict } from '@/lib/sidewalks/travellers'
import { FINDINGS, type Finding, type SidewalkCity } from '@/lib/sidewalks/types'
import { withBase } from '@/lib/dataUrl'
import { formatNumber } from '@/lib/format'
import { CURB_COLORS, FINDING_LOOK, GAP_COLOR, reasonText, STEPS_COLOR, STOP_COLOR, VERDICT_LOOK } from './look'

/** A place chosen from the list, to go to. The nonce goes up each time, so the same place can be chosen twice. */
export type Focus = { center: [number, number]; nonce: number }
export type Shown = Record<'gaps' | 'stops' | 'curbs' | 'steps' | Finding, boolean>

const points = <T extends { point: [number, number] }>(items: T[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: items.map(({ point, ...rest }, id) => ({
    type: 'Feature',
    id,
    properties: { id, ...rest },
    geometry: { type: 'Point', coordinates: point },
  })),
})

type Props = {
  city: SidewalkCity
  traveller: Traveller
  shown: Shown
  selected: number | null
  focus: Focus | null
  onSelect: (piece: number) => void
  deferResize: boolean
  children: ReactNode
}

export function SidewalkMap({ city, traveller, shown, selected, focus, onSelect, deferResize, children }: Props) {
  // Paint, not data: another traveller recolours the same lines.
  const [color, width] = useMemo(() => {
    const ids = Object.fromEntries(VERDICTS.map((verdict) => [verdict, [] as number[]])) as Record<Verdict, number[]>
    city.pieces.forEach((piece, id) => ids[verdictOf(piece, city.walks[piece.walk], traveller).verdict].push(id))
    const pick = (key: 'color' | 'width') => [
      'match',
      ['get', 'id'],
      ...VERDICTS.flatMap((verdict) => (ids[verdict].length ? [ids[verdict], VERDICT_LOOK[verdict][key]] : [])),
      VERDICT_LOOK.clear[key],
    ]
    return [pick('color'), pick('width')]
  }, [city, traveller])
  const crossings = useMemo(() => points(city.crossings), [city])
  const stops = useMemo(() => points(city.stops), [city])
  const steps = useMemo(() => points(city.steps), [city])
  const found = useMemo(() => points(city.survey?.found.filter(({ kind }) => shown[kind]) ?? []), [city, shown])
  return (
    <BaseMap
      bounds={[-122.83, 53.86, -122.72, 53.95]}
      fitBoundsOptions={{ padding: 12 }}
      deferResize={deferResize}
      controls={<MapControls position="top-right" showLocate showFullscreen />}
      attributionControl={{
        compact: true,
        customAttribution: '© OpenStreetMap, City of Prince George, Province of British Columbia (LidarBC)',
      }}
    >
      <ClearOfSheets />
      <GoTo focus={focus} />
      {children}
      <MapLineLayer
        data={withBase(`/data/sidewalks/${city.city}-gaps.geojson`)}
        layerOrder={10}
        color={GAP_COLOR}
        width={2.5}
        opacity={0.8}
        dashArray={[1.5, 1.5]}
        visible={shown.gaps}
        hoverHtml={({ id }) => {
          const gap = city.streets.gaps[Number(id)]
          return mapTooltipHtml({
            title: gap.name,
            subtitle: `${formatNumber(gap.metres)} m with no sidewalk listed`,
            footer: `${formatNumber(gap.people)} people within 400 m`,
          })
        }}
      />
      <MapLineLayer
        data={withBase(`/data/sidewalks/${city.city}-pieces.geojson`)}
        layerOrder={20}
        pickPriority={1}
        color={color}
        width={width}
        opacity={0.95}
        selectedId={selected}
        onFeatureClick={(id) => onSelect(Number(id))}
        hoverHtml={({ id }) => {
          const piece = city.pieces[Number(id)]
          const walk = city.walks[piece.walk]
          const { verdict, reason } = verdictOf(piece, walk, traveller)
          return mapTooltipHtml({
            title: walk.name,
            subtitle: `${VERDICT_LOOK[verdict].label}: ${reasonText(reason, piece, walk)}`,
            footer: `${piece.metres} m of ${walk.kind}`,
          })
        }}
      />
      <MapCircleLayer
        data={crossings}
        layerOrder={30}
        pickPriority={2}
        color={[
          'match',
          ['get', 'curb'],
          'lowered',
          CURB_COLORS.lowered,
          'raised',
          CURB_COLORS.raised,
          CURB_COLORS.unknown,
        ]}
        radius={4.5}
        strokeColor="#ffffff"
        strokeWidth={1.2}
        visible={shown.curbs}
        hoverHtml={({ curb, signal }) =>
          mapTooltipHtml({
            title: signal ? 'Crossing with a signal' : 'Crossing',
            subtitle: curb === 'unknown' ? 'Curb not recorded' : `Curb ${String(curb)}`,
          })
        }
      />
      <MapCircleLayer
        data={stops}
        layerOrder={31}
        pickPriority={2}
        color={STOP_COLOR}
        radius={4.5}
        strokeColor="#ffffff"
        strokeWidth={1.2}
        visible={shown.stops}
        hoverHtml={({ name }) => mapTooltipHtml({ title: String(name), subtitle: 'Bus stop with no sidewalk' })}
      />
      <MapCircleLayer
        data={steps}
        layerOrder={32}
        pickPriority={2}
        color={STEPS_COLOR}
        radius={5}
        strokeColor="#ffffff"
        strokeWidth={1.2}
        visible={shown.steps}
        hoverHtml={({ handrail }) =>
          mapTooltipHtml({ title: 'Steps', subtitle: handrail ? 'With a handrail' : 'Handrail not recorded' })
        }
      />
      <MapCircleLayer
        data={found}
        layerOrder={33}
        pickPriority={2}
        color={[
          'match',
          ['get', 'kind'],
          ...FINDINGS.flatMap((kind) => [kind, FINDING_LOOK[kind].color]),
          CURB_COLORS.unknown,
        ]}
        radius={4.5}
        strokeColor="#111827"
        strokeWidth={1}
        onFeatureClick={(_id, _event, { piece }) => typeof piece === 'number' && onSelect(piece)}
        hoverHtml={({ kind }) =>
          mapTooltipHtml({ title: FINDING_LOOK[kind as Finding].label, subtitle: `Noted in ${city.survey?.when}` })
        }
      />
      <MapLegendPanel title={traveller.label} collapsible defaultCollapsed="mobile">
        {VERDICTS.map((verdict) => (
          <LegendItem
            key={verdict}
            label={VERDICT_LOOK[verdict].label}
            color={VERDICT_LOOK[verdict].color}
            swatchShape="line"
          />
        ))}
        {shown.gaps && <LegendItem label="Main street, no sidewalk" color={GAP_COLOR} swatchShape="line" />}
        {shown.stops && <LegendItem label="Bus stop, no sidewalk" color={STOP_COLOR} />}
        {shown.curbs && <LegendItem label="Crossing, curb not recorded" color={CURB_COLORS.unknown} />}
        {shown.curbs && <LegendItem label="Crossing, curb lowered" color={CURB_COLORS.lowered} />}
        {shown.steps && <LegendItem label="Steps" color={STEPS_COLOR} />}
        {FINDINGS.filter((kind) => shown[kind]).map((kind) => (
          <LegendItem key={kind} label={FINDING_LOOK[kind].label} color={FINDING_LOOK[kind].color} />
        ))}
        <MapLegendNote>
          Lines are slope and width only. Curbs, slope across the path, cracks and snow do not change them.
        </MapLegendNote>
      </MapLegendPanel>
    </BaseMap>
  )
}

function GoTo({ focus }: { focus: Focus | null }) {
  useFlyToSelection(focus && { longitude: focus.center[0], latitude: focus.center[1] }, {
    zoom: 16,
    mode: 'ease',
    focusKey: focus?.nonce,
  })
  return null
}

function ClearOfSheets() {
  useClearOfSheets()
  return null
}
