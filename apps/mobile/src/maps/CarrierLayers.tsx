import { VectorSource, RasterSource, Layer } from '@maplibre/maplibre-react-native'
import { above } from './layerOrder'
import type { carrierStyles } from '@/maps/networks/carrierTiles'
type Tiles = ReturnType<typeof carrierStyles>
export function CarrierLayers({ tiles }: { tiles: Tiles }) {
  return (
    <>
      {tiles.map(({ id, source, vector, color, opacity }) =>
        vector ? (
          <VectorSource id={id} key={id} {...source}>
            <Layer
              id={id + '-area'}
              type="fill"
              source-layer="default"
              beforeId={above.shapes}
              paint={{ 'fill-color': color, 'fill-opacity': opacity }}
            />
          </VectorSource>
        ) : (
          <RasterSource id={id} key={id} {...source} tileSize={256}>
            <Layer
              id={id + '-area'}
              type="raster"
              beforeId={above.shapes}
              paint={{ 'raster-resampling': 'nearest', 'raster-opacity': opacity, 'raster-fade-duration': 0 }}
            />
          </RasterSource>
        ),
      )}
    </>
  )
}
