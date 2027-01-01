/** What the Signs page does to one shape of a design: move it, pull at its handles, add a point. Metres. No DOM. */
import { boundsOf, itemBounds, patchesOf, type Colour, type ItemType, type SignItem, type Spot } from './signArt.ts'

/** To a millimetre, as nobody measures a sign closer. */
const mm = (value: number) => Math.round(value * 1000) / 1000
const LEAST = 0.002
/** The tallest letters that `signArt.ts` takes. */
const TALL = 5

export function movedItem<T extends SignItem>(item: T, right: number, up: number): T {
  const moved = ([x, y]: Spot): Spot => [mm(x + right), mm(y + up)]
  if (item.type === 'shape')
    return { ...item, points: item.points.map(moved), holes: item.holes?.map((h) => h.map(moved)) }
  if (item.type === 'line') return { ...item, points: item.points.map(moved) }
  return { ...item, x: mm(item.x + right), y: mm(item.y + up) }
}

export interface Handle {
  /** `n`, `e`, `s`, `w` and the four between them, a point's number, a hole's and its point's (`1.4`), or what it sets. */
  id: string
  at: Spot
  point?: true
}
const middleOf = (item: SignItem): Spot => {
  const { l, r, low, high } = boundsOf(patchesOf({ ...item, turn: undefined }).flatMap(({ outline }) => outline))
  return [(l + r) / 2, (low + high) / 2]
}
const turnedAbout = ([x, y]: Spot, [a, b]: Spot, degrees: number): Spot => {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
  return [a + (x - a) * c - (y - b) * s, b + (x - a) * s + (y - b) * c]
}
function plainHandles(item: SignItem): Handle[] {
  switch (item.type) {
    case 'rect': {
      const { x, y, w, h } = item
      return (
        [
          ['sw', x, y],
          ['s', x + w / 2, y],
          ['se', x + w, y],
          ['e', x + w, y + h / 2],
          ['ne', x + w, y + h],
          ['n', x + w / 2, y + h],
          ['nw', x, y + h],
          ['w', x, y + h / 2],
        ] as const
      ).map(([id, a, b]) => ({ id, at: [a, b] }))
    }
    case 'ellipse': {
      const { x, y, rx, ry } = item
      return [
        { id: 'e', at: [x + rx, y] },
        { id: 'n', at: [x, y + ry] },
        { id: 'w', at: [x - rx, y] },
        { id: 's', at: [x, y - ry] },
      ]
    }
    case 'line':
      return item.points.map((at, i) => ({ id: String(i), at, point: true }))
    case 'shape':
      return [
        ...item.points.map((at, i): Handle => ({ id: String(i), at, point: true })),
        ...(item.holes ?? []).flatMap((hole, k) => hole.map((at, i): Handle => ({ id: `${k}.${i}`, at, point: true }))),
      ]
    case 'text': {
      const { r } = itemBounds({ ...item, turn: undefined })
      return [{ id: 'size', at: [r, item.y + item.size] }]
    }
    case 'said':
      return [
        { id: 'size', at: [item.x, item.y + item.size] },
        { id: 'wide', at: [item.x + item.most, item.y] },
      ]
    case 'print': {
      const { l, r, low, high } = itemBounds({ ...item, turn: undefined })
      return [
        item.align === 'right' ? { id: 'wide', at: [l, (low + high) / 2] } : { id: 'wide', at: [r, (low + high) / 2] },
        { id: 'step', at: [(l + r) / 2, low] },
      ]
    }
  }
}
export function handlesOf(item: SignItem): Handle[] {
  const handles = plainHandles(item)
  if (!item.turn) return handles
  const middle = middleOf(item)
  return handles.map((handle) => ({ ...handle, at: turnedAbout(handle.at, middle, item.turn!) }))
}

/** Two ends of a box after one of them was pulled. They never pass each other. */
const ends = (low: number, high: number, to: number, pulled: 'low' | 'high'): [number, number] =>
  pulled === 'low' ? [Math.min(to, high - LEAST), high] : [low, Math.max(to, low + LEAST)]
