import { droughtPaint } from '@/maps/drought/constants'
import { explorerPaint, explorerPoints } from '@/lib/mapApps/explorer'
import { useState } from 'react'
import { ClusterImages, clusterBands, ringNames } from './ClusterImages'
import { foodView } from '@/lib/mapApps/foodView'
import { GeoJSONSource, Layer, VectorSource } from '@maplibre/maplibre-react-native'
import type { countStyle } from '../basemap/styles'
import { ProjectLayers } from '../projects/ProjectLayers'
import type { Workspace } from './useMapWorkspace'

type MapLayerProps = {
  counts: ReturnType<typeof countStyle>
  workspace: Workspace
  labels: boolean
  drawing: boolean
}

export function MapLayers({ styleRevision, ...props }: MapLayerProps & { styleRevision: number }) {
  const [icons, setIcons] = useState(0)
  // A Field sheet can temporarily replace the street style. Keep the generated
  // images while the Food source is hidden, even if the PDF has no labels.
  return (
    <>
      {props.workspace.foodRings ? <ClusterImages revision={styleRevision} refresh={setIcons} /> : null}
      <DatasetLayers {...props} icons={icons} />
    </>
  )
}

/** The geometry stays in stable native sources throughout pan, zoom and filter edits. */
function DatasetLayers({ counts, workspace: w, labels, drawing, icons }: MapLayerProps & { icons: number }) {
  const { explorer, groups, drought } = w.features
  const { sizes, opacity } = explorerPoints(groups.length)
  const color = w.paint
  const clusters = labels && !w.individualPoints
  const rings = clusters && !!w.foodRings
  const countColor = rings ? counts.ring.text : '#ffffff'
  const stroke = rings ? counts.ring.center : '#ffffff'
  if (w.inField) return null
  if (w.projectFrame) return <ProjectLayers frame={w.projectFrame} />
  if (w.shown === 'parcelmap')
    return (
      <VectorSource
        id="candidate-parcels"
        url="pmtiles://https://data.map.ahmad.sh/bc/parcelmap/v1/public-land-candidates.pmtiles"
        onPress={
          drawing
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
          type="fill"
          source-layer="candidate_parcels"
          paint={{ 'fill-color': '#0f766e', 'fill-opacity': 0.48, 'fill-outline-color': '#115e59' }}
        />
      </VectorSource>
    )
  return (
    <>
      <GeoJSONSource
        id="map-results"
        data={w.features.shapes}
        onPress={
          drawing
            ? undefined
            : (event) => {
                const feature = event.nativeEvent.features[0]
                const row = w.results[feature?.properties?.row]
                if (row) w.inspect(row)
              }
        }
      >
        <Layer
          id="map-areas"
          type="fill"
          filter={['==', ['geometry-type'], 'Polygon']}
          paint={{
            'fill-color': color,
            'fill-opacity': explorer ? explorerPaint.fillOpacity : drought ? droughtPaint.fillOpacity : 0.58,
            'fill-outline-color': color,
          }}
        />
        <Layer
          id="map-lines"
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
      {groups.map((group) => (
        <GeoJSONSource
          key={group.id + (rings ? 'food-clusters' : clusters ? 'clusters' : 'points')}
          clusterProperties={rings ? clusterBands : undefined}
          id={'map-point-' + group.id}
          data={group.data}
          cluster={clusters}
          clusterRadius={explorer ? explorerPaint.clusterRadius : w.app.id === 'food' ? foodView.clusterRadius : 32}
          clusterMaxZoom={w.app.id === 'food' ? foodView.clusterMaxZoom : 14}
          onPress={
            drawing
              ? undefined
              : (event) => {
                  const feature = event.nativeEvent.features[0]
                  if (feature?.properties?.cluster && feature.geometry.type === 'Point') {
                    const [lng, lat] = feature.geometry.coordinates
                    w.expandCluster(lng, lat)
                    return
                  }
                  const row = w.results[feature?.properties?.row]
                  if (row) w.inspect(row)
                }
          }
        >
          <Layer
            id={'result-clusters-' + group.id}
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
            type="circle"
            filter={['!', ['has', 'point_count']]}
            paint={{
              'circle-opacity': explorer ? opacity : 1,
              'circle-radius': rings || explorer ? 6 : ['interpolate', ['linear'], ['zoom'], 5, 2, 12, 5, 16, 8],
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
              filter={['has', 'point_count']}
              layout={{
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
              type="symbol"
              filter={['has', 'point_count']}
              layout={{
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
