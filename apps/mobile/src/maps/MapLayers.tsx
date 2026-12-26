import { EV_AREA_PAINT, evDensityFill } from '@/maps/pgdata/evChargingModel'
import { ICBC_CRASH_TYPE_LEGEND } from '@/maps/pgdata/icbcData'
import { clusterCount } from './clusterCount'
import { CanueGrid } from './CanueGrid'
import { BasinsLayer, SurfaceRaster } from './EnvironmentalLayers'
import { ParcelLayers, type ParcelLayersState } from './ParcelLayers'
import { WinterRangeLayer } from './WinterRange'
import { warsRecordWeight } from '@/maps/pgdata/warsDensity'
import { CarrierLayers } from './CarrierLayers'
import { parcelTileURL, parcelSourceLayer } from '@/maps/parcelmap/release'
import { litterDensity, litterWeightStops } from '@/maps/pgdata/litterStyle'
import { monitorDensity } from '@/maps/airquality/density'
import { bcerDensity } from '@/maps/pgdata/bcerData'
import { waterDensity, waterWeightStops } from '@/maps/pgdata/water/density'
import { crimeDensity, crimeWeight } from '@/maps/pgdata/crimeData'
import { clusterRadius, litterClusters } from '@/lib/mapApps/clusters'
import { CRTC_COVERAGE_COLORS, CRTC_COVERAGE_PAINT, combinedCoverageOpacity } from '@/maps/networks/wirelessCoverage'
import { explorerHeat } from './mapExtras'
import { LitterHexLayer } from './LitterHexLayer'
import { DensityLayer } from './DensityLayer'
import type { Density } from '@/lib/mapApps/densityBalance'
import { explorerDensity } from '@/lib/mapApps/explorerDensity'
import type { MapAppId } from '@/lib/mapApps/catalogue'
import { TransitLayers, type transitCamera } from './TransitLayers'
import { routeNumber } from './transitDiagram'
import { STREET_ZOOM } from '@/maps/pgdata/lib/transitiveBundling'
import { above, referenceLine, referenceHalo } from './layerOrder'
import { boundaryFill } from '@/maps/airquality/constants'
import { openingViews } from '@/lib/mapApps/defaults'
import { CANUE_BOUNDARY_FILL_OPACITY } from '@/maps/pgdata/canue/paint'
import { parcels } from '@/lib/mapApps/legend'
import { droughtPaint } from '@/maps/drought/constants'
import { explorerPaint } from '@/lib/mapApps/explorer'
import { memo, useMemo, useRef, useState } from 'react'
import { useLiveAction } from '../components/useLiveAction'
import {
  ClusterImages,
  categoryBands,
  categoryRingName,
  clusterBands,
  carrierBands,
  ringKey,
  ringNames,
} from './ClusterImages'
import { pressCluster } from './pressCluster'
import { foodView } from '@/lib/mapApps/foodView'
import {
  GeoJSONSource,
  Layer,
  VectorSource,
  type FillLayerSpecification,
  type GeoJSONSourceRef,
} from '@maplibre/maplibre-react-native'
import type { countStyle } from '../basemap/styles'
import { ProjectLayers, ringCircles } from '../projects/ProjectLayers'
import type { Workspace } from './useMapWorkspace'

const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

type MapLayerProps = Pick<
  Workspace,
  | 'features'
  | 'shown'
  | 'foodRings'
  | 'individualPoints'
  | 'paint'
  | 'contrast'
  | 'colours'
  | 'projectFrame'
  | 'inField'
  | 'app'
  | 'inspect'
  | 'chooseHits'
  | 'expandCluster'
> & {
  assessment?: ParcelLayersState['overlay']
  icbcPoints?: boolean
  heat?: boolean
  storyPalette?: 'paper' | 'ink'
  tour?: import('../projects/reading').StoryTour
  hidePoints?: boolean
  hexes?: NonNullable<Workspace['extras']['litter']>['hexes']
  collisions?: NonNullable<Workspace['extras']['icbc']>['density'] | NonNullable<Workspace['extras']['wars']>['density']
  winter?: NonNullable<Workspace['extras']['wars']>['winter']['overlay']
  basins?: NonNullable<Workspace['extras']['flood']>['overlay']
  canueGrid?: Workspace['canueGrid']
  walk?: GeoJSON.FeatureCollection
  surface?: Workspace['extras']['surface']
  carriers?: NonNullable<Workspace['extras']['network']>['carriers']['selected']
  coverage?: Workspace['extras']['overlay']
  transitView?: ReturnType<typeof transitCamera>
  selectedRoute?: string
  counts: ReturnType<typeof countStyle>
  labels: boolean
  drawing: boolean
}