function pulled(item: SignItem, id: string, [x, y]: Spot): SignItem {
  switch (item.type) {
    case 'rect': {
      let [l, r, low, high] = [item.x, item.x + item.w, item.y, item.y + item.h]
      if (id.includes('w')) [l, r] = ends(l, r, x, 'low')
      if (id.includes('e')) [l, r] = ends(l, r, x, 'high')
      if (id.includes('s')) [low, high] = ends(low, high, y, 'low')
      if (id.includes('n')) [low, high] = ends(low, high, y, 'high')
      return { ...item, x: mm(l), y: mm(low), w: mm(r - l), h: mm(high - low) }
    }
    case 'ellipse':
      return id === 'e' || id === 'w'
        ? { ...item, rx: Math.max(LEAST, mm(Math.abs(x - item.x))) }
        : { ...item, ry: Math.max(LEAST, mm(Math.abs(y - item.y))) }
    case 'line':
      return { ...item, points: item.points.map((point, i) => (String(i) === id ? [mm(x), mm(y)] : point)) }
    case 'shape': {
      const put = (ring: Spot[], prefix: string) =>
        ring.map((point, i): Spot => (prefix + i === id ? [mm(x), mm(y)] : point))
      return { ...item, points: put(item.points, ''), holes: item.holes?.map((hole, k) => put(hole, k + '.')) }
    }
    case 'text': {
      return { ...item, size: Math.min(TALL, Math.max(LEAST, mm(y - item.y))) }
    }
    case 'said':
      return id === 'size'
        ? { ...item, size: Math.max(LEAST, mm(y - item.y)) }
        : { ...item, most: Math.max(0.01, mm(x - item.x)) }
    case 'print': {
      if (id === 'step') return { ...item, step: Math.max(LEAST, mm((item.y - y) / (item.rows.length - 0.55))) }
      const long = Math.max(...item.rows)
      const reach = Math.abs(x - item.x) * (item.align === 'middle' ? 2 : 1)
      return { ...item, w: Math.max(0.01, mm(reach / long)) }
    }
  }
}
/** An item after one of its handles was pulled to a spot. The rest of it stays where it is, turned or not. */
export function pulledItem<T extends SignItem>(item: T, id: string, to: Spot): T {
  if (!item.turn) return pulled(item, id, to) as T
  const middle = middleOf(item)
  const next = pulled(item, id, turnedAbout(to, middle, -item.turn))
  // It turns about its own middle, which has just moved.
  const own = middleOf(next)
  const [x, y] = turnedAbout(own, middle, item.turn)
  return movedItem(next, x - own[0], y - own[1]) as T
}

