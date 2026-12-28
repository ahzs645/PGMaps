import { useMemo, type ReactNode } from 'react'
import { useClearOfSheets } from '@/components/map/useClearOfSheets'
import { Map as BaseMap, MapControls } from '@/components/ui/map'
import { useFlyToSelection } from '@/components/ui/map-fly-to'
import { MapCircleLayer } from '@/components/ui/map-layers'
import { LegendItem, MapLegendNote, MapLegendPanel } from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import type { Fate } from '@/lib/treeChange/match'
import type { TreeArea } from '@/lib/treeChange/types'
import { FATE_LOOK, heightText, treeName } from './look'

/** A tree chosen from the list, to go to. The nonce goes up each time, so the same tree can be chosen twice. */
export type Focus = { center: [number, number]; nonce: number }

type Props = {
  area: TreeArea
  /** Drawn in this order, the last on top. */
  shown: Fate[]
  selected: number | null
  focus: Focus | null
  onSelect: (tree: number) => void
  deferResize: boolean
  children: ReactNode
}

export function TreeMap({ area, shown, selected, focus, onSelect, deferResize, children }: Props) {
  const { trees, bbox, surveys } = area
  const data = useMemo(() => {
    const of = Object.fromEntries(shown.map((fate) => [fate, [] as GeoJSON.Feature[]]))
    trees.fate.forEach((fate, id) =>
      of[fate]?.push({
        type: 'Feature',
        id,
        properties: { id, width: trees.width[id], fate },
        geometry: { type: 'Point', coordinates: trees.point[id] },
      }),
    )
    return { type: 'FeatureCollection' as const, features: shown.flatMap((fate) => of[fate]) }
  }, [trees, shown])
  // Crowns are drawn at their own width on the ground, and no smaller than a dot.
  const radius = useMemo(() => {
    const metres = (zoom: number) => (78271.517 * Math.cos((bbox[1] * Math.PI) / 180)) / 2 ** zoom
    const at = (zoom: number) => ['max', 1.6, ['/', ['get', 'width'], 2 * metres(zoom)]]
    return ['interpolate', ['exponential', 2], ['zoom'], 12, at(12), 15, at(15), 18, at(18), 22, at(22)]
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
      <Views focus={focus} />
      {children}
      <MapCircleLayer
        data={data}
        color={['match', ['get', 'fate'], ...shown.flatMap((fate) => [fate, FATE_LOOK[fate].color]), '#64748b']}
        radius={radius}
        opacity={0.55}
        strokeColor={['match', ['get', 'fate'], ...shown.flatMap((fate) => [fate, FATE_LOOK[fate].color]), '#64748b']}
        strokeWidth={0.8}
        selectedId={selected}
        onFeatureClick={(id) => onSelect(Number(id))}
        hoverHtml={({ id }) => {
          const tree = Number(id)
          return mapTooltipHtml({
            title: treeName(trees.number[tree]),
            subtitle: FATE_LOOK[trees.fate[tree]].label,
            footer: `${surveys[0]}: ${heightText(trees.before[tree])} · ${surveys[1]}: ${heightText(trees.after[tree])}`,
          })
        }}
      />
      <MapLegendPanel title={`Trees, ${surveys.join(' to ')}`} collapsible defaultCollapsed="mobile">
        {[...shown].reverse().map((fate) => (
          <LegendItem key={fate} label={FATE_LOOK[fate].label} color={FATE_LOOK[fate].color} />
        ))}
        <MapLegendNote>
          Circles are as wide as the crown. Found by computer from the air; none checked on site.
        </MapLegendNote>
      </MapLegendPanel>
    </BaseMap>
  )
}

function Views({ focus }: { focus: Focus | null }) {
  useClearOfSheets()
  useFlyToSelection(focus && { longitude: focus.center[0], latitude: focus.center[1] }, {
    zoom: 18,
    mode: 'ease',
    focusKey: focus?.nonce,
  })
  return null
}
