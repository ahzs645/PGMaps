import {
  GeoJSONSource,
  VectorSource,
  RasterSource,
  Layer,
  type FillLayerSpecification,
  type CircleLayerSpecification,
  type LineLayerSpecification,
  type FilterSpecification,
} from '@maplibre/maplibre-react-native'
import { above } from '../maps/layerOrder'
import type { countStyle } from '../basemap/styles'
import { Alert, Linking } from 'react-native'
import { memo } from 'react'
import { featureDetails, type Frame, type PaintedLayer } from './sources'

// Use the shared MapLibre expressions directly. Native sources clone their immediate children to bind the source ID.
function FeatureLayer({ entry, id }: { entry: PaintedLayer; id: string }) {
  const { source, style } = entry
  const { layer: l } = style
  function select(feature?: GeoJSON.Feature) {
    if (!feature?.properties) return
    const { title, detail } = featureDetails(entry, feature.properties)
    const url = feature.properties.url
    if (l.id === 'records' && typeof url === 'string' && url.startsWith('https://')) {
      Alert.alert(title, detail, [
        { text: 'Close', style: 'cancel' },
        { text: 'Read story', onPress: () => void Linking.openURL(url).catch(() => Alert.alert('Cannot open story')) },
      ])
    } else Alert.alert(title, detail)
  }
  const props = {
    beforeId: l.geometry === 'point' ? above.points : above.shapes,
    'source-layer': l.sourceLayer,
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
                'circle-radius': l.circleRadius ?? 5,
                'circle-color': style.fillColor,
                'circle-opacity': style.fillOpacity,
                'circle-stroke-color': style.lineColor,
                'circle-stroke-width': style.lineWidth,
              } as CircleLayerSpecification['paint']
            }
          />,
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
      <GeoJSONSource id={id} data={source} onPress={(e) => select(e.nativeEvent.features[0])}>
        {children}
      </GeoJSONSource>
    )
  return (
    <VectorSource id={id} url={'pmtiles://' + l.data} onPress={(e) => select(e.nativeEvent.features[0])}>
      {children}
    </VectorSource>
  )
}
export const ProjectLayers = memo(function ProjectLayers({
  frame,
  labels,
}: {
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
          (entry.source ? '' : entry.style.layer.id)
        return <FeatureLayer key={id} id={id} entry={entry} />
      })}
      {frame.pins.features.length ? (
        <GeoJSONSource
          id="chapter-places"
          data={frame.pins}
          onPress={(e) => {
            const p = e.nativeEvent.features[0]?.properties
            if (p) Alert.alert(String(p.label), String(p.note ?? ''))
          }}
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
