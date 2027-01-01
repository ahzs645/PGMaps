/**
 * British Columbia's road signs as designs for the campus. SignForge (`vendor/signforge`) has the ministry's catalogue as
 * drawings in millimetres; here one becomes shapes that the map and the walk can build and the Signs page can change.
 * Needs a browser. The catalogue's own index is large, so only `state/roadSigns.ts` loads it.
 */
import type { SignRecord } from 'signforge/bc'
import { boundsOf, itemBounds, type Bounds, type SignDesign, type SignItem, type Spot } from './signArt'
import { movedItem } from './signEdit'
import { readSvgShapes } from './svgShapes'

/** What a road sign on campus has under its plate, in metres, and how far its plate stands off the middle of its post. */
const [FOOT, POST] = [2, 0.1]

export interface RoadSignAsk {
  record: SignRecord
  /** What its fields say. An empty one shows the catalogue's example. */
  values?: Record<string, string>
  /** Millimetres across, for one that is made in several sizes. */
  wide?: number
}
/** How much closer to the edge than the next shape a cutting line is, as a share of the width. */
const CUT = 0.008
/** Whether `inner` leaves no more of `outer` than a cutting line round it. */
const fills = (inner: Bounds, outer: Bounds) => {
  const most = CUT * (outer.r - outer.l)
  return [inner.l - outer.l, outer.r - inner.r, inner.low - outer.low, outer.high - inner.high].every((v) => v <= most)
}
/** The catalogue's pictures have a hairline round them, which is where a sign is cut and not on it. */
const withoutCut = (items: readonly SignItem[]) =>
  items.filter((item, i) => {
    const own = itemBounds(item)
    if (item.type === 'shape' && item.holes?.some((hole) => fills(boundsOf(hole), own))) return false
    const next = items[i + 1]
    return !(i < 2 && next?.type === 'shape' && !next.holes && next.fill !== item.fill && fills(itemBounds(next), own))
  })

/** The catalogue's drawing as shapes, its plate first. `foot` is how high its lower edge is. Loads the artwork once. */
export async function roadSignItems({ record, values = {}, wide }: RoadSignAsk, foot = FOOT): Promise<SignItem[]> {
  await record.load?.()
  const across = wide ?? record.size(values).width
  const items = withoutCut(readSvgShapes(record.draw(values), [0, 0], { across, flat: Math.max(0.3, across / 700) }))
  const spots = items.flatMap((item): Spot[] => {
    const { l, low, r, high } = itemBounds(item)
    return [
      [l, low],
      [r, high],
    ]
  })
  const all = boundsOf(spots)
  return items.map((item, i) => ({
    ...movedItem(item, -(all.l + all.r) / 2, foot - all.low),
    // What everything else is painted on is the metal.
    ...(!i && { name: 'Plate', plate: true as const }),
  }))
}
/** A design of its own for it, on a post. The caller sees to its id. */
export async function roadSignDesign(ask: RoadSignAsk): Promise<Omit<SignDesign, 'id'>> {
  const items = await roadSignItems(ask)
  return { name: ask.record.name, group: 'road', from: ask.record.number, post: POST, items }
}