type Props = Pick<MapLayerProps, 'counts' | 'labels' | 'drawing' | 'transitView'> & {
  workspace: Workspace
  styleRevision: number
  /** What the map shows of these layers. */
  rendered(layers: string[]): Promise<GeoJSON.Feature[]>
}

// Forward only the inputs which affect native rendering. A new workspace is built
// on every screen update, and re-rendering a source can serialize all its GeoJSON.
export function MapLayers({ workspace: w, ...props }: Props) {
  const inspect = useLiveAction(w.inspect)
  const chooseHits = useLiveAction(w.chooseHits)
  const expandCluster = useLiveAction(w.expandCluster)
  return (
    <NativeLayers
      {...props}
      overlay={w.boundary.reference.overlay}
      features={w.features}
      icbcPoints={w.extras?.icbc?.points}
      heat={w.extras?.heat || w.airDensity}
      hidePoints={w.extras?.hidePoints}
      hexes={w.extras?.litter?.hexes}
      carriers={w.extras?.network?.carriers.selected}
      coverage={w.extras?.overlay}
      collisions={w.extras?.icbc?.density ?? w.extras?.wars?.density}
      assessment={w.assessment?.overlay}
      winter={w.extras?.wars?.winter.overlay}
      basins={w.extras?.flood?.overlay}
      surface={w.extras?.surface}
      canueGrid={w.canueGrid}
      walk={w.extras?.walkability?.data}
      selectedRoute={w.features.transit && w.highlight ? routeNumber(w.highlight) : undefined}
      shown={w.shown}
      foodRings={w.foodRings}
      individualPoints={w.individualPoints}
      paint={w.paint}
      contrast={w.contrast}
      colours={w.colours}
      projectFrame={w.projectFrame}
      storyPalette={w.presentation?.reader?.stage?.mode.theme}
      tour={w.presentation?.reader?.tour}
      inField={w.inField}
      app={w.app}
      inspect={inspect}
      chooseHits={chooseHits}
      expandCluster={expandCluster}
    />
  )
}

const NativeLayers = memo(function NativeLayers({
  styleRevision,
  overlay,
  rendered,
  ...props
}: MapLayerProps & {
  styleRevision: number
  rendered: Props['rendered']
  overlay: Workspace['boundary']['reference']['overlay']
}) {
  const [icons, setIcons] = useState(0)
  const chargers = props.shown === 'ev' && overlay && 'stats' in overlay ? overlay : undefined
  const categories = props.features.palette
  const records = props.projectFrame?.layers.find((l) => l.recordColors)?.recordColors
  // A Field sheet can temporarily replace the street style. Keep the generated
  // images while the Food source is hidden, even if the PDF has no labels.
  return (
    <>
      {props.foodRings || records || categories.length || props.shown === 'network' ? (
        <ClusterImages
          key={
            records?.join(',') ??
            (props.shown === 'network' ? 'network' : categories.length ? categories.join(',') : 'food')
          }
          records={records}
          categories={categories}
          mode={
            records
              ? 'record'
              : props.shown === 'network'
                ? 'carrier'
                : (props.foodRings ?? (categories.length ? 'category' : 'violations'))
          }
          clusters={() =>
            rendered(
              records
                ? ringCircles(props.projectFrame!)
                : props.features.groups.map((group) => 'result-clusters-' + group.id),
            )
          }
          data={records ? props.projectFrame : props.features}
          revision={styleRevision}
          refresh={setIcons}
        />
      ) : null}
      <GeoJSONSource id="map-order" data={empty}>
        {Object.values(above).map((id) => (
          <Layer key={id} type="circle" id={id} />
        ))}
      </GeoJSONSource>
      {!props.inField && props.shown === 'wars' && props.winter ? <WinterRangeLayer overlay={props.winter} /> : null}
      {!props.inField && props.shown === 'flood' && props.basins ? <BasinsLayer overlay={props.basins} /> : null}
      {!props.inField && props.shown === 'heatShade' && props.surface ? <SurfaceRaster state={props.surface} /> : null}
      {!props.inField && overlay ? (
        <GeoJSONSource
          id="map-reference-areas"
          data={overlay.data}
          onPress={
            !chargers || props.drawing
              ? undefined
              : (event) => {
                  const area = chargers.areas[Number(event.nativeEvent.features[0]?.properties?.row)]
                  if (area) props.inspect(area, true)
                }
          }
        >
          {overlay.max !== undefined ? (
            <Layer
              type="fill"
              id="map-reference-counts"
              beforeId={above.reference}
              paint={
                chargers
                  ? {
                      'fill-color': evDensityFill(overlay.max) as NonNullable<
                        FillLayerSpecification['paint']
                      >['fill-color'],
                      'fill-opacity': EV_AREA_PAINT.opacity,
                    }
                  : { 'fill-color': boundaryFill(openingViews.air.boundaryMetric, overlay.max), 'fill-opacity': 0.26 }
              }
            />
          ) : null}
          <Layer key="halo" type="line" id="map-reference-halo" beforeId={above.reference} paint={referenceHalo} />
          <Layer
            key="line"
            type="line"
            id="map-reference"
            beforeId={above.reference}
            paint={
              chargers
                ? {
                    'line-color': EV_AREA_PAINT.line,
                    'line-opacity': EV_AREA_PAINT.lineOpacity,
                    'line-width': EV_AREA_PAINT.width,
                  }
                : referenceLine
            }
          />
        </GeoJSONSource>
      ) : null}
      {!props.inField && props.shown === 'assessment' && props.assessment ? (
        <ParcelLayers overlay={props.assessment} />
      ) : null}
      {!props.inField && props.shown === 'openLitterMap' && props.hexes ? <LitterHexLayer hexes={props.hexes} /> : null}
      <DatasetLayers {...props} icons={icons} />
    </>
  )
})

