/**
 * Keeps the campus map's building numbers and the bus shelter's label from covering each other when
 * the map is small or far out. Everything is in CSS pixels on screen. No DOM.
 */
export type Point = { x: number; y: number }

/** A building number's size with the space kept round it. PGMaps Field's are larger, for a finger. */
const NUMBER = { x: 29, y: 24 }
/** How far a number may stand from its building. */
const REACH = 14

const overlap = (a: Point, b: Point, size: Point) => ({
  x: size.x - Math.abs(a.x - b.x),
  y: size.y - Math.abs(a.y - b.y),
})

/**
 * Places on screen from the camera alone, for a map that cannot be asked while it moves (React
 * Native's answers come later). They are right to each other, which is all the labels need.
 */
export function onScreen(camera: { zoom: number; bearing: number; pitch: number }) {
  const size = 512 * 2 ** camera.zoom
  const turn = (-camera.bearing * Math.PI) / 180
  const tilt = Math.cos((camera.pitch * Math.PI) / 180)
  // Measured from the campus, so the numbers stay small enough to be exact.
  const [lng0, lat0] = [-122.8135, 53.892]
  const north = (lat: number) => Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)
  return ([lng, lat]: readonly [number, number]): Point => {
    const x = ((lng - lng0) / 360) * size
    const y = (north(lat0) - north(lat)) * size
    return { x: x * Math.cos(turn) - y * Math.sin(turn), y: (x * Math.sin(turn) + y * Math.cos(turn)) * tilt }
  }
}

/**
 * Where each building's number goes: at its building, moved aside by a few pixels when numbers
 * touch, or nowhere when there is no room for it until the map comes closer.
 */
export function spreadNumbers(homes: readonly Point[], size: Point = NUMBER): (Point | undefined)[] {
  const spots = homes.map(({ x, y }) => ({ x, y }))
  for (let turn = 0; turn < 40; turn++) {
    let moved = false
    for (let i = 0; i < spots.length; i++)
      for (let j = i + 1; j < spots.length; j++) {
        const over = overlap(spots[i], spots[j], size)
        if (over.x <= 0.01 || over.y <= 0.01) continue
        moved = true
        // The shorter way out, half each, keeping the two on the sides their buildings are.
        const axis = over.x < over.y ? 'x' : 'y'
        const way = homes[i][axis] <= homes[j][axis] ? -1 : 1
        spots[i][axis] += (way * over[axis]) / 2
        spots[j][axis] -= (way * over[axis]) / 2
      }
    if (!moved) break
    spots.forEach((spot, i) => {
      for (const axis of ['x', 'y'] as const)
        spot[axis] = Math.max(homes[i][axis] - REACH, Math.min(homes[i][axis] + REACH, spot[axis]))
    })
  }
  const kept: Point[] = []
  return spots.map((spot) => {
    if (kept.some((k) => overlap(spot, k, size).x > 2 && overlap(spot, k, size).y > 2)) return undefined
    kept.push(spot)
    return spot
  })
}

export interface LabelSpot {
  /** The middle of the label, from the stop. */
  x: number
  y: number
  words: boolean
}
const WORDS = { x: 100, y: 28 }
const PICTURE = { x: 30, y: 28 }
const GAP = 4
/** The shelter's label, in the order its places are preferred. */
export const labelSpots: readonly LabelSpot[] = [
  { x: 0, y: -WORDS.y / 2, words: true },
  { x: 0, y: GAP + WORDS.y / 2, words: true },
  { x: 0, y: -PICTURE.y / 2, words: false },
  { x: 0, y: GAP + PICTURE.y / 2, words: false },
  { x: -GAP - PICTURE.x / 2, y: 0, words: false },
  { x: GAP + PICTURE.x / 2, y: 0, words: false },
]

/**
 * The first place clear of every number, or none. The place already shown needs less room than a new
 * one, so the label does not jump back and forth while the map moves.
 */
export function labelSpot(stop: Point, numbers: readonly Point[], shown?: LabelSpot): LabelSpot | undefined {
  return labelSpots.find((spot) => {
    const size = spot.words ? WORDS : PICTURE
    const room = spot === shown ? 0 : 4
    return numbers.every(
      (n) =>
        Math.abs(n.x - stop.x - spot.x) >= (size.x + NUMBER.x) / 2 + room ||
        Math.abs(n.y - stop.y - spot.y) >= (size.y + NUMBER.y) / 2 + room,
    )
  })
}
