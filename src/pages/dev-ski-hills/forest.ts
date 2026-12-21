import { WINTER } from './winterStyle'

/**
 * The trees on a hill, as `scripts/ski-hills/build_forest.py` writes them, and the order to draw
 * them in. DOM-free.
 */

/** West, south, east, north. */
export type Box = readonly [number, number, number, number]

export interface Forest {
  /** The ground the cover picture lies on. */
  coverBox: Box
  count: number
  /** Trees on each square metre of the ground they cover, for how many to draw from afar. */
  perSquareMetre: number
  /** Web Mercator, 0 to 1, of the box's north-west corner; `x` and `y` are from here. */
  origin: readonly [number, number]
  x: Float32Array
  y: Float32Array
  /** Metres: the ground at the stem, the tree's height and its crown's radius. */
  foot: Float32Array
  height: Float32Array
  crown: Float32Array
}

const HEADER = 64
const TREE = 8
const RAD = Math.PI / 180

export const mercatorX = (longitude: number) => (longitude + 180) / 360
export const mercatorY = (latitude: number) => (1 - Math.asinh(Math.tan(latitude * RAD)) / Math.PI) / 2

export function readForest(buffer: ArrayBuffer): Forest {
  const count = (buffer.byteLength - HEADER) / TREE
  if (!Number.isInteger(count) || count < 0) throw new Error(`A forest file of ${buffer.byteLength} bytes is cut short`)
  const view = new DataView(buffer)
  const box = (at: number) => [0, 8, 16, 24].map((by) => view.getFloat64(at + by, true)) as unknown as Box
  const [west, south, east, north] = box(0)
  const origin = [mercatorX(west), mercatorY(north)] as const
  const width = mercatorX(east) - origin[0]
  const height = mercatorY(south) - origin[1]
  const forest: Forest = {
    coverBox: box(32),
    count,
    perSquareMetre: count / (width * height * (40_075_016.7 * Math.cos(((south + north) / 2) * RAD)) ** 2),
    origin,
    x: new Float32Array(count),
    y: new Float32Array(count),
    foot: new Float32Array(count),
    height: new Float32Array(count),
    crown: new Float32Array(count),
  }
  for (let i = 0; i < count; i++) {
    const at = HEADER + i * TREE
    forest.x[i] = (view.getUint16(at, true) / 65535) * width
    forest.y[i] = (view.getUint16(at + 2, true) / 65535) * height
    forest.foot[i] = view.getUint16(at + 4, true) / 20
    forest.height[i] = view.getUint8(at + 6) / 5
    forest.crown[i] = view.getUint8(at + 7) / 10
  }
  return forest
}

export const TREE_FLOATS = 7
const DRAWN_HEIGHT = 0.85

/** One layout for the web vertex buffer and the native Metal buffer. With
 * depth writes enabled Metal can draw in the file's density order. */
export function fillTreeInstances(forest: Forest, instances: Float32Array, order?: Uint32Array) {
  const count = order?.length ?? forest.count
  for (let i = 0; i < count; i++) {
    const tree = order?.[i] ?? i
    const tall = forest.height[tree] * DRAWN_HEIGHT
    instances.set(
      [
        forest.x[tree],
        forest.y[tree],
        forest.foot[tree],
        tall,
        Math.max(forest.crown[tree] * 2.5, tall * 0.5),
        tree % 3,
        tree / forest.count,
      ],
      i * TREE_FLOATS,
    )
  }
}

const BUCKETS = 4096

/** The first `count` trees from the far side of the view to the near, so a nearer one is drawn over those behind it. */
export function farToNear({ x, y }: Pick<Forest, 'x' | 'y'>, count: number, bearing: number): Uint32Array {
  const ax = Math.sin(bearing * RAD)
  const ay = -Math.cos(bearing * RAD)
  let low = Infinity
  let high = -Infinity
  for (let i = 0; i < count; i++) {
    const ahead = x[i] * ax + y[i] * ay
    if (ahead < low) low = ahead
    if (ahead > high) high = ahead
  }
  const step = (BUCKETS - 1) / (high - low || 1)
  const bucket = (i: number) => Math.round((high - (x[i] * ax + y[i] * ay)) * step)
  const start = new Uint32Array(BUCKETS + 1)
  for (let i = 0; i < count; i++) start[bucket(i) + 1]++
  for (let b = 0; b < BUCKETS; b++) start[b + 1] += start[b]
  const order = new Uint32Array(count)
  for (let i = 0; i < count; i++) order[start[bucket(i)]++] = i
  return order
}

/** Square pixels of map to a tree, so a whole mountain's forest reads as trees and not as a dark sheet. */
export const ROOM_PER_TREE = 60

/** The share of the trees to draw: all of them close up, fewer as the ground shrinks. */
export function shareShown(forest: Pick<Forest, 'perSquareMetre'>, metresPerPixel: number, pitch: number): number {
  const perPixel = (forest.perSquareMetre * metresPerPixel ** 2) / Math.max(0.35, Math.cos(pitch * RAD))
  return Math.min(1, 1 / (perPixel * ROOM_PER_TREE || 1))
}

const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
/** How far the woods' colour covers the snow where the canopy is closed. */
const DEEPEST = 0.82
/** The share of the picture's width and height over which it gives way to the basemap. */
const FADE = 0.1

/** Turns a picture of cover (a grey, 0 to 255) into snow and woods, fading out at its edges. */
export function coverPixels(pixels: Uint8ClampedArray, width: number, height: number): void {
  const snow = rgb(WINTER.snow)
  const woods = rgb(WINTER.forest)
  for (let y = 0; y < height; y++) {
    const down = Math.min(y, height - 1 - y) / (height * FADE)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      const cover = (pixels[at] / 255) * DEEPEST
      for (let i = 0; i < 3; i++) pixels[at + i] = snow[i] + (woods[i] - snow[i]) * cover
      const edge = Math.min(1, down, Math.min(x, width - 1 - x) / (width * FADE))
      pixels[at + 3] = 255 * edge * edge * (3 - 2 * edge)
    }
  }
}
