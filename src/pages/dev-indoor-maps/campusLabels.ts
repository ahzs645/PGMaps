/**
 * Keeps the campus map's building numbers and the bus shelter's label from covering each other when
 * the map is small or far out. Everything is in CSS pixels on screen. No DOM.
 */
export type Point = { x: number; y: number }

/** A building number's size with the space kept round it. PGMaps Field's are larger, for a finger. */
const NUMBER = { x: 29, y: 26 }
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

/** Something drawn on the map, by its middle and its size on screen. */
export interface LabelBox extends Point {
  width: number
  height: number
}

/** Which of these there is room for. Each keeps clear of those before it, so the first matter most. */
export function clearBoxes(boxes: readonly LabelBox[], reserved: readonly LabelBox[] = []): boolean[] {
  const kept = [...reserved]
  return boxes.map((box) => {
    const covered = kept.some(
      (k) => Math.abs(k.x - box.x) < (k.width + box.width) / 2 && Math.abs(k.y - box.y) < (k.height + box.height) / 2,
    )
    if (!covered) kept.push(box)
    return !covered
  })
}

export interface LabelSpot {
  /** The middle of the label, from the stop. */
  x: number
  y: number
}
const PICTURE = { x: 30, y: 28 }
const GAP = 4
/** The shelter's label, in the order its places are preferred. */
export const labelSpots: readonly LabelSpot[] = [
  { x: 0, y: -PICTURE.y / 2 },
  { x: 0, y: GAP + PICTURE.y / 2 },
  { x: -GAP - PICTURE.x / 2, y: 0 },
  { x: GAP + PICTURE.x / 2, y: 0 },
]

/**
 * The first place clear of every number, or none. The place already shown needs less room than a new
 * one, so the label does not jump back and forth while the map moves.
 */
export function labelSpot(stop: Point, numbers: readonly Point[], shown?: LabelSpot): LabelSpot | undefined {
  return labelSpots.find((spot) => {
    const room = spot === shown ? 0 : 4
    return numbers.every(
      (n) =>
        Math.abs(n.x - stop.x - spot.x) >= (PICTURE.x + NUMBER.x) / 2 + room ||
        Math.abs(n.y - stop.y - spot.y) >= (PICTURE.y + NUMBER.y) / 2 + room,
    )
  })
}

/** What the campus signs call each building, short enough to stand on the map. */
export const buildingNames: Readonly<Record<string, string>> = {
  '03': 'McCaffray Hall',
  '04': 'Research Laboratory',
  '05': 'Weller Library',
  '06': 'Conference and Student Centre',
  '07': 'Agora',
  '08': 'Teaching Laboratory',
  '09': 'Health Sciences Centre',
  '10': 'Teaching and Learning Centre',
  '11': 'Forestry Laboratory',
  '14': 'Northern Sport Centre',
}

export type NameSide = 'right' | 'left'
export interface NamedNumber {
  /** The number's middle. Left out where the number itself is not shown. */
  at?: Point
  name?: string
  /** Shown whatever it covers. */
  always?: boolean
}
const NAME_HEIGHT = 26
/** From a mark outdoors to the middle of the name under it. */
const UNDER = 22
/** Bold text at the map's label size, with its edges. */
const nameWidth = (name: string) => name.length * 6.6 + 18

/**
 * Which side of its number each building's name stands on, or none where it would cover a number, a
 * stop, another name or the map's edge. The side already shown needs less room, so names do not blink
 * while the map moves. A stop can have a name of its own `under` it.
 */
