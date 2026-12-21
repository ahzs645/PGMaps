import { Layer, VectorSource, type FillLayerSpecification } from '@maplibre/maplibre-react-native'
import { CANUE_GRID_LAYER, CANUE_GRID_LINE } from '@/maps/pgdata/canue/grid'
import { CANUE_GRID_FILL_OPACITY, canueV2Paint } from '@/maps/pgdata/canue/paint'
import type { Place } from '@/lib/mapApps/places'
import { above } from './layerOrder'
import { gridCell, type GridChoice } from './canue'
import type { useRasterFrames } from './RasterFrames'

export function CanueGrid({
  frames,
  inspect,
}: {
  frames: ReturnType<typeof useRasterFrames<GridChoice>>
  inspect?: (place: Place, tapped: boolean) => void
}) {
  return (
    <>
      {frames.map(({ key, slot, value, role }) => {
        const id = 'canue-grid-' + slot
        const shown = role === 'shown'
        const paint = canueV2Paint(value.grid.selection, value.grid.scale) as NonNullable<
          FillLayerSpecification['paint']
        >['fill-color']
        return (
          <VectorSource
            key={key}
            id={id}
            url={'pmtiles://' + key}
            onPress={
              !inspect || !shown
                ? undefined
                : (event) => {
                    const feature = event.nativeEvent.features[0]
                    if (feature) inspect(gridCell(value, feature), true)
                  }
            }
          >
            <Layer
              id={id + '-cells'}
              type="fill"
              beforeId={above.shapes}
              source-layer={CANUE_GRID_LAYER}
              paint={{ 'fill-color': paint, 'fill-opacity': shown ? CANUE_GRID_FILL_OPACITY : 0.01 }}
            />
            <Layer
              id={id + '-lines'}
              type="line"
              beforeId={above.shapes}
              source-layer={CANUE_GRID_LAYER}
              paint={{
                'line-color': CANUE_GRID_LINE.color,
                'line-width': CANUE_GRID_LINE.width,
                'line-opacity': shown ? CANUE_GRID_LINE.opacity : 0,
              }}
            />
          </VectorSource>
        )
      })}
    </>
  )
}