type Heat = Pick<React.ComponentProps<typeof DensityLayer>, 'id' | 'density' | 'weightStops' | 'weight' | 'balanced'>
/** The one-layer heatmaps. The settings are the web page's, and each keeps its identity between renders. */
const mapHeats: Partial<Record<MapAppId, Heat>> = {
  openLitterMap: { id: 'litter-density', density: litterDensity, weightStops: litterWeightStops },
  water: { id: 'water-density', density: waterDensity, weightStops: waterWeightStops },
  bcer: { id: 'well-density', density: bcerDensity },
  air: { id: 'monitor-density', density: monitorDensity, weight: 1 },
}
const explorerHeats = new Map<string, Density | undefined>()
/** A layer's own heatmap, made once so that it keeps its identity between renders. */
function explorerLayerHeat(layer: string) {
  if (!explorerHeats.has(layer)) {
    const colors = explorerHeat(layer)
    explorerHeats.set(layer, colors && explorerDensity(colors))
  }
  return explorerHeats.get(layer)
}

function useDensity(w: MapLayerProps): Heat | undefined {
  const { collisions, features } = w
  return useMemo(() => {
    if (collisions) {
      const id = 'collision-density'
      if ('stops' in collisions) return { id, density: collisions, weightStops: collisions.stops }
      // WARS keeps the strength chosen in its own settings, relative to the view or fixed.
      const weight =
        collisions.weighting === 'animals'
          ? (['*', ['get', 'weight'], warsRecordWeight] satisfies Heat['weight'])
          : warsRecordWeight
      return { id, density: collisions, weight, balanced: false }
    }
    if (!w.heat) return
    if (w.app.id === 'crime') {
      const reports = features.groups.reduce((n, { data }) => n + data.features.length, 0)
      return { id: 'report-density', density: crimeDensity, weight: crimeWeight(reports) }
    }
    return mapHeats[w.app.id]
  }, [collisions, features, w.heat, w.app.id])
}

