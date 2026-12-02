import { useMemo } from 'react'
import type { RasterClass } from '@/lib/forestry/blockSheet/styles'
import { canopyColours } from '@/lib/forestry/canopy/chmView'
import { useMap } from '@/components/ui/map'
import { MapImageLayer } from '@/components/ui/map-layers'
import { SENTINEL_ANCHOR_LAYER_ID } from '../sentinel/planOrder'
import { CANOPY_LAYER_OPACITY } from './CanopyHeightLayer'
import { ownChmCorners, type OwnCanopyRaster } from './ownChm'

/** A raster's heights in the classes' colours: the class of each height rounded up, as `min < h <= max`. */
function colourRaster(raster: OwnCanopyRaster, classes: readonly RasterClass[]) {
  const lut = canopyColours(classes)
  const rgba = new Uint8ClampedArray(raster.width * raster.height * 4)
  for (let i = 0; i < raster.values.length; i++) {
    const v = raster.values[i]
    if (!(v > 0)) continue
    const k = Math.min(255, Math.ceil(v)) * 4
    rgba[i * 4] = lut[k]
    rgba[i * 4 + 1] = lut[k + 1]
    rgba[i * 4 + 2] = lut[k + 2]
    rgba[i * 4 + 3] = lut[k + 3]
  }
  return new ImageData(rgba, raster.width, raster.height)
}

function OwnCanopyImage({ raster, classes }: { raster: OwnCanopyRaster; classes: readonly RasterClass[] }) {
  const { map } = useMap()
  const image = useMemo(() => colourRaster(raster, classes), [raster, classes])
  const coordinates = useMemo(() => ownChmCorners(raster), [raster])
  return (
    <MapImageLayer
      id={`road-canopy-own-${raster.id}`}
      image={image}
      coordinates={coordinates}
      opacity={CANOPY_LAYER_OPACITY}
      resampling="nearest"
      beforeId={map?.getLayer(SENTINEL_ANCHOR_LAYER_ID) ? SENTINEL_ANCHOR_LAYER_ID : undefined}
    />
  )
}

/**
 * The person's own canopy height models on the plan, in the same classes and colours as the other
 * canopy sources, over the imagery and under the road. Each is one picture at its own corners: it
 * does not change as the map moves, so it never needs reading again.
 */
export function OwnCanopyLayer({
  rasters,
  classes,
}: {
  rasters: readonly OwnCanopyRaster[]
  classes: readonly RasterClass[]
}) {
  const { map, isLoaded } = useMap()
  if (!map || !isLoaded) return null
  return (
    <>
      {rasters.map((raster) => (
        <OwnCanopyImage key={raster.id} raster={raster} classes={classes} />
      ))}
    </>
  )
}