export function nameSides(
  numbers: readonly NamedNumber[],
  {
    stops = [],
    width,
    shown = [],
  }: { stops?: readonly (Point & { under?: string })[]; width: number; shown?: readonly (NameSide | undefined)[] },
): (NameSide | undefined)[] {
  type Box = { x0: number; x1: number; y: number; of?: number }
  const block = ({ x, y }: Point, of?: number): Box => ({ x0: x - NUMBER.x / 2, x1: x + NUMBER.x / 2, y, of })
  const taken = [...numbers.flatMap(({ at }, i) => (at ? [block(at, i)] : [])), ...stops.map((at) => block(at))]
  for (const { x, y, under } of stops)
    if (under) taken.push({ x0: x - nameWidth(under) / 2, x1: x + nameWidth(under) / 2, y: y + UNDER })
  const sides: (NameSide | undefined)[] = numbers.map(() => undefined)
  const order = numbers.map((_, i) => i).sort((a, b) => Number(!!numbers[b].always) - Number(!!numbers[a].always))
  for (const i of order) {
    const { at, name, always } = numbers[i]
    if (!at || !name) continue
    const boxes = (['right', 'left'] as const).map((side) => {
      const near = at.x + (side === 'right' ? NUMBER.x / 2 : -NUMBER.x / 2)
      const far = near + (side === 'right' ? 1 : -1) * nameWidth(name)
      return { side, x0: Math.min(near, far), x1: Math.max(near, far), y: at.y }
    })
    if (shown[i] === 'left') boxes.reverse()
    const fits = ({ side, x0, x1, y }: Box & { side: NameSide }) => {
      const room = shown[i] === side ? 0 : 6
      return (
        x0 >= 0 &&
        x1 <= width &&
        taken.every(
          (t) => t.of === i || t.x1 <= x0 - room || t.x0 >= x1 + room || Math.abs(t.y - y) >= NAME_HEIGHT + room / 2,
        )
      )
    }
    const box =
      boxes.find(fits) ?? (always ? (boxes.find(({ x0, x1 }) => x0 >= 0 && x1 <= width) ?? boxes[0]) : undefined)
    if (!box) continue
    sides[i] = box.side
    taken.push(box)
  }
  return sides
}

/** A building number, the side for its name and any offset, in screen pixels. */
export type PlacedNumber = { x: number; y: number; side?: NameSide } | null

/** Give a live availability note priority on both maps. An obscured button would still receive focus. */
export function placeNumbers(
  buildings: readonly { id: string; at: Point }[],
  {
    notes,
    size = NUMBER,
    ...layout
  }: Parameters<typeof nameSides>[1] & {
    size?: Point
    notes?: ReadonlyMap<string, string>
  },
): PlacedNumber[] {
  const spots = spreadNumbers(
    buildings.map(({ at }) => at),
    size,
  )
  const labels = buildings.map(({ id, at }, i) => {
    const note = notes?.get(id)
    return note
      ? { at: spots[i] ?? at, name: note, always: true }
      : { at: spots[i], name: notes ? undefined : buildingNames[id] }
  })
  const sides = nameSides(labels, layout)
  const reserved = labels.flatMap(({ at, name, always }, i) => {
    if (!always || !at || !name) return []
    const direction = sides[i] === 'right' ? 1 : -1
    const width = nameWidth(name)
    return [
      { ...at, width: size.x, height: size.y },
      { x: at.x + (direction * (size.x + width)) / 2, y: at.y, width, height: NAME_HEIGHT },
    ]
  })
  return labels.map(({ at, always }, i) => {
    if (!at) return null
    if (
      !always &&
      reserved.some(
        (box) =>
          Math.abs(at.x - box.x) < (size.x + box.width) / 2 && Math.abs(at.y - box.y) < (size.y + box.height) / 2,
      )
    )
      return null
    return { x: Math.round(at.x - buildings[i].at.x), y: Math.round(at.y - buildings[i].at.y), side: sides[i] }
  })
}

/** What the numbers and names of `placeNumbers` cover on screen. */
export function numberBoxes(
  buildings: readonly { id: string; at: Point }[],
  places: readonly PlacedNumber[],
  notes?: ReadonlyMap<string, string>,
): LabelBox[] {
  return buildings.flatMap(({ id, at }, i) => {
    const place = places[i]
    if (!place) return []
    const box = { x: at.x + place.x, y: at.y + place.y, width: NUMBER.x, height: NUMBER.y }
    const name = notes ? notes.get(id) : buildingNames[id]
    if (!name || !place.side) return [box]
    const width = nameWidth(name)
    const x = box.x + ((place.side === 'right' ? 1 : -1) * (NUMBER.x + width)) / 2
    return [box, { x, y: box.y, width, height: NAME_HEIGHT }]
  })
}

/** Voice commands can use the visible number and availability text as one phrase. */
export function buildingLabel(id: string, note?: string, action = 'Enter building ' + id) {
  return [action, note, buildingNames[id]].filter(Boolean).join(' ')
}
