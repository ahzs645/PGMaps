import proj4 from 'proj4'
import { groundWindowCell, lngLatToMercator, mercatorToLngLat, type GroundWindow } from '@pgmaps/geo-toolkit/terrain'
import { definition } from '../../imports/coordinates'
import type { Cloud } from '../cloud'
import { centre, lonLat, publicPlot, siteOf, type Point } from '../overview/location/site'

/**
 * Where the ground lies. Its mesh is a grid of Web Mercator lines whose corners are each reprojected into the plot's
 * own metres, so the tiles are never resampled onto another grid. Positions in the square run from -1 to 1 on both
 * axes, X east and Y south like the tiles.
 */
export interface Place {
  centre: Point
  /** Half the square's side in parts of the world's width, and the same for the detailed middle. */
  half: number
  inner: number
  /** Half the square's side in metres. */
  metres: number
  /** The plot's footprint in local metres: west, south, east, north. */
  footprint: [number, number, number, number]
  toLocal: (mercator: Point) => Point
  toLngLat: (local: Point) => Point
  lngLat: Point
}

const EARTH_M = 40_075_016.685578488
/** Metres of ground beyond the footprint's longer side: the detailed part, and all of it. */
const DETAIL_M = 45
const SURROUND_M = 275
/** The detailed middle fills this share of the picture's width, which makes it about four times as sharp. */
const DETAIL_SHARE = 0.5

/** Null for anything but a published plot. Nothing may be requested for a place this does not give. */
export function placeOf(cloud: Cloud): Place | null {
  if (!publicPlot(cloud)) return null
  const site = siteOf(cloud)
  const lngLat = lonLat(centre(site.bounds), site.crs)
  if (!lngLat) return null
  const [w, s, e, n] = site.bounds
  const [x, y] = cloud.origin
  const projection = proj4('EPSG:4326', definition('EPSG:' + site.crs))
  const reach = Math.max(e - w, n - s) / 2
  const world = EARTH_M * Math.cos((lngLat[1] * Math.PI) / 180)
  return {
    centre: lngLatToMercator(...lngLat),
    half: (reach + SURROUND_M) / world,
    inner: (reach + DETAIL_M) / world,
    metres: reach + SURROUND_M,
    footprint: [w - x, s - y, e - x, n - y],
    lngLat,
    toLocal(mercator) {
      const [east, north] = projection.forward(mercatorToLngLat(...mercator))
      return [east - x, north - y]
    },
    toLngLat: ([east, north]) => projection.inverse([east + x, north + y]) as Point,
  }
}

/** Position in the square, -1 to 1, to position in the picture, 0 to 1. The middle gets more than its share. */
export function toPicture(at: number, { inner, half }: Pick<Place, 'inner' | 'half'>) {
  const edge = inner / half
  const size = Math.abs(at)
  const out =
    size <= edge ? (size / edge) * DETAIL_SHARE : DETAIL_SHARE + ((size - edge) / (1 - edge)) * (1 - DETAIL_SHARE)
  return 0.5 + (Math.sign(at) * out) / 2
}
export function fromPicture(at: number, { inner, half }: Pick<Place, 'inner' | 'half'>) {
  const edge = inner / half
  const size = Math.abs(at - 0.5) * 2
  const out =
    size <= DETAIL_SHARE
      ? (size / DETAIL_SHARE) * edge
      : edge + ((size - DETAIL_SHARE) / (1 - DETAIL_SHARE)) * (1 - edge)
  return Math.sign(at - 0.5) * out
}

