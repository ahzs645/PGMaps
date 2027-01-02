import { useMemo } from 'react'
import { localPoint, offsetPoint } from '@pgmaps/geo-toolkit/planning'
import { ScaleLegend } from '@pgmaps/geo-toolkit/ui/scale-legend'
import { useMap } from '@/components/ui/map'
import {
  MapCircleLayer,
  MapExtrusionLayer,
  MapFillLayer,
  MapLabelLayer,
  MapLineLayer,
} from '@/components/ui/map-layers'
import { LegendItem, MapLegendPanel, MapLegendSection } from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { formatMeasure } from '@/lib/format'
import { buildingLegendValue, MAP_COLORS as C, type StudioLayers, type styledBuildings } from './style'
import type { BBox, ContextData, LngLat, Study } from './types'

const ink = '#264355'
const outline = '#ffffff'
const tint = ['get', 'color'] as const
const metres = ['coalesce', ['get', 'displayHeightM'], 0] as const
const dashed = [3, 2]

/** Named and unnamed links get different strokes, not assumed right-of-way widths. */
function stroke(casing: number) {
  const width = (w: number) => ['case', ['==', ['get', 'name'], ''], w * 0.42 + casing, w + casing]
  return ['interpolate', ['exponential', 1.6], ['zoom'], 10, width(0.5), 15, width(5), 18, width(21), 21, width(70)]
}

const streetWidth = stroke(0),
  casingWidth = stroke(1.6)
const roadName = ['get', 'name'] as const
const namedRoads = ['!=', ['coalesce', roadName, ''], ''] as const
const localFont = ['Arial', 'sans-serif'] as const
const labelSize = ['interpolate', ['linear'], ['zoom'], 13, 11, 16, 12.5, 19, 14] as const
const pointSize = ['interpolate', ['linear'], ['zoom'], 11, 1, 15, 3, 19, 7]

export function metricGrid([w, s, e, n]: BBox) {
  const origin: LngLat = [(w + e) / 2, (s + n) / 2]
  const [halfX, halfY] = localPoint(origin, [e, n])
  const interval = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].find((m) => Math.max(halfX, halfY) <= m * 8) ?? 2000
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = []
  const add = (a: LngLat, b: LngLat) =>
    features.push({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: [offsetPoint(origin, ...a), offsetPoint(origin, ...b)] },
    })
  for (let x = -Math.floor(halfX / interval) * interval; x <= halfX; x += interval) add([x, -halfY], [x, halfY])
  for (let y = -Math.floor(halfY / interval) * interval; y <= halfY; y += interval) add([-halfX, y], [halfX, y])
  return { interval, lines: { type: 'FeatureCollection' as const, features } }
}

function tooltip(properties: Record<string, unknown>) {
  const { displayHeightM, displayFloors, footprintM2 } = properties
  return mapTooltipHtml({
    title: String(properties.name),
    subtitle: String(properties.source),
    rows: [
      [
        'Height',
        typeof displayHeightM === 'number'
          ? `${properties.heightM == null ? '≈ ' : ''}${formatMeasure(displayHeightM, 'm')}`
          : 'Unknown',
      ],
      ['Floors', typeof displayFloors === 'number' ? `${properties.floors == null ? '≈ ' : ''}${displayFloors}` : null],
      ['In site', typeof footprintM2 === 'number' ? formatMeasure(footprintM2, 'm²') : null],
      ['Use', typeof properties.use === 'string' ? properties.use : null],
    ],
  })
}

