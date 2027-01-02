import { channelFor, pointColors } from '../attributes'
import { gridCoordinate, NAZKO, type Cloud } from '../cloud'
import { TILE_METRICS, TILE_SIZE_M, displayTileValue, tileSide, tileValue, type TileMetric } from '../tileMetrics'
import { product, type Frame, type Product } from './products'

export type PointColour = 'height' | 'rgb' | 'intensity'
export type TileMode = NonNullable<Product['tile']>['mode']

function pointPalette(cloud: Cloud, colour: PointColour) {
  const channel = channelFor(cloud, cloud.models[0], colour)
  const colors = pointColors(cloud, channel, 'Forest', false, channel.domain)
  return { channel, colors }
}

/** Keep projected XY and relative Z distances. The display gap only translates the cloud. */
function pointPositions(cloud: Cloud, frame: Frame, base: number) {
  const positions = new Float32Array(cloud.positions.length)
  const dx = cloud.origin[0] - frame.west,
    dy = cloud.origin[1] - (frame.north - frame.height)
  const [lo, hi] = cloud.heightRange
  for (let i = 0; i < cloud.ids.length; i++) {
    // Preserve the native half-metre cell after rebasing in the raster frame.
    // Rows run south, so keep the bin of -Y on either side of a north edge.
    positions[3 * i] = gridCoordinate(dx + (cloud.xy?.[2 * i] ?? cloud.positions[3 * i]))
    positions[3 * i + 1] = -gridCoordinate(-(dy + (cloud.xy?.[2 * i + 1] ?? cloud.positions[3 * i + 1])))
    positions[3 * i + 2] = base + (cloud.positions[3 * i + 2] - lo)
  }
  return { positions, base, top: base + (hi - lo) }
}

/** A mask changes the pick offset, spacing changes Z and a palette changes RGB.
 * Preserve the other two arrays so WebGL only uploads the affected attribute. */
export function pointRenderer(cloud: Cloud, frame: Frame) {
  let palette: ReturnType<typeof pointPalette> | undefined
  let projection: ReturnType<typeof pointPositions> | undefined
  let pickIndices: Int32Array | undefined
  return (base: number, firstPick: number, colour: PointColour) => {
    if (palette?.channel.key !== colour) palette = pointPalette(cloud, colour)
    if (projection?.base !== base) projection = pointPositions(cloud, frame, base)
    if (pickIndices?.[0] !== firstPick) {
      pickIndices = new Int32Array(cloud.ids.length)
      for (let i = 0; i < pickIndices.length; i++) pickIndices[i] = firstPick + i
    }
    const geometry = { positions: projection.positions, colors: palette.colors, pickIndices }
    return { geometry, base, top: projection.top, channel: palette.channel }
  }
}

export function pointLayer(cloud: Cloud, frame: Frame, base: number, firstPick: number, colour: PointColour) {
  return pointRenderer(cloud, frame)(base, firstPick, colour)
}

/** Rows in the published grids start in the southwest. Raster arrays start in the northwest. */
export function tileNumber(index: number, side: number) {
  return (side - 1 - Math.floor(index / side)) * side + (index % side) + 1
}

/** Where a tile lies among the cells of its sheet. The reverse of `tileNumber`. */
export function tileCell(tile: number, side: number) {
  return (side - 1 - Math.floor((tile - 1) / side)) * side + ((tile - 1) % side)
}

export function tileProduct(cloud: Cloud, key: TileMetric = 'n_trees', mode: TileMode = 'fm'): Product {
  const tiles = cloud.tiles!
  const side = tileSide(tiles)
  const info = TILE_METRICS.find((m) => m.key === key)!
  const compare = info.modelDependent ? mode : 'fm'
  const values = Float64Array.from({ length: side * side }, (_, index) => {
    const row = tiles[tileNumber(index, side) - 1]
    return displayTileValue(key, tileValue(row, key, compare)) ?? NaN
  })
  const { tile_xmin: west, tile_ymin: south } = tiles[0].fm
  const unit = info.unit === '%' && compare === 'delta' ? 'pp' : info.unit
  const model = !info.modelDependent
    ? 'Shared'
    : compare === 'fm'
      ? 'ForestMamba'
      : compare === 'sat'
        ? 'SegmentAnyTree'
        : 'FM minus SAT'
  const layer = product({
    id: 'tiles',
    label: 'Tiles · 20 m',
    reference: info.label,
    model,
    metres: false,
    values,
    tile: { key, mode: compare, unit, precision: info.precision },
    grid: { width: side, height: side, west, north: south + side * TILE_SIZE_M, resolution: TILE_SIZE_M },
    ramp: compare === 'delta' ? 'Spectral' : 'Plasma',
    description:
      info.description +
      ' This flat layer uses the full processing run.' +
      (unit === 'pp' ? ' Differences are percentage points.' : ''),
    source: '3Dtrees ' + (cloud.id === NAZKO ? '3794' : cloud.id) + ' · ' + key,
  })
  if (compare === 'delta' && layer.domain) {
    const extent = Math.max(-layer.domain[0], layer.domain[1])
    if (extent > 0) layer.domain = [-extent, extent]
  }
  return layer
}

/** Use exact XY for picked points and tile centres. Structural tiles include the
 * southwest edge. Raster footprints include the northwest edge. */
export function indexAt(frame: Frame, xy: [number, number], layer?: Product) {
  const { west, north, width, height } = layer?.grid ?? frame
  const step = layer?.grid?.resolution ?? 1
  const col = Math.floor((xy[0] - west) / step)
  const row = layer?.tile
    ? height - 1 - Math.floor((xy[1] - (north - height * step)) / step)
    : Math.floor((north - xy[1]) / step)
  return col >= 0 && col < width && row >= 0 && row < height ? row * width + col : -1
}