export const smoothstep = (from: number, to: number, at: number) => {
  const t = Math.min(1, Math.max(0, (at - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/** The ground is a disc that fades out at its rim, so the landscape does not end at a cut edge. */
export const rimAlpha = (x: number, y: number) => 1 - smoothstep(0.8, 1, Math.hypot(x, y))

export interface Tile {
  z: number
  x: number
  y: number
}

/** Tiles under the disc, or under the detailed middle alone. Nearest the plot first. */
export function tilesOver(place: Place, z: number, middle = false): Tile[] {
  const n = 2 ** z
  const [cx, cy] = place.centre
  const reach = middle ? place.inner : place.half
  const tiles: (Tile & { far: number })[] = []
  for (let y = Math.floor((cy - reach) * n); y <= Math.floor((cy + reach) * n); y++)
    for (let x = Math.floor((cx - reach) * n); x <= Math.floor((cx + reach) * n); x++) {
      const nearest = (from: number, centre: number) => Math.max(from / n, Math.min(centre, (from + 1) / n)) - centre
      if (Math.hypot(nearest(x, cx), nearest(y, cy)) >= place.half || y < 0 || y >= n) continue
      const far = Math.hypot((x + 0.5) / n - cx, (y + 0.5) / n - cy)
      tiles.push({ z, x: ((x % n) + n) % n, y, far })
    }
  return tiles.sort((a, b) => a.far - b.far).map(({ far: _far, ...tile }) => tile)
}

/** One piece of an image and where it goes, both in pixels. */
export interface Piece {
  from: [x: number, y: number, width: number, height: number]
  to: [x: number, y: number, width: number, height: number]
}

/**
 * The pieces of an image covering a Mercator box (west, north, east, south) in a picture `side` pixels across. An image
 * that crosses the edge of the detailed middle is cut there, since the picture's scale changes. Target edges are whole
 * pixels, so neighbouring tiles meet without a seam.
 */
export function piecesOf(
  box: readonly [number, number, number, number],
  size: readonly [number, number],
  place: Place,
  side: number,
  middle = false,
): Piece[] {
  const edge = place.inner / place.half
  const cuts = middle ? [-edge, edge] : [-1, -edge, edge, 1]
  const spans = [0, 1].map((axis) => {
    const low = box[axis],
      high = box[axis + 2]
    const at = (mercator: number) => (mercator - place.centre[axis]) / place.half
    return cuts.slice(1).flatMap((end, i) => {
      const from = Math.max(at(low), cuts[i]),
        to = Math.min(at(high), end)
      const a = Math.round(toPicture(from, place) * side),
        b = Math.round(toPicture(to, place) * side)
      if (!(to > from) || b <= a) return []
      // Whole target pixels first, then the part of the image that belongs under them.
      const source = (pixel: number) => {
        const position = place.centre[axis] + fromPicture(pixel / side, place) * place.half
        return Math.min(size[axis], Math.max(0, ((position - low) / (high - low)) * size[axis]))
      }
      const first = source(a)
      return [{ from: first, width: source(b) - first, to: a, pixels: b - a }]
    })
  })
  return spans[1].flatMap((row) =>
    spans[0].map(
      (column): Piece => ({
        from: [column.from, row.from, column.width, row.width],
        to: [column.to, row.to, column.pixels, row.pixels],
      }),
    ),
  )
}

/** Height above sea level at a longitude and latitude, between the four cells round it. NaN outside or missing. */
export function sampleGround(ground: GroundWindow, [lng, lat]: Point) {
  const [col, row] = groundWindowCell(ground, lng, lat)
  const c = Math.min(ground.width - 2, Math.max(0, Math.floor(col))),
    r = Math.min(ground.height - 2, Math.max(0, Math.floor(row)))
  if (col < c - 0.5 || row < r - 0.5 || col > c + 1.5 || row > r + 1.5) return NaN
  const u = Math.min(1, Math.max(0, col - c)),
    v = Math.min(1, Math.max(0, row - r))
  const i = r * ground.width + c
  const z = ground.elevations
  return (z[i] * (1 - u) + z[i + 1] * u) * (1 - v) + (z[i + ground.width] * (1 - u) + z[i + ground.width + 1] * u) * v
}

/** Level ground kept beside the footprint, and the further metres over which the terrain takes its own shape. */
const LEVEL_M = 3
const RISE_M = 22
/** Far from the plot heights count from its mean ground, beside it from the ground at the nearest edge. */
const SETTLE_M = 150

/**
 * Terrain heights on the returns' own scale, where the plot's ground is 0. Under the footprint the ground is flat,
 * because the returns have had theirs taken away. On a slope the plot's uphill edge is well above its mean, so
 * counting from the mean alone would put a bank along that edge. A plane through the footprint removes it there.
 */
export function relativeGround(
  heightAt: (x: number, y: number) => number,
  [west, south, east, north]: Place['footprint'],
) {
  const cx = (west + east) / 2,
    cy = (south + north) / 2
  let sum = 0,
    count = 0
  const slope = [0, 0],
    spread = [0, 0]
  const samples: [number, number, number][] = []
  for (let i = -4; i <= 4; i++)
    for (let j = -4; j <= 4; j++) {
      const dx = (i / 8) * (east - west),
        dy = (j / 8) * (north - south)
      const z = heightAt(cx + dx, cy + dy)
      if (!Number.isFinite(z)) continue
      samples.push([dx, dy, z])
      sum += z
      count++
    }
  if (!count) return null
  const mean = sum / count
  for (const [dx, dy, z] of samples) {
    slope[0] += dx * (z - mean)
    slope[1] += dy * (z - mean)
    spread[0] += dx * dx
    spread[1] += dy * dy
  }
  // With part of the footprint missing the fit would lean towards the part that is there.
  const plane = count === 81 ? slope.map((v, i) => v / spread[i]) : [0, 0]
  return {
    /** Metres above sea level that are drawn as 0. */
    reference: mean,
    at(x: number, y: number) {
      const px = Math.min(east, Math.max(west, x)),
        py = Math.min(north, Math.max(south, y))
      const away = Math.hypot(x - px, y - py)
      if (away <= LEVEL_M) return 0
      const z = heightAt(x, y)
      if (!Number.isFinite(z)) return 0
      const beside = plane[0] * (px - cx) + plane[1] * (py - cy)
      const base = mean + beside * (1 - smoothstep(0, SETTLE_M, away))
      return (z - base) * smoothstep(LEVEL_M, LEVEL_M + RISE_M, away)
    },
  }
}

/** Mesh lines on one axis, closer together in the detailed middle and with one on each of its edges. */
export function meshLines({ inner, half }: Pick<Place, 'inner' | 'half'>, middle = 56, side = 44) {
  const edge = inner / half
  const between = (from: number, to: number, count: number) =>
    Array.from({ length: count }, (_, i) => from + ((to - from) * i) / count)
  return [...between(-1, -edge, side), ...between(-edge, edge, middle), ...between(edge, 1, side), 1]
}

/** Triangles in local metres, counterclockwise from above, with picture coordinates. */
export function groundMesh(place: Place, heightAt: (x: number, y: number) => number) {
  const lines = meshLines(place)
  const n = lines.length
  const corners = new Float32Array(n * n * 3)
  lines.forEach((y, row) =>
    lines.forEach((x, column) => {
      const [east, north] = place.toLocal([place.centre[0] + x * place.half, place.centre[1] + y * place.half])
      corners.set([east, north, heightAt(east, north)], (row * n + column) * 3)
    }),
  )
  const picture = lines.map((at) => toPicture(at, place))
  const positions: number[] = [],
    uvs: number[] = []
  for (let row = 0; row < n - 1; row++)
    for (let column = 0; column < n - 1; column++) {
      // Cells wholly outside the disc are transparent.
      const nearest = (i: number) => Math.min(Math.abs(lines[i]), Math.abs(lines[i + 1]))
      if (Math.hypot(nearest(row), nearest(column)) >= 1) continue
      for (const [r, c] of [
        [row + 1, column],
        [row + 1, column + 1],
        [row, column + 1],
        [row + 1, column],
        [row, column + 1],
        [row, column],
      ]) {
        const at = (r * n + c) * 3
        positions.push(corners[at], corners[at + 1], corners[at + 2])
        uvs.push(picture[c], picture[r])
      }
    }
  return { positions: Float32Array.from(positions), uvs: Float32Array.from(uvs) }
}
