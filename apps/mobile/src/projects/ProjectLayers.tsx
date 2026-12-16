import {
  GeoJSONSource,
  type GeoJSONSourceRef,
  VectorSource,
  RasterSource,
  Layer,
  type FillLayerSpecification,
  type CircleLayerSpecification,
  type LineLayerSpecification,
  type FilterSpecification,
} from '@maplibre/maplibre-react-native'
import { pressCluster } from '../maps/pressCluster'
import { above } from '../maps/layerOrder'
import type { countStyle } from '../basemap/styles'
import { Alert, Linking } from 'react-native'
import { ringName } from '../maps/ClusterImages'
import type { Workspace } from '../maps/useMapWorkspace'
import { memo, useRef } from 'react'
import { featureDetails, type Frame, type PaintedLayer } from './sources'
import { mapData, selectedProperties } from './pointData'

type ClusterProps = { expandCluster?: Workspace['expandCluster']; icons: number; interactive?: boolean }
// Aggregated locations count publications, not marker coordinates. Use the
// same band ordering for the source properties and the native ring sprite.
function sums(colors: string[]) {
  return Object.fromEntries(
    ['count', ...colors.map((_, i) => 'record' + i)].map((key) => [
      key,
      [
        ['+', ['accumulated'], ['get', key]],
        ['get', key],
      ],
    ]),
  )
}
// Use the shared MapLibre expressions directly. Native sources clone their immediate children to bind the source ID.
function FeatureLayer({
  entry,
  interactive,
  icons,
  expandCluster,
  focusRecord,
  selectCategory,
  id,
  labels,
}: ClusterProps & {
  selectCategory?: Frame['selectCategory']
  focusRecord?: Frame['focusRecord']
  entry: PaintedLayer
  id: string
  labels?: ReturnType<typeof countStyle>
}) {
  const { source, style } = entry
  const { layer: l } = style
  const clusters = l.id === 'air-monitors' && !!labels
  const rings = labels && entry.recordColors?.length ? entry.recordColors : undefined
  const sized = !!rings || entry.proportional
  const ref = useRef<GeoJSONSourceRef>(null)
  function select(feature?: GeoJSON.Feature) {
    const properties = selectedProperties(source, feature?.properties ?? null)
    if (!properties) return
    if (selectCategory?.(l.id, properties)) return
    if (focusRecord && l.id === 'records' && typeof properties.id === 'string') {
      focusRecord(properties.id)
      return
    }
    const { title, detail } = featureDetails(entry, properties)
    const url = properties.url
    if (l.id === 'records' && typeof url === 'string' && url.startsWith('https://')) {
      Alert.alert(title, detail, [
        { text: 'Close', style: 'cancel' },
        { text: 'Read story', onPress: () => void Linking.openURL(url).catch(() => Alert.alert('Cannot open story')) },
      ])
    } else Alert.alert(title, detail)
  }
  const props = {
    beforeId: l.geometry === 'point' ? above.points : above.shapes,
    'source-layer': entry.tiles?.sourceLayer ?? l.sourceLayer,
    filter: style.filter as FilterSpecification | undefined,
  }
  const geometry = l.geometry
  const children =
    geometry === 'point'
      ? [
          <Layer
            key="point"
            id={id + '-points'}
            type="circle"
            {...props}
            paint={
              {
                'circle-radius': clusters
                  ? ['step', ['coalesce', ['get', 'point_count'], 1], 4, 2, 10, 40, 14, 180, 18]
                  : sized
                    ? ['step', ['get', 'count'], 12, 10, 15, 100, 18, 1000, 21]
                    : (l.circleRadius ?? 5),
                'circle-color': clusters
                  ? [
                      'step',
                      ['coalesce', ['get', 'point_count'], 1],
                      '#0ea5e9',
                      2,
                      '#38bdf8',
                      40,
                      '#22c55e',
                      180,
                      '#f59e0b',
                    ]
                  : sized
                    ? (labels?.ring.center ?? '#ffffff')
                    : style.fillColor,
                'circle-opacity': style.fillOpacity,
                'circle-stroke-color': sized ? style.fillColor : style.lineColor,
                'circle-stroke-width': sized ? 1.5 : style.lineWidth,
              } as CircleLayerSpecification['paint']
            }
          />,
          ...(rings
            ? [
                <Layer
                  key={'rings-' + icons}
                  id={id + '-rings'}
                  beforeId={above.points}
                  type="symbol"
                  layout={{
                    'icon-image': ringName('record', rings),
                    'icon-size': ['step', ['get', 'count'], 0.325, 10, 0.4, 100, 0.475, 1000, 0.55],
                    'icon-allow-overlap': true,
                    'icon-ignore-placement': true,
                  }}
                />,
              ]
            : []),
          ...(sized && labels
            ? [
                <Layer
                  key="records"
                  id={id + '-records'}
                  beforeId={above.points}
                  type="symbol"
                  layout={{
                    'text-allow-overlap': true,
                    'text-field': ['to-string', ['get', 'count']],
                    'text-font': labels.font,
                    'text-size': 10,
                  }}
                  paint={{ 'text-color': labels.ring.text }}
                />,
              ]
            : []),
          ...(clusters
            ? [
                <Layer
                  key="counts"
                  id={id + '-counts'}
                  beforeId={above.points}
                  type="symbol"
                  filter={['has', 'point_count']}
                  layout={{
                    'text-field': ['to-string', ['get', 'point_count_abbreviated']],
                    'text-font': labels.font,
                    'text-size': 12,
                    'text-allow-overlap': true,
                  }}
                  paint={{ 'text-color': '#fff' }}
                />,
              ]
            : []),
        ]
      : [
          ...(geometry !== 'line'
            ? [
                <Layer
                  key="area"
                  id={id + '-areas'}
                  type="fill"
                  {...props}
                  paint={
                    {
                      'fill-color': style.fillColor,
                      'fill-antialias': l.id !== 'mobility-grid',
                      'fill-opacity': style.fillOpacity,
                    } as FillLayerSpecification['paint']
                  }
                />,
              ]
            : []),
          ...(style.lineOpacity > 0
            ? [
                <Layer
                  key="line"
                  id={id + '-lines'}
                  type="line"
                  {...props}
                  paint={
                    {
                      'line-color': style.lineColor,
                      'line-opacity': style.lineFeatureOpacity ?? style.lineOpacity,
                      'line-width': style.lineWidth,
                    } as LineLayerSpecification['paint']
                  }
                />,
              ]
            : []),
        ]
  if (entry.raster) {
    const { opacity, ...tiles } = entry.raster
    return (
      <RasterSource id={id} {...tiles}>
        <Layer id={id + '-imagery'} type="raster" beforeId={above.shapes} paint={{ 'raster-opacity': opacity }} />
      </RasterSource>
    )
  }
  if (source)
    return (
      <GeoJSONSource
        id={id}
        data={mapData(source)}
        tolerance={l.id === 'mobility-grid' ? 0 : undefined}
        ref={ref}
        cluster={clusters || !!rings}
        clusterProperties={rings ? sums(rings) : undefined}
        clusterMaxZoom={rings ? 14 : undefined}
        clusterRadius={rings ? 52 : 40}
        onPress={
          interactive
            ? (event) => {
                if ((clusters || rings) && expandCluster && pressCluster(event, ref.current, expandCluster, false)) return
                select(event.nativeEvent.features[0])
              }
            : undefined
        }
      >
        {children}
      </GeoJSONSource>
    )
  return (
    <VectorSource
      id={id}
      url={'pmtiles://' + (entry.tiles?.pmtilesUrl ?? l.data)}
      onPress={interactive ? (e) => select(e.nativeEvent.features[0]) : undefined}
    >
      {children}
    </VectorSource>
  )
}
export const ProjectLayers = memo(function ProjectLayers({
  frame,
  interactive = true,
  icons,
  expandCluster,
  labels,
}: ClusterProps & {
  frame: Frame
  labels?: ReturnType<typeof countStyle>
}) {
  return (
    <>
      {frame.layers.map((entry, i) => {
        const id =
          'story-' +
          i +
          (entry.raster ? '-imagery-' : entry.source ? '' : '-vector-') +
          (entry.source ? '' : entry.tiles ? 'observations' : entry.style.layer.id)
        const key = entry.recordColors || entry.style.layer.id === 'air-monitors' ? id + '-monitors-' + !!labels : id
        return (
          <FeatureLayer
            interactive={interactive}
            selectCategory={frame.selectCategory}
            icons={icons}
            expandCluster={expandCluster}
            focusRecord={frame.focusRecord}
            key={key}
            id={id}
            entry={entry}
            labels={labels}
          />
        )
      })}
      {frame.pins.features.length ? (
        <GeoJSONSource
          id="chapter-places"
          data={frame.pins}
          onPress={
            interactive
              ? (e) => {
                  const p = e.nativeEvent.features[0]?.properties
                  if (p) Alert.alert(String(p.label), String(p.note ?? ''))
                }
              : undefined
          }
        >
          <Layer
            id="chapter-place-dots"
            beforeId={above.pins}
            type="circle"
            paint={{
              'circle-color': ['get', 'color'],
              'circle-radius': 7,
              'circle-stroke-color': 'white',
              'circle-stroke-width': 2.5,
            }}
          />
          {labels ? (
            <Layer
              id="chapter-place-labels"
              beforeId={above.pins}
              type="symbol"
              layout={{
                'text-field': ['get', 'label'],
                'text-font': labels.font,
                'text-size': 13,
                'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
                'text-radial-offset': 1,
                'text-max-width': 11,
              }}
              paint={{
                'text-color': labels.ring.text,
                'text-halo-color': labels.ring.center,
                'text-halo-width': 2,
              }}
            />
          ) : null}
        </GeoJSONSource>
      ) : null}
    </>
  )
})
