import { NAZKO_SOURCE, nazkoFocusCloud, type Cloud } from '../../cloud'
import { verifiedBytes } from '../../surveyFile'
import { TILE_SIZE_M } from '../../tileMetrics'

export interface NazkoFocus {
  tiles: readonly Blob[]
  /** Projected coordinates of the picked return, in BC Albers metres. */
  x: number
  y: number
  width: 5 | 10
  id: number
  /** Southwest corner of the entire Nazko plot. */
  origin: [number, number]
}

const SIDE = 5
const PLOT_SIZE = SIDE * TILE_SIZE_M
const decoder = new TextDecoder('utf-8', { fatal: true })

// Release the decoded tile before allocating the next one. Only rows in the square survive.
async function appendTile(
  { tiles, width, origin }: NazkoFocus,
  tile: number,
  [west, south]: [number, number],
  rows: number[][],
) {
  const blob = tiles[tile - 1]
  if (!blob || blob.size > 12 * 1024 ** 2) throw Error('Missing or oversized Nazko detail tile.')
  // Members 0 and 1 are the overview and terrain. Tiles 1–25 occupy members 2–26.
  const bytes = await verifiedBytes(blob, tile + 1)
  const data = JSON.parse(decoder.decode(bytes))
  if (
    data?.schema !== 'nazko-tile-v2' ||
    data.tile !== tile ||
    data.sourceCount !== NAZKO_SOURCE ||
    !Array.isArray(data.origin) ||
    data.origin.length !== 2 ||
    data.origin[0] !== origin[0] ||
    data.origin[1] !== origin[1] ||
    !Array.isArray(data.points) ||
    !data.points.length ||
    data.points.length > 200000
  )
    throw Error('The Nazko detail tile does not match the selected survey.')

  const x0 = ((tile - 1) % SIDE) * TILE_SIZE_M
  const y0 = Math.floor((tile - 1) / SIDE) * TILE_SIZE_M
  for (const row of data.points) {
    if (
      !Array.isArray(row) ||
      row.length !== 27 ||
      !Number.isFinite(row[0]) ||
      !Number.isFinite(row[1]) ||
      row[0] < x0 ||
      row[0] >= x0 + TILE_SIZE_M ||
      row[1] < y0 ||
      row[1] >= y0 + TILE_SIZE_M
    )
      throw Error('Invalid return in the Nazko detail tile.')
    const east = origin[0] + row[0]
    const north = origin[1] + row[1]
    if (east < west || east >= west + width || north < south || north >= south + width) continue
    // Keep the projected location stable through the change of origin, before WebGL rounding.
    row[0] = east - west
    row[1] = north - south
    rows.push(row)
  }
}

export async function loadNazkoFocus(request: NazkoFocus): Promise<Cloud> {
  const { tiles, x, y, width, id, origin } = request
  if (!Array.isArray(tiles) || tiles.length !== SIDE ** 2) throw Error('Attach the complete Nazko survey file.')
  if (
    (width !== 5 && width !== 10) ||
    !Number.isInteger(id) ||
    id < 0 ||
    id >= NAZKO_SOURCE ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Array.isArray(origin) ||
    origin.length !== 2 ||
    !origin.every(Number.isFinite) ||
    x < origin[0] ||
    x >= origin[0] + PLOT_SIZE ||
    y < origin[1] ||
    y >= origin[1] + PLOT_SIZE
  )
    throw Error('Invalid Nazko return or detail square.')

  const west = x - width / 2
  const south = y - width / 2
  const corner: [number, number] = [west, south]
  const rows: number[][] = []
  // The square can intersect at most two tiles per axis. Retain its extent at the plot edges.
  for (let j = 0; j < SIDE; j++) {
    const bottom = origin[1] + j * TILE_SIZE_M
    if (bottom >= south + width || bottom + TILE_SIZE_M <= south) continue
    for (let i = 0; i < SIDE; i++) {
      const left = origin[0] + i * TILE_SIZE_M
      if (left >= west + width || left + TILE_SIZE_M <= west) continue
      await appendTile(request, 1 + j * SIDE + i, corner, rows)
    }
  }
  const cloud = nazkoFocusCloud(corner, width, rows)
  const picked = cloud.ids.indexOf(id)
  // The parent can supply Float32 scene coordinates. Their maximum rounding error here is under 0.01 mm.
  if (
    picked < 0 ||
    Math.abs(cloud.xy![2 * picked] - width / 2) > 1e-5 ||
    Math.abs(cloud.xy![2 * picked + 1] - width / 2) > 1e-5
  )
    throw Error('The picked return does not match this Nazko detail square.')
  return cloud
}
