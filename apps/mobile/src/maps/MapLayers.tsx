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
import { crimeDensity, crimeWeight } from '@/maps/pgdata/crimeData'
import { CELL_SITE_CLUSTER_RADIUS } from '@/maps/networks/cellSites'
import { CRTC_COVERAGE_COLORS, CRTC_COVERAGE_PAINT, combinedCoverageOpacity } from '@/maps/networks/wirelessCoverage'
import { explorerHeat } from './mapExtras'
import { TransitLayers, type transitCamera } from './TransitLayers'
import { routeNumber } from './transitDiagram'
import { STREET_ZOOM } from '@/maps/pgdata/lib/transitiveBundling'
import { above, referenceLine, referenceHalo } from './layerOrder'
import { boundaryFill } from '@/maps/airquality/constants'
import { openingViews } from '@/lib/mapApps/defaults'
import { CANUE_BOUNDARY_FILL_OPACITY } from '@/maps/pgdata/canue/paint'
import { parcels } from '@/lib/mapApps/legend'
import { droughtPaint } from '@/maps/drought/constants'
import { explorerPaint, explorerPoints } from '@/lib/mapApps/explorer'
import { memo, useMemo, useRef, useState } from 'react'
import { useLiveAction } from '../components/useLiveAction'
import { ClusterImages, clusterBands, carrierBands, ringNames } from './ClusterImages'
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
import { ProjectLayers } from '../projects/ProjectLayers'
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
  hideWells?: boolean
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
      hideWells={w.extras?.wells && w.extras.heat && !w.extras.wells.points}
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
  ...props
}: MapLayerProps & {
  styleRevision: number
  overlay: Workspace['boundary']['reference']['overlay']
}) {
  const [icons, setIcons] = useState(0)
  const chargers = props.shown === 'ev' && overlay && 'stats' in overlay ? overlay : undefined
  const records = props.projectFrame?.layers.find((l) => l.recordColors)?.recordColors
  // A Field sheet can temporarily replace the street style. Keep the generated
  // images while the Food source is hidden, even if the PDF has no labels.
  return (
    <>
      {props.foodRings || records || props.shown === 'network' ? (
        <ClusterImages
          key={records?.join(',') ?? (props.shown === 'network' ? 'network' : 'food')}
          records={records}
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
          <Layer type="line" id="map-reference-halo" beforeId={above.reference} paint={referenceHalo} />
          <Layer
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
      <DatasetLayers {...props} icons={icons} />
    </>
  )
})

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
    () => groups.map(({ data, ...group }) => ({ ...group, data: JSON.stringify(data) })),
    [groups],
  )
  const { sizes, opacity } = explorerPoints(groups.length)
  const color = w.paint
  const clusters = labels && !w.individualPoints && !transit && !w.heat && !w.icbcPoints
  const carrier = w.shown === 'network'
  const ringMode = carrier ? 'carrier' : w.foodRings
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
      {/* MapLibre freezes layer IDs. Rebuild the point source when its cluster and label support changes. */}
      {sourcesByGroup.map((group) => {
        const heat = w.heat && explorer ? explorerHeat(group.id) : undefined
        const density =
          w.collisions ??
          (w.heat && w.app.id === 'openLitterMap'
            ? litterDensity
            : w.heat && w.app.id === 'air'
              ? monitorDensity
              : w.heat && w.app.id === 'bcer'
                ? bcerDensity
                : w.heat && w.app.id === 'crime'
                  ? crimeDensity
                  : undefined)
        return (
          <GeoJSONSource
            key={
              group.id + (rings ? (carrier ? 'network-clusters' : 'food-clusters') : clusters ? 'clusters' : 'points')
            }
            ref={(source) => {
              if (source) sources.current.set(group.id, source)
              else sources.current.delete(group.id)
            }}
            clusterProperties={rings ? (carrier ? carrierBands : clusterBands) : undefined}
            id={'map-point-' + group.id}
            data={group.data}
            cluster={clusters}
            clusterRadius={
              carrier
                ? CELL_SITE_CLUSTER_RADIUS
                : explorer
                  ? explorerPaint.clusterRadius
                  : w.app.id === 'food'
                    ? foodView.clusterRadius
                    : 32
            }
            clusterMaxZoom={w.app.id === 'food' ? foodView.clusterMaxZoom : 14}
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
              <Layer
                id={
                  w.collisions
                    ? 'collision-density'
                    : density === litterDensity
                      ? 'litter-density'
                      : density === bcerDensity
                        ? 'well-density'
                        : density === crimeDensity
                          ? 'report-density'
                          : 'monitor-density'
                }
                type="heatmap"
                beforeId={w.collisions ? above.reference : above.shapes}
                layout={{ visibility }}
                paint={{
                  'heatmap-weight':
                    'stops' in density
                      ? ['interpolate', ['linear'], ['coalesce', ['get', 'weight'], 1], ...density.stops]
                      : 'weighting' in density
                        ? density.weighting === 'animals'
                          ? ['*', ['get', 'weight'], warsRecordWeight]
                          : warsRecordWeight
                        : density === litterDensity
                          ? ['interpolate', ['linear'], ['coalesce', ['get', 'weight'], 1], ...litterWeightStops]
                          : density === bcerDensity
                            ? ['coalesce', ['get', 'weight'], 0]
                            : density === crimeDensity
                              ? crimeWeight(w.features.points.features.length)
                              : 1,
                  'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], ...density.colorRamp.flat()],
                  'heatmap-opacity':
                    typeof density.opacity === 'number'
                      ? density.opacity
                      : ['interpolate', ['linear'], ['zoom'], ...density.opacity.flat()],
                  'heatmap-radius': ['interpolate', ['linear'], ['zoom'], ...density.radiusStops.flat()],
                  'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], ...density.intensityStops.flat()],
                }}
              />
            ) : null}
            {heat ? (
              <Layer
                id={'explorer-heat-' + group.id}
                type="heatmap"
                beforeId={above.shapes}
                layout={{ visibility }}
                paint={{
                  'heatmap-color': [
                    'interpolate',
                    ['linear'],
                    ['heatmap-density'],
                    0,
                    'rgba(0,0,0,0)',
                    0.25,
                    heat[0],
                    0.5,
                    heat[1],
                    0.75,
                    heat[2],
                    1,
                    heat[3],
                  ],
                  'heatmap-opacity': 0.6,
                  'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 0, 6, 9, 22],
                  'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 0, 0.3, 9, 1],
                }}
              />
            ) : null}
            <Layer
              id={'result-clusters-' + group.id}
              layout={{ visibility }}
              beforeId={above.points}
              type="circle"
              filter={['has', 'point_count']}
              paint={{
                'circle-color': rings ? counts.ring.center : explorer ? (group.color ?? '#17599a') : '#17599a',
                'circle-opacity': explorer ? opacity : 1,
                'circle-stroke-width': 1.5,
                'circle-stroke-color': stroke,
                'circle-radius': explorer
                  ? [
                      'step',
                      ['get', 'point_count'],
                      sizes[0],
                      explorerPaint.thresholds[0],
                      sizes[1],
                      explorerPaint.thresholds[1],
                      sizes[2],
                    ]
                  : rings
                    ? ['step', ['get', 'point_count'], 13, 10, 16, 25, 19, 50, 22]
                    : ['step', ['get', 'point_count'], 12, 10, 15, 100, 18],
              }}
            />
            <Layer
              id={'map-points-' + group.id}
              layout={{
                visibility: w.hideWells || w.icbcPoints || (w.collisions && !w.collisions.points) ? 'none' : visibility,
              }}
              beforeId={above.points}
              type="circle"
              minzoom={transit ? STREET_ZOOM : undefined}
              filter={['!', ['has', 'point_count']]}
              paint={{
                'circle-opacity': heat || density ? 0.25 : explorer ? opacity : 1,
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
            {rings ? (
              <Layer
                key={ringMode + '-' + icons}
                type="symbol"
                id="result-rings"
                beforeId={above.points}
                filter={['has', 'point_count']}
                layout={{
                  visibility,
                  'icon-image': ringNames[ringMode],
                  'icon-size': ['step', ['get', 'point_count'], 0.375, 10, 0.45, 25, 0.525, 50, 0.6],
                  'icon-allow-overlap': true,
                  'icon-ignore-placement': true,
                }}
              />
            ) : null}
            {clusters ? (
              <Layer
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