interface ContextProps {
  data: ContextData | null
  show: StudioLayers
  dark: boolean
  terrain: boolean
  local: boolean
  /** The trees are standing in the 3D map, so their dots are left out. */
  standingTrees: boolean
}
export function ContextLayers({ data, show, dark, terrain, local, standingTrees }: ContextProps) {
  const { map, isLoaded } = useMap()
  if (!data) return null
  const inkOpacity = terrain ? 0.38 : local ? 0.98 : 0.64
  return (
    <>
      {show.parks && (
        <MapFillLayer
          interactive={false}
          layerOrder={10}
          data={data.parks}
          fillColor={C.park}
          fillOpacity={terrain ? 0.12 : 0.46}
          lineColor={C.tree}
          lineOpacity={0.36}
        />
      )}
      {show.streets && (
        <>
          <MapLineLayer
            data={data.streets}
            interactive={false}
            sourceKey="studio-streets"
            layerOrder={11}
            color={dark ? '#0b1324' : '#bcc8cb'}
            width={casingWidth}
            opacity={inkOpacity}
          />
          <MapLineLayer
            data={data.streets}
            interactive={false}
            sourceKey="studio-streets"
            layerOrder={12}
            color={dark ? '#415369' : outline}
            width={streetWidth}
            opacity={inkOpacity}
          />
          {/* The local style omits a glyphs URL so MapLibre draws system fonts on the map canvas. */}
          {local && isLoaded && map && !map.getGlyphs() && (
            <MapLabelLayer
              data={data.streets}
              sourceKey="studio-streets"
              layerOrder={34}
              placement="line"
              visible={show.streetNames}
              minZoom={13}
              textField={roadName}
              filter={namedRoads}
              font={localFont}
              size={labelSize}
              spacing={340}
              color={dark ? outline : ink}
              haloColor={dark ? '#0b1324' : outline}
              haloWidth={1.75}
              opacity={terrain ? 0.72 : 0.94}
            />
          )}
        </>
      )}
      {show.cycling && (
        <MapLineLayer
          data={data.cycling}
          interactive={false}
          layerOrder={13}
          color={C.cycling}
          width={3}
          opacity={0.9}
          dashArray={dashed}
        />
      )}
      {show.trees && !standingTrees && (
        <MapCircleLayer
          interactive={false}
          data={data.trees}
          layerOrder={14}
          color={C.tree}
          radius={pointSize}
          opacity={0.82}
          strokeColor={outline}
          strokeWidth={0.6}
          hoverEnabled={false}
        />
      )}
      {show.stops && (
        <MapCircleLayer
          interactive={false}
          data={data.stops}
          layerOrder={15}
          color={C.stop}
          radius={5}
          strokeColor={outline}
          strokeWidth={1.6}
          hoverEnabled={false}
        />
      )}
    </>
  )
}

export function SiteOutline({ site, grid }: { site: Study['site']; grid?: ReturnType<typeof metricGrid> }) {
  const lines = useMemo<GeoJSON.FeatureCollection<GeoJSON.MultiLineString>>(
    () => ({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'MultiLineString', coordinates: site.coordinates }, properties: {} },
      ],
    }),
    [site],
  )
  return (
    <>
      {grid && (
        <MapLineLayer
          data={grid.lines}
          layerOrder={17}
          sourceTolerance={0}
          color={C.site}
          width={1}
          opacity={0.35}
          interactive={false}
        />
      )}
      <MapLineLayer
        sourceKey="studio-site"
        data={lines}
        layerOrder={18}
        sourceTolerance={0}
        color={outline}
        width={4}
        opacity={0.86}
        interactive={false}
      />
      <MapLineLayer
        sourceKey="studio-site"
        data={lines}
        layerOrder={19}
        sourceTolerance={0}
        color={C.site}
        width={2}
        opacity={0.94}
        dashArray={dashed}
        interactive={false}
      />
    </>
  )
}

interface BuildingProps {
  collection: ReturnType<typeof styledBuildings>
  selectedId: string | null
  pitched: boolean
  terrain: boolean
  drawing: boolean
  opacity: number
  onClick: (id: string) => void
}
export function BuildingLayers({ collection, selectedId, pitched, terrain, drawing, opacity, onClick }: BuildingProps) {
  const { data, legend } = collection
  const common = {
    data,
    selectedId,
    interactive: !drawing && !terrain,
    onFeatureClick: drawing || terrain ? undefined : onClick,
    hoverHtml: drawing || terrain ? undefined : tooltip,
    selectionColor: C.selected,
    layerOrder: 32,
  }
  if (!data.features.length) return null
  return (
    <>
      {pitched ? (
        <MapExtrusionLayer {...common} color={tint} height={metres} opacity={opacity} hoverColor="#78cbd4" />
      ) : (
        <MapFillLayer
          {...common}
          fillColor={tint}
          lineColor={ink}
          lineWidth={1.1}
          fillOpacity={opacity}
          lineOpacity={0.82}
          hoverFillOpacity={1}
        />
      )}
      {!drawing && !terrain && (
        <MapLegendPanel
          title="Buildings"
          collapsible
          defaultCollapsed="mobile"
          width="fit"
          contentClassName="max-w-[14rem]"
        >
          {legend.type === 'numeric' ? (
            <ScaleLegend
              legend={legend.scale}
              formatValue={(value) => buildingLegendValue(value, legend.scale.title)}
              showMissing={legend.missing}
            />
          ) : (
            <MapLegendSection title={legend.title}>
              {legend.items.map(({ color, label }, i) => (
                <LegendItem key={i} swatchShape="square" color={color} label={label} />
              ))}
            </MapLegendSection>
          )}
        </MapLegendPanel>
      )}
    </>
  )
}
