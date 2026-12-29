import { useEffect, useMemo, type ReactNode } from 'react'
import { useClearOfSheets } from '@/components/map/useClearOfSheets'
import { Map as BaseMap, MapControls, useMap } from '@/components/ui/map'
import { useFlyToSelection } from '@/components/ui/map-fly-to'
import { MapCircleLayer, MapFillLayer } from '@/components/ui/map-layers'
import { LegendItem, MapLegendNote, MapLegendPanel } from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { withBase } from '@/lib/dataUrl'
import type { Fate } from '@/lib/treeChange/match'
import { squareShapes } from '@/lib/treeChange/squares'
import { TREE_ZOOM, type TreeCity, type TreePoint } from '@/lib/treeChange/types'
import { FATE_LOOK, heightText, SHADES, treeName, type Shading } from './look'

/** A tree chosen from the list, to go to. The nonce goes up each time, so the same tree can be chosen twice. */
export type Focus = { center: [number, number]; nonce: number }

type Props = {
  city: TreeCity
  shading: Shading
  /** Its place in the city's list, or null for the whole city. */
  community: number | null
  shown: Fate[]
  selected: number | null
  focus: Focus | null
  onSelect: (tree: TreePoint) => void
  deferResize: boolean
  children: ReactNode
}
const fateColor = [
  'match',
  ['get', 'fate'],
  ...Object.entries(FATE_LOOK).flatMap(([fate, { color }]) => [fate, color]),
  '#64748b',
]
const metres = (tenths?: number) => heightText(tenths === undefined ? null : tenths / 10)

export function TreeMap(props: Props) {
  const { city, shading, community, shown, selected, focus, onSelect, deferResize, children } = props
  const { bbox, surveys, squares, communities } = city
  const shapes = useMemo(() => squareShapes(city), [city])
  const steps = SHADES[shading]
  const shade = useMemo(
    () => [
      'step',
      ['get', shading],
      steps[0].color,
      ...steps.slice(1).flatMap(({ color }, i) => [steps[i].upTo, color]),
    ],
    [shading, steps],
  )
  // Crowns are drawn at their own width on the ground, and no smaller than a dot.
  const radius = useMemo(() => {
    const ground = (zoom: number) => (78271.517 * Math.cos((bbox[1] * Math.PI) / 180)) / 2 ** zoom
    const at = (zoom: number) => ['max', 1.6, ['/', ['get', 'width'], 20 * ground(zoom)]]
    return ['interpolate', ['exponential', 2], ['zoom'], 14, at(14), 16, at(16), 18, at(18), 22, at(22)]
  }, [bbox])
  return (
    <BaseMap
      bounds={bbox}
      fitBoundsOptions={{ padding: 12 }}
      deferResize={deferResize}
      controls={<MapControls position="top-right" showLocate showFullscreen />}
      attributionControl={{
        compact: true,
        customAttribution: 'Province of British Columbia (LidarBC), City of Prince George',
      }}
    >
      <Views focus={focus} bbox={community === null ? bbox : communities[community].bbox} />
      {children}
      <MapFillLayer
        data={shapes}
        layerOrder={10}
        fillColor={shade}
        fillOpacity={['interpolate', ['linear'], ['zoom'], TREE_ZOOM - 0.5, 0.7, TREE_ZOOM + 0.5, 0.15]}
        lineWidth={0}
        filter={community === null ? null : ['==', ['get', 'community'], community]}
        hoverHtml={({ id }) => {
          const square = Number(id)
          return mapTooltipHtml({
            title: `${squares.is[square]}% under trees in ${surveys[1]}`,
            subtitle: `${squares.was[square]}% in ${surveys[0]}`,
            footer: `This hectare lost ${squares.lost[square]}% and gained ${squares.gained[square]}%`,
          })
        }}
      />
      <MapCircleLayer
        data={{ pmtilesUrl: withBase(`/data/trees/${city.city}.pmtiles`), sourceLayer: 'trees' }}
        layerOrder={20}
        pickPriority={1}
        minZoom={TREE_ZOOM}
        color={fateColor}
        radius={radius}
        opacity={0.55}
        strokeColor={fateColor}
        strokeWidth={0.8}
        filter={['in', ['get', 'fate'], ['literal', shown]]}
        selectedId={selected}
        onFeatureClick={(_id, _event, properties) => onSelect(properties as TreePoint)}
        hoverHtml={(properties) => {
          const { id, fate, was, is } = properties as TreePoint
          return mapTooltipHtml({
            title: treeName(id),
            subtitle: FATE_LOOK[fate].label,
            footer: `${surveys[0]}: ${metres(was)} · ${surveys[1]}: ${metres(is)}`,
          })
        }}
      />
      <Legend shading={shading} surveys={surveys} shown={shown} town={city.town} />
    </BaseMap>
  )
}

function Legend({
  shading,
  surveys,
  shown,
  town,
}: Pick<Props, 'shading' | 'shown'> & Pick<TreeCity, 'surveys' | 'town'>) {
  return (
    <MapLegendPanel title={`Trees, ${surveys.join(' to ')}`} collapsible defaultCollapsed="mobile">
      <MapLegendNote>
        {shading === 'change'
          ? 'Land under trees in each hectare, percentage points'
          : `Land under trees in ${surveys[1]}`}
      </MapLegendNote>
      {SHADES[shading].map(({ label, color }) => (
        <LegendItem key={label} label={label} color={color} />
      ))}
      <MapLegendNote>Zoom in for single trees, within {town} m of a street or building</MapLegendNote>
      {(['gone', 'new', 'unclear', 'standing'] as const)
        .filter((fate) => shown.includes(fate))
        .map((fate) => (
          <LegendItem key={fate} label={FATE_LOOK[fate].label} color={FATE_LOOK[fate].color} />
        ))}
    </MapLegendPanel>
  )
}

function Views({ focus, bbox }: { focus: Focus | null; bbox: TreeCity['bbox'] }) {
  useClearOfSheets()
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (isLoaded) map?.fitBounds(bbox, { padding: 24, duration: 600 })
  }, [map, isLoaded, bbox])
  useFlyToSelection(focus && { longitude: focus.center[0], latitude: focus.center[1] }, {
    zoom: 18,
    mode: 'ease',
    focusKey: focus?.nonce,
  })
  return null
}
