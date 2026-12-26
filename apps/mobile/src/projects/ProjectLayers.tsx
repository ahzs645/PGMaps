import { clusterRadius } from '@/lib/mapApps/clusters'
import {
  GeoJSONSource,
  ImageSource,
  type GeoJSONSourceRef,
  VectorSource,
  RasterSource,
  Layer,
  type FillLayerSpecification,
  type CircleLayerSpecification,
  type LineLayerSpecification,
  type FilterSpecification,
} from '@maplibre/maplibre-react-native'
import { clusterCount } from '../maps/clusterCount'
import { StoryPins } from './StoryPins'
import type { StoryTour } from './reading'
import { pressCluster } from '../maps/pressCluster'
import { indexMonitorStyle } from '@/maps/scorebuilder/lib/indexMonitors'
import { above } from '../maps/layerOrder'
import type { countStyle } from '../basemap/styles'
import { Alert, Linking } from 'react-native'
import { ringName } from '../maps/ClusterImages'
import type { Workspace } from '../maps/useMapWorkspace'
import { memo, useEffect, useRef } from 'react'
import { reader, withBase } from '../maps/source'
import { originalPopup } from './arcgis'
import { featureDetails, type Frame, type PaintedLayer } from './sources'
import { mapData, selectedProperties } from './pointData'
import { AreaHatches, AreaLayers, hatchName } from './AreaLayers'

const layerId = (entry: Frame['layers'][number], i: number) =>
  'story-' +
  i +
  (entry.raster ? '-imagery-' : entry.source ? '' : '-vector-') +
  (entry.source ? '' : entry.tiles ? 'observations' : entry.style.layer.id)
/** The circles under a project's rings. */
export const ringCircles = (frame: Frame) =>
  frame.layers.flatMap((entry, i) => (entry.recordColors ? [layerId(entry, i) + '-points'] : []))

type ClusterProps = { expandCluster?: Workspace['expandCluster']; icons: number; interactive?: boolean }