/** A point more on the side of a shape or a line that is closest to a spot. */
export function withPoint(item: SignItem, at: Spot): SignItem {
  if (item.type !== 'shape' && item.type !== 'line') return item
  const spot = item.turn ? turnedAbout(at, middleOf(item), -item.turn) : at
  const rings = [item.points, ...(item.type === 'shape' ? (item.holes ?? []) : [])]
  const closed = item.type === 'shape' || !!item.closed
  let best = { far: Infinity, ring: 0, after: 0 }
  rings.forEach((points, ring) =>
    points.slice(0, closed ? undefined : -1).forEach((a, after) => {
      const b = points[(after + 1) % points.length]
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
      const t = Math.max(0, Math.min(1, ((spot[0] - a[0]) * dx + (spot[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
      const far = Math.hypot(a[0] + t * dx - spot[0], a[1] + t * dy - spot[1])
      if (far < best.far) best = { far, ring, after }
    }),
  )
  const put = (points: Spot[], ring: number) =>
    ring === best.ring
      ? [...points.slice(0, best.after + 1), [mm(spot[0]), mm(spot[1])] satisfies Spot, ...points.slice(best.after + 1)]
      : points
  return item.type === 'line'
    ? { ...item, points: put(item.points, 0) }
    : { ...item, points: put(item.points, 0), holes: item.holes?.map((hole, k) => put(hole, k + 1)) }
}
/** Without one point. A shape keeps three and a line two; a hole with fewer than three goes. */
export function withoutPoint(item: SignItem, id: string): SignItem {
  if (item.type === 'line')
    return item.points.length > 2 ? { ...item, points: item.points.filter((_, i) => String(i) !== id) } : item
  if (item.type !== 'shape') return item
  if (!id.includes('.'))
    return item.points.length > 3 ? { ...item, points: item.points.filter((_, i) => String(i) !== id) } : item
  const holes = item.holes
    ?.map((hole, k) => hole.filter((_, i) => `${k}.${i}` !== id))
    .filter((hole) => hole.length >= 3)
  return { ...item, holes: holes?.length ? holes : undefined }
}
/** The same outline as points that can be pulled one by one. */
export function asShape(item: SignItem): SignItem {
  const [first, ...more] = patchesOf(item)
  if (!first || more.length) return item
  const clean = (ring: readonly Spot[]) => ring.map(([x, y]): Spot => [mm(x), mm(y)])
  return {
    type: 'shape',
    points: clean(first.outline),
    holes: first.holes?.map(clean),
    name: item.name,
    fill: item.fill,
    plate: item.plate,
  }
}

/** How far off the edge of a plate may be and still be the same plate, in metres. */
const SAME = 0.005
/**
 * A drawing that comes back from a file with its metal plates, which a file cannot say: those that lie where one lay before,
 * or else the lowest shape of a sign that had any.
 */
export function keptPlates(was: readonly SignItem[], now: readonly SignItem[]): SignItem[] {
  const plates = was.filter(({ plate }) => plate).map((item) => itemBounds(item))
  if (!plates.length) return [...now]
  const found = new Set(
    plates.map(({ l, r, low, high }) =>
      now.findIndex((item) => {
        const b = itemBounds(item)
        return [b.l - l, b.r - r, b.low - low, b.high - high].every((off) => Math.abs(off) < SAME)
      }),
    ),
  )
  found.delete(-1)
  if (!found.size) found.add(0)
  return now.map((item, i) => (found.has(i) ? { ...item, plate: true } : item))
}

export const itemNames: Record<ItemType, string> = {
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  shape: 'Shape',
  line: 'Line',
  text: 'Words',
  said: 'Words of its own place',
  print: 'Lines for words that cannot be read',
}
export const nameOf = (item: SignItem) =>
  item.type === 'text' ? `“${item.text}”` : (item.name ?? itemNames[item.type])
/** A new one in the middle of a sign, a fraction of its size. */
export function freshItem(type: ItemType, [x, y]: Spot, reach: number, fill: Colour): SignItem {
  const s = mm(Math.max(0.02, reach / 4))
  switch (type) {
    case 'rect':
      return { type, x: mm(x - s / 2), y: mm(y - s / 4), w: s, h: mm(s / 2), fill }
    case 'ellipse':
      return { type, x: mm(x), y: mm(y), rx: mm(s / 2), ry: mm(s / 2), fill }
    case 'shape':
      return {
        type,
        points: [
          [mm(x - s / 2), mm(y - s / 2)],
          [mm(x + s / 2), mm(y - s / 2)],
          [mm(x), mm(y + s / 2)],
        ],
        fill,
      }
    case 'line':
      return {
        type,
        points: [
          [mm(x - s / 2), mm(y)],
          [mm(x + s / 2), mm(y)],
        ],
        wide: mm(s / 10),
        fill,
      }
    case 'text':
      return { type, text: 'Words', x: mm(x), y: mm(y), size: mm(s / 3), align: 'middle', fill }
    case 'said':
      return { type, x: mm(x - s), y: mm(y), size: mm(s / 3), step: mm(s / 2), most: mm(s * 2), fill }
    case 'print':
      return { type, x: mm(x - s / 2), y: mm(y), w: s, step: mm(s / 5), rows: [1, 0.8, 0.9], fill }
  }
}
