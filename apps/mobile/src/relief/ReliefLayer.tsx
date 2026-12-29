import { ImageSource, Layer } from '@maplibre/maplibre-react-native'
import type { ReliefPictureState } from './useRelief'

/** The picture on the map, laid by the grid's own corners. A new place gets a new source, so the
 * last place's picture is never stretched over it while the file loads. */
export function ReliefLayer({
  name,
  picture: { image, on },
  opacity,
  beforeId,
}: {
  name: string
  picture: ReliefPictureState
  opacity: number
  beforeId: string
}) {
  if (!image) return null
  const id = name + '-' + image.place
  return (
    <ImageSource key={id} id={id} url={image.url} coordinates={image.subject.coordinates}>
      <Layer
        id={id + '-fill'}
        type="raster"
        beforeId={beforeId}
        layout={{ visibility: on ? 'visible' : 'none' }}
        paint={{ 'raster-opacity': opacity, 'raster-fade-duration': 0 }}
      />
    </ImageSource>
  )
}