/** The geometry stays in stable native sources throughout pan, zoom and filter edits. */
function DatasetLayers(w: MapLayerProps & { icons: number }) {
  const { counts, labels, icons } = w
  const disabled = w.drawing || w.inField
  const sources = useRef(new Map<string, GeoJSONSourceRef>())
  const { explorer, groups, drought, transit } = w.features
  // MapLibre serializes object props on every render. Keep the exact wire
  // payload for the current dataset when returning from Field or changing paint.
  const shapes = useMemo(() => JSON.stringify(w.features.shapes), [w.features.shapes])
  const sourcesByGroup = useMemo(
    () => groups.map(({ data, ...group }) => ({ ...group, places: data, data: JSON.stringify(data) })),
    [groups],
  )
  const density = useDensity(w)
  const color = w.paint
  const clusters = labels && !w.individualPoints && !transit && !w.heat && !w.hidePoints && !w.icbcPoints
  const carrier = w.shown === 'network'
  const litter = w.app.id === 'openLitterMap'
  const { palette } = w.features
  const ringMode = carrier ? 'carrier' : (w.foodRings ?? (palette.length ? 'category' : undefined))
  const rings = clusters && !!ringMode
  const countColor = rings ? counts.ring.text : '#ffffff'
  const stroke = rings ? counts.ring.center : '#ffffff'
  // Field shares the native map. Suppress drawing and hit testing together
  // without sending a new multi-megabyte source on the way back to Explore.
  // Tile-backed ParcelMap must not fetch anything while Field is active.
  if (w.inField && (!w.shown || w.shown === 'parcelmap' || w.shown === 'projects')) return null
  const visibility = w.inField ? 'none' : 'visible'
  if (w.projectFrame)
    return (
      <ProjectLayers
        interactive={!disabled}
        expandCluster={w.expandCluster}
        icons={icons}
        frame={w.projectFrame}
        palette={w.storyPalette}
        tour={w.tour}
        labels={labels ? counts : undefined}
      />
    )
  if (w.shown === 'canue' && w.canueGrid)
    return w.inField ? null : <CanueGrid frames={w.canueGrid} inspect={disabled ? undefined : w.inspect} />
  if (w.shown === 'parcelmap')
    return (
      <VectorSource
        id="candidate-parcels"
        url={'pmtiles://' + parcelTileURL}
        onPress={
          disabled
            ? undefined
            : (event) => {
                const feature = event.nativeEvent.features[0]
                const p = feature?.properties
                if (!p) return
                w.inspect({
                  title: 'Parcel ' + (p.PID ?? feature.id ?? ''),
                  layer: 'ParcelMap',
                  geometry: feature.geometry,
                  detail: [
                    'Owner category · ' + (p.OWNER_TYPE ?? 'Unknown'),
                    p.REGIONAL_DISTRICT,
                    p.PARCEL_CLASS,
                    p.PARCEL_STATUS,
                    'Research only · verify ownership and access.',
                  ].filter(Boolean),
                })
              }
        }
      >
        <Layer
          id="candidates-fill"
          beforeId={above.shapes}
          type="fill"
          source-layer={parcelSourceLayer}
          paint={{
            'fill-color': parcels.candidate.color,
            'fill-opacity': parcels.opacity,
            'fill-outline-color': parcels.line,
          }}
        />
      </VectorSource>
    )
  return (
    <>
      {carrier && !w.inField && w.carriers?.length ? <CarrierLayers tiles={w.carriers} /> : null}
      {w.coverage && w.shown === 'network' && !w.inField ? (
        <GeoJSONSource
          id="crtc-coverage"
          data={w.coverage.json}
          onPress={
            disabled
              ? undefined
              : (event) => {
                  const selections = event.nativeEvent.features
                  const technologies = new Set(selections.map((f) => f.properties?.technology))
                  const rows = w.coverage?.technologies.filter(
                    ({ tech }) => technologies.has(tech) && !w.coverage?.hiddenTech.includes(tech),
                  )
                  if (rows?.length)
                    w.inspect({
                      title: 'Reported wireless coverage',
                      layer: 'CRTC',
                      detail: [
                        ...rows.map(({ tech, year }) => tech + (year ? ' · ' + year : '')),
                        'Combined carriers. Actual service varies.',
                      ],
                    })
                }
          }
        >
          {/* Preserve basemap detail where both technologies cover the same place. */}
          {w.coverage.technologies.flatMap(({ tech }) => {
            const layout = {
              visibility: w.coverage?.hiddenTech.includes(tech) ? ('none' as const) : ('visible' as const),
            }
            return [
              <Layer
                key={tech}
                id={'crtc-' + tech}
                type="fill"
                beforeId={above.shapes}
                layout={layout}
                filter={['==', ['get', 'technology'], tech]}
                paint={{
                  'fill-color': CRTC_COVERAGE_COLORS[tech],
                  'fill-opacity':
                    combinedCoverageOpacity(w.carriers?.length ?? 0) /
                    Math.max(1, w.coverage?.technologies.length ?? 1),
                }}
              />,
              <Layer
                key={tech + '-edge'}
                id={'crtc-' + tech + '-edge'}
                type="line"
                beforeId={above.shapes}
                layout={layout}
                filter={['==', ['get', 'technology'], tech]}
                paint={{
                  'line-color': CRTC_COVERAGE_PAINT.lineColor,
                  'line-opacity': CRTC_COVERAGE_PAINT.lineOpacity,
                  'line-width': CRTC_COVERAGE_PAINT.lineWidth,
                }}
              />,
            ]
          })}
        </GeoJSONSource>
      ) : null}
      {transit && w.transitView ? (
        <TransitLayers
          network={transit}
          camera={w.transitView}
          counts={counts}
          labels={labels}
          selected={w.selectedRoute && transit.rows.has(w.selectedRoute) ? w.selectedRoute : undefined}
          visibility={visibility}
          choose={disabled ? undefined : w.chooseHits}
        />
      ) : null}
      {w.walk ? (
        <GeoJSONSource id="walkability-grid" data={w.walk}>
          <Layer
            id="walkability-bands"
            beforeId={above.shapes}
            type="fill"
            layout={{ visibility }}
            paint={{ 'fill-color': ['get', 'color'], 'fill-opacity': 0.85 }}
          />
        </GeoJSONSource>
      ) : null}
      <GeoJSONSource
        id="map-results"
        data={shapes}
        onPress={
          disabled
            ? undefined
            : (event) => {
                w.chooseHits(event.nativeEvent.features)
              }
        }
      >
        <Layer
          id="map-areas"
          layout={{ visibility }}
          beforeId={above.shapes}
          type="fill"
          filter={['==', ['geometry-type'], 'Polygon']}
          paint={{
            'fill-color': color,
            'fill-opacity': w.walk
              ? 0.04
              : explorer
                ? explorerPaint.fillOpacity
                : drought
                  ? droughtPaint.fillOpacity
                  : w.shown === 'canue'
                    ? CANUE_BOUNDARY_FILL_OPACITY
                    : 0.58,
            'fill-outline-color':
              w.contrast && !drought ? '#475569' : w.shown === 'canue' ? 'rgba(51,65,85,0.38)' : color,
          }}
        />
        <Layer
          id="map-lines"
          layout={{ visibility }}
          beforeId={above.shapes}
          type="line"
          // Keep layer order and IDs stable when changing apps. Basins are all polygons.
          filter={['==', ['geometry-type'], drought ? 'Polygon' : 'LineString']}
          paint={{
            'line-color': drought ? (w.colours?.basinLine ?? droughtPaint.lineColor) : color,
            'line-width': drought ? droughtPaint.lineWidth : explorer ? explorerPaint.lineWidth : 3,
            'line-opacity': drought ? droughtPaint.lineOpacity : explorer ? explorerPaint.lineOpacity : 0.85,
          }}
        />
      </GeoJSONSource>
      {/* MapLibre freezes layer IDs. Rebuild the point source when its cluster and label support
          or its ring colours change; two maps can have the same number of colours.
          Its layers carry keys, because the library drops empty children and the rest would shift. */}
      {sourcesByGroup.map((group) => {
        const heat = w.heat && explorer ? explorerLayerHeat(group.id) : undefined
        return (
          <GeoJSONSource
            key={
              group.id +
              (rings
                ? ringMode === 'category'
                  ? ringKey('category', palette)
                  : (carrier ? 'network' : 'food') + '-clusters'
                : clusters
                  ? 'clusters'
                  : 'points')
            }
            ref={(source) => {
              if (source) sources.current.set(group.id, source)
              else sources.current.delete(group.id)
            }}
            clusterProperties={
              !rings
                ? undefined
                : ringMode === 'category'
                  ? categoryBands(palette)
                  : carrier
                    ? carrierBands
                    : clusterBands
            }
            id={'map-point-' + group.id}
            data={group.data}
            cluster={clusters}
            clusterRadius={litter ? litterClusters.clusterRadius : clusterRadius}
            clusterMaxZoom={litter ? litterClusters.clusterMaxZoom : w.app.id === 'food' ? foodView.clusterMaxZoom : 14}
            onPress={
              disabled
                ? undefined
                : (event) => {
                    if (pressCluster(event, sources.current.get(group.id), w.expandCluster, true)) return
                    w.chooseHits(event.nativeEvent.features)
                  }
            }
          >
            {density ? (
              <DensityLayer
                key={density.id}
                {...density}
                data={group.places}
                beforeId={w.collisions || litter ? above.reference : above.shapes}
                layout={{ visibility }}
              />
            ) : null}
            {heat ? (
              <DensityLayer
                key="heat"
                id={'explorer-heat-' + group.id}
                data={group.places}
                density={heat}
                weight={1}
                beforeId={above.shapes}
                layout={{ visibility }}
              />
            ) : null}
            <Layer
              key="clusters"
              id={'result-clusters-' + group.id}
              layout={{ visibility }}
              beforeId={above.points}
              type="circle"
              filter={['has', 'point_count']}
              paint={{
                'circle-color': rings ? counts.ring.center : '#17599a',
                'circle-stroke-width': 1.5,
                'circle-stroke-color': stroke,
                'circle-radius': rings
                  ? ['step', ['get', 'point_count'], 13, 10, 16, 25, 19, 50, 22]
                  : ['step', ['get', 'point_count'], 12, 10, 15, 100, 18],
              }}
            />
            <Layer
              key="points"
              id={'map-points-' + group.id}
              layout={{
                visibility:
                  w.hidePoints || w.icbcPoints || (w.collisions && !w.collisions.points) ? 'none' : visibility,
              }}
              beforeId={above.points}
              type="circle"
              minzoom={transit ? STREET_ZOOM : undefined}
              filter={['!', ['has', 'point_count']]}
              paint={{
                'circle-opacity': heat || density ? 0.25 : 1,
                'circle-radius': transit
                  ? 5
                  : rings || explorer
                    ? 6
                    : ['interpolate', ['linear'], ['zoom'], 5, 2, 12, 5, 16, 8],
                'circle-color': color,
                'circle-stroke-width': heat || density ? 0 : explorer || rings ? 1.5 : 1,
                'circle-stroke-color': stroke,
              }}
            />
            {w.icbcPoints ? (
              <Layer
                key="locations"
                id="icbc-locations"
                type="circle"
                beforeId={above.points}
                layout={{ visibility }}
                filter={['has', 'locationRadius']}
                paint={{
                  'circle-radius': ['get', 'locationRadius'],
                  'circle-color': ['get', 'locationColor'],
                  'circle-stroke-color': '#ffffff',
                  'circle-stroke-width': 1,
                }}
              />
            ) : null}
            {w.icbcPoints
              ? ICBC_CRASH_TYPE_LEGEND.map(({ id, color }) => (
                  <Layer
                    key={id}
                    id={'icbc-' + id}
                    type="circle"
                    beforeId={above.points}
                    layout={{ visibility }}
                    filter={['has', id]}
                    paint={{
                      'circle-radius': ['get', id],
                      'circle-color': color,
                      'circle-opacity': 0.9,
                      'circle-stroke-color': '#ffffff',
                      'circle-stroke-width': 1,
                    }}
                  />
                ))
              : null}
            {rings && ringMode ? (
              <Layer
                key={ringMode + '-' + icons}
                type="symbol"
                id="result-rings"
                beforeId={above.points}
                filter={['has', 'point_count']}
                layout={{
                  visibility,
                  'icon-image': ringMode === 'category' ? categoryRingName(palette) : ringNames[ringMode],
                  'icon-size': ['step', ['get', 'point_count'], 0.375, 10, 0.45, 25, 0.525, 50, 0.6],
                  'icon-allow-overlap': true,
                  'icon-ignore-placement': true,
                }}
              />
            ) : null}
            {clusters ? (
              <Layer
                key="counts"
                id={'result-counts-' + group.id}
                beforeId={above.points}
                type="symbol"
                filter={['has', 'point_count']}
                layout={{
                  visibility,
                  'text-field': clusterCount,
                  'text-font': counts.font,
                  'text-anchor': 'center',
                  'text-size': 12,
                  'text-allow-overlap': true,
                  'text-ignore-placement': true,
                }}
                paint={{
                  'text-color': countColor,
                  'text-halo-color': countColor,
                  'text-halo-width': counts.weightHalo,
                }}
              />
            ) : null}
          </GeoJSONSource>
        )
      })}
    </>
  )
}
