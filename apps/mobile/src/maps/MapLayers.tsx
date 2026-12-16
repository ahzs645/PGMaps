import { TransitLayers, type transitCamera } from './TransitLayers'
import { routeNumber } from './transitDiagram'
import { STOP_ZOOM, STREET_ZOOM } from '@/maps/pgdata/lib/transitiveBundling'
import { above, referenceLine, referenceHalo } from './layerOrder'
import { boundaryFill } from '@/maps/airquality/constants'
import { openingViews } from '@/lib/mapApps/defaults'
import { CANUE_BOUNDARY_FILL_OPACITY } from '@/maps/pgdata/canue/paint'
import { parcels } from '@/lib/mapApps/legend'
import { droughtPaint } from '@/maps/drought/constants'
import { explorerPaint, explorerPoints } from '@/lib/mapApps/explorer'
import { memo, useMemo, useRef, useState } from 'react'
import { useLiveAction } from '../components/useLiveAction'
import { ClusterImages, clusterBands, ringNames } from './ClusterImages'
import { pressCluster } from './pressCluster'
import { foodView } from '@/lib/mapApps/foodView'
import { GeoJSONSource, Layer, VectorSource, type GeoJSONSourceRef } from '@maplibre/maplibre-react-native'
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
      selectedRoute={w.features.transit && w.highlight ? routeNumber(w.highlight) : undefined}
      shown={w.shown}
      foodRings={w.foodRings}
      individualPoints={w.individualPoints}
      paint={w.paint}
      contrast={w.contrast}
      colours={w.colours}
      projectFrame={w.projectFrame}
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
  const records = props.projectFrame?.layers.find((l) => l.recordColors)?.recordColors
  // A Field sheet can temporarily replace the street style. Keep the generated
  // images while the Food source is hidden, even if the PDF has no labels.
  return (
    <>
      {props.foodRings || records ? (
        <ClusterImages
          key={records?.join(',') ?? 'food'}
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
      {!props.inField && overlay ? (
        <GeoJSONSource id="map-reference-areas" data={overlay.data}>
          {overlay.max !== undefined ? (
            <Layer
              type="fill"
              id="map-reference-counts"
              beforeId={above.reference}
              paint={{ 'fill-color': boundaryFill(openingViews.air.boundaryMetric, overlay.max), 'fill-opacity': 0.26 }}
            />
          ) : null}
          <Layer type="line" id="map-reference-halo" beforeId={above.reference} paint={referenceHalo} />
          <Layer type="line" id="map-reference" beforeId={above.reference} paint={referenceLine} />
        </GeoJSONSource>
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
  const clusters = labels && !w.individualPoints && !transit
  const rings = clusters && !!w.foodRings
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
        labels={labels ? counts : undefined}
      />
    )
  if (w.shown === 'parcelmap')
    return (
      <VectorSource
        id="candidate-parcels"
        url="pmtiles://https://data.map.ahmad.sh/bc/parcelmap/v1/public-land-candidates.pmtiles"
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
          source-layer="candidate_parcels"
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
            'fill-opacity': explorer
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
      {sourcesByGroup.map((group) => (
        <GeoJSONSource
          key={group.id + (rings ? 'food-clusters' : clusters ? 'clusters' : 'points')}
          ref={(source) => {
            if (source) sources.current.set(group.id, source)
            else sources.current.delete(group.id)
          }}
          clusterProperties={rings ? clusterBands : undefined}
          id={'map-point-' + group.id}
          data={group.data}
          cluster={clusters}
          clusterRadius={explorer ? explorerPaint.clusterRadius : w.app.id === 'food' ? foodView.clusterRadius : 32}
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
            layout={{ visibility }}
            beforeId={above.points}
            type="circle"
            minzoom={transit ? STOP_ZOOM : undefined}
            filter={
              transit
                ? ['any', ['>=', ['zoom'], STREET_ZOOM], ['!=', ['get', 'bay'], true]]
                : ['!', ['has', 'point_count']]
            }
            paint={{
              'circle-opacity': explorer ? opacity : 1,
              'circle-radius': transit
                ? ['step', ['zoom'], 2.6, 14, 3.5, 15, 5]
                : rings || explorer
                  ? 6
                  : ['interpolate', ['linear'], ['zoom'], 5, 2, 12, 5, 16, 8],
              'circle-color': color,
              'circle-stroke-width': explorer || rings ? 1.5 : 1,
              'circle-stroke-color': stroke,
            }}
          />
          {rings ? (
            <Layer
              key={w.foodRings + '-' + icons}
              type="symbol"
              id="result-rings"
              beforeId={above.points}
              filter={['has', 'point_count']}
              layout={{
                visibility,
                'icon-image': ringNames[w.foodRings ?? 'violations'],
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
                'text-field': ['to-string', ['get', 'point_count_abbreviated']],
                'text-font': counts.font,
                'text-anchor': 'center',
                'text-size': 12,
                'text-allow-overlap': true,
                'text-ignore-placement': true,
              }}
              paint={{ 'text-color': countColor, 'text-halo-color': countColor, 'text-halo-width': counts.weightHalo }}
            />
          ) : null}
        </GeoJSONSource>
      ))}
    </>
  )
}