// Native combines individual monitors and clusters into one circle layer.
function monitorSteps<T extends string | number>(point: T, [small, medium, large]: [T, T, T]) {
  const [first, second] = indexMonitorStyle.clusterThresholds
  return ['step', ['coalesce', ['get', 'point_count'], 1], point, 2, small, first, medium, second, large]
}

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
  selectArea,
  opened,
  regionalCount,
  selectCategory,
  id,
  labels,
}: ClusterProps & {
  selectCategory?: Frame['selectCategory']
  focusRecord?: Frame['focusRecord']
  selectArea?: Frame['selectArea']
  opened?: string
  regionalCount?: number
  entry: PaintedLayer
  id: string
  labels?: ReturnType<typeof countStyle>
}) {
  const { source, style } = entry
  const { layer: l } = style
  const clusters = l.id === 'air-monitors' && !!labels
  const rings = labels && entry.recordColors?.length ? entry.recordColors : undefined
  const selected = entry.facets?.locations.find((location) => location.selected)
  const sized = !!rings || entry.proportional
  const ref = useRef<GeoJSONSourceRef>(null)
  const lookup = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => lookup.current?.abort(), [source, interactive])
  function select(feature?: GeoJSON.Feature) {
    const properties = selectedProperties(source, feature?.properties ?? null)
    if (!properties) return
    if (selectArea && entry.area && properties[l.idProperty] != null) {
      selectArea(String(properties[l.idProperty]))
      return
    }
    if (selectCategory?.(l.id, properties)) return
    if (focusRecord && l.id === 'records' && typeof properties.id === 'string') {
      focusRecord(properties.id)
      return
    }
    const { title, detail } = featureDetails(entry, properties)
    // The native footprint source only needs render fields. Fetch the
    // author's full field list once for a picked building, as the web does.
    if (source && l.webMap) {
      lookup.current?.abort()
      const controller = new AbortController()
      const popup = originalPopup(reader(controller.signal), source, properties)
      if (popup) {
        lookup.current = controller
        const timer = setTimeout(() => {
          if (controller.signal.aborted) return
          controller.abort()
          Alert.alert(title, detail + '\n\nFeature details took too long to load.')
        }, 15000)
        void popup
          .then(({ title: heading, rows }) => {
            if (!controller.signal.aborted)
              Alert.alert(heading || title, rows.map((r) => r.label + ' · ' + r.value).join('\n') || detail)
          })
          .catch(() => {
            if (!controller.signal.aborted) Alert.alert(title, detail + '\n\nAdditional details unavailable.')
          })
          .finally(() => clearTimeout(timer))
        return
      }
    }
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
    filter: (entry.area && opened ? ['!=', ['to-string', ['get', l.idProperty]], opened] : style.filter) as
      | FilterSpecification
      | undefined,
  }
  const geometry = l.geometry
  const children =
    geometry === 'point'
      ? [
          ...(selected
            ? [
                <Layer
                  key="selection"
                  id={id + '-selection'}
                  type="circle"
                  beforeId={above.points}
                  filter={['==', ['get', 'id'], selected.id]}
                  paint={{
                    'circle-radius': 23,
                    'circle-color': '#1474ef',
                    'circle-opacity': 0.25,
                    'circle-stroke-color': '#1474ef',
                    'circle-stroke-width': 2,
                  }}
                />,
              ]
            : []),
          <Layer
            key="point"
            id={id + '-points'}
            type="circle"
            {...props}
            paint={
              {
                'circle-radius': clusters
                  ? monitorSteps(l.circleRadius ?? 6, indexMonitorStyle.clusterSizes)
                  : sized
                    ? ['step', ['get', 'count'], 12, 10, 15, 100, 18, 1000, 21]
                    : (l.circleRadius ?? 5),
                'circle-color': clusters
                  ? monitorSteps(indexMonitorStyle.pointColor, indexMonitorStyle.clusterColors)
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
                    'text-field': clusterCount,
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
          ...(labels && l.id === 'watershed' && regionalCount != null
            ? [
                <Layer
                  key="regional"
                  id={id + '-regional'}
                  type="symbol"
                  beforeId={above.points}
                  layout={{
                    'text-field': regionalCount.toLocaleString() + ' regional only',
                    'text-size': 13,
                    'text-font': labels.font,
                  }}
                  paint={{ 'text-color': '#1e40af', 'text-halo-color': '#ffffff', 'text-halo-width': 2 }}
                />,
              ]
            : []),
          ...(entry.area?.hatchIds.length && entry.area.colour.hatch
            ? [
                <Layer
                  key="hatch"
                  id={id + '-hatch'}
                  type="fill"
                  {...props}
                  filter={[
                    'in',
                    ['to-string', ['get', l.idProperty]],
                    ['literal', entry.area.hatchIds.filter((key) => key !== opened)],
                  ]}
                  paint={{ 'fill-pattern': hatchName(entry.area.colour.hatch.color) }}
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
    const { opacity, plan, ...tiles } = entry.raster
    if (plan)
      return (
        <>
          {plan.images.map((image) => (
            <ImageSource key={image.id} id={image.id} url={withBase(image.url)} coordinates={image.coordinates}>
              <Layer
                id={image.id + '-plan'}
                type="raster"
                beforeId={above.imagery}
                minzoom={tiles.minzoom}
                maxzoom={tiles.maxzoom}
                paint={{ 'raster-opacity': opacity, 'raster-fade-duration': 0 }}
              />
            </ImageSource>
          ))}
        </>
      )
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
        clusterMaxZoom={rings ? 14 : clusters ? indexMonitorStyle.clusterMaxZoom : undefined}
        clusterRadius={rings || clusters ? clusterRadius : undefined}
        onPress={
          interactive
            ? (event) => {
                if ((clusters || rings) && expandCluster && pressCluster(event, ref.current, expandCluster, false))
                  return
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
  tour,
  palette,
  interactive = true,
  icons,
  expandCluster,
  labels,
}: ClusterProps & {
  frame: Frame
  palette?: 'paper' | 'ink'
  tour?: StoryTour
  labels?: ReturnType<typeof countStyle>
}) {
  return (
    <>
      {frame.explorer === 'areas' ? <AreaHatches color={frame.layers[0]?.area?.colour.hatch?.color} /> : null}
      {frame.layers.map((entry, i) => {
        const id = layerId(entry, i)
        const key = entry.recordColors || entry.style.layer.id === 'air-monitors' ? id + '-monitors-' + !!labels : id
        return (
          <FeatureLayer
            interactive={interactive}
            selectCategory={frame.selectCategory}
            icons={icons}
            expandCluster={expandCluster}
            focusRecord={frame.focusRecord}
            selectArea={frame.selectArea}
            opened={frame.areaFocus?.answer.tiles ? frame.areaFocus.row.id : undefined}
            regionalCount={
              entry.style.layer.id === 'watershed'
                ? frame.layers.find((l) => l.facets)?.facets?.region?.count
                : undefined
            }
            key={key}
            id={id}
            entry={entry}
            labels={labels}
          />
        )
      })}
      {frame.areaFocus ? <AreaLayers focus={frame.areaFocus} interactive={interactive} /> : null}
      {frame.chapter != null && (frame.pins.features.length || tour?.chapter === frame.chapter) ? (
        <StoryPins
          frame={frame}
          palette={palette}
          interactive={interactive}
          tour={tour?.chapter === frame.chapter ? tour : undefined}
        />
      ) : frame.pins.features.length ? (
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
