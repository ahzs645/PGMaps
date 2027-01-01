import type { Cloud } from '../cloud'
import { plotFrame, surveyProducts } from '../rasters/products'
import { addressIndex } from './sourceScene'

export type OverlayStyle = 'off' | 'rgb' | 'white'
export const overlayEdgeFactor = 0.6

/** Accept only the bundled terrain residual for this survey, in its original 1 m registration. */
export function overlayFrame(cloud: Cloud) {
  const { xy, positions, voxels, rasters, id, origin, rgb } = cloud
  if (
    !voxels ||
    !xy ||
    !positions ||
    !rasters?.dtm ||
    cloud.local ||
    !xy.length ||
    xy.length % 2 !== 0 ||
    positions.length !== (xy.length / 2) * 3
  )
    return null
  const frame = plotFrame(cloud)
  const dtm = surveyProducts({ dtm: rasters.dtm }, id, frame).layers.dtm
  const { grid, band_count, height_reference } = voxels.summary
  const [west, size, , north] = grid.transform
  // The Nazko half-metre products start half a metre east of their terrain raster.
  if (
    !dtm?.valid ||
    !dtm.grid ||
    dtm.grid.resolution !== 1 ||
    height_reference !== 'metres above DTM' ||
    size !== 0.5 ||
    grid.width !== frame.width * 2 - 1 ||
    grid.height !== frame.height * 2 - 1 ||
    north !== frame.north ||
    west !== frame.west + (id === 'nazko' ? 0.5 : 0)
  )
    return null
  return {
    xy,
    positions,
    rgb: rgb?.length === positions.length ? rgb : undefined,
    ids: voxels.ids,
    width: grid.width,
    height: grid.height,
    bands: band_count,
    size,
    west: west - origin[0],
    north: north - origin[1],
    terrainWest: frame.west - origin[0],
    terrainWidth: frame.width,
    terrainHeight: frame.height,
    terrain: dtm.values,
  }
}

/** Clip by the cells actually rendered, including both filters. A coordinate match only locates the cube to inspect. */
export function sampleOverlay(
  frame: NonNullable<ReturnType<typeof overlayFrame>>,
  indices: Uint32Array,
  style: OverlayStyle,
) {
  if (style === 'off' || (style === 'rgb' && !frame.rgb) || !indices.length) return null
  const { xy, positions: source, rgb, width, height, size, terrain, terrainWidth } = frame
  const positions = new Float32Array(source.length)
  const colors = new Uint8Array(source.length)
  const pickIndices = new Int32Array(source.length / 3)
  let count = 0
  for (let i = 0; i < xy.length / 2; i++) {
    const localX = xy[2 * i]
    const east = localX - frame.west
    const south = frame.north - xy[2 * i + 1]
    const col = Math.floor(east / size),
      row = Math.floor(south / size)
    if (!(col >= 0 && col < width && row >= 0 && row < height)) continue
    const tc = Math.floor(localX - frame.terrainWest),
      tr = Math.floor(south)
    if (tc < 0 || tc >= terrainWidth || tr < 0 || tr >= frame.terrainHeight) continue
    // Subtract the signed residual once for this display only. Negative heights remain excluded.
    const z = source[3 * i + 2] - terrain[tr * terrainWidth + tc]
    const level = Math.floor(z / size)
    if (!(level >= 0 && level < frame.bands)) continue
    const display = addressIndex(frame.ids, (level * height + row) * width + col, indices)
    if (display < 0) continue
    const k = count * 3
    positions[k] = east
    positions[k + 1] = height * size - south
    positions[k + 2] = z
    if (style === 'rgb' && rgb) {
      colors[k] = rgb[i * 3]
      colors[k + 1] = rgb[i * 3 + 1]
      colors[k + 2] = rgb[i * 3 + 2]
    } else {
      colors[k] = colors[k + 1] = colors[k + 2] = 255
    }
    pickIndices[count++] = display
  }
  if (!count) return null
  return {
    count,
    geometry: {
      positions: positions.subarray(0, count * 3),
      colors: colors.subarray(0, count * 3),
      pickIndices: pickIndices.subarray(0, count),
    },
  }
}
