import { useMemo } from 'react'
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native'
import { surveyData, type Survey } from '../field/survey'

export type MeasurementProps = {
  surveys?: Survey[]
  draft?: Survey
  activeVertex?: number
  onNote?(id: string): void
}

export function MeasurementLayers(props: MeasurementProps) {
  const measurements = useMemo(
    () => surveyData(props.surveys ?? [], props.draft, props.activeVertex),
    [props.surveys, props.draft, props.activeVertex],
  )
  return measurements.features.length ? (
    <GeoJSONSource
      id="measurements"
      data={measurements}
      onPress={
        props.onNote
          ? (event) => {
              const id = event.nativeEvent.features[0]?.properties?.id
              if (typeof id === 'string') props.onNote?.(id)
            }
          : undefined
      }
    >
      <Layer
        type="fill"
        id="survey-fill"
        filter={['==', ['geometry-type'], 'Polygon']}
        paint={{ 'fill-color': ['get', 'color'], 'fill-opacity': 0.22 }}
      />
      <Layer
        type="line"
        id="survey-edges"
        filter={[
          'any',
          ['==', ['geometry-type'], 'LineString'],
          ['all', ['==', ['geometry-type'], 'Polygon'], ['==', ['get', 'draft'], false]],
        ]}
        paint={{ 'line-color': ['case', ['get', 'draft'], '#b34703', ['get', 'color']], 'line-width': 3 }}
      />
      <Layer
        type="circle"
        id="survey-vertices"
        filter={['==', ['geometry-type'], 'Point']}
        paint={{
          'circle-color': ['case', ['boolean', ['get', 'selectedVertex'], false], '#2563eb', '#b34703'],
          'circle-radius': ['case', ['boolean', ['get', 'selectedVertex'], false], 10, 5],
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#ffffff',
        }}
      />
    </GeoJSONSource>
  ) : null
}
