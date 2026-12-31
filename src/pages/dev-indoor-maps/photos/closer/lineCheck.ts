/**
 * What the lines of the model say when they are held against many photos at once: how well each photo's camera fits,
 * and the places of the model that lie off in most of the photos that see them. A photo whose lines are off everywhere
 * has a wrong camera; a place that is off in photos that fit elsewhere is wrong in the model. No DOM.
 */
import type { Lies, LinePoint } from '@/lib/photoMatching/lineFit'
import type { Vec3 } from '@/lib/photoMatching/surfaceProjection'

export type SeenLine = Pick<LinePoint, 'at' | 'layer'> & { lies: Lies }

/** Shares of the lines on an edge, in all and by layer, each with how many points it is out of. */
export interface ViewFit {
  share: number
  points: number
  layers: Record<string, { share: number; points: number }>
}
export function viewFit(seen: readonly SeenLine[]): ViewFit {
  const share = (list: readonly SeenLine[]) =>
    list.filter(({ lies }) => lies === 'on').length / Math.max(1, list.length)
  const layers = new Map<string, SeenLine[]>()
  for (const one of seen) {
    const list = layers.get(one.layer)
    if (list) list.push(one)
    else layers.set(one.layer, [one])
  }
  return {
    share: share(seen),
    points: seen.length,
    layers: Object.fromEntries(
      [...layers].map(([layer, list]) => [layer, { share: share(list), points: list.length }]),
    ),
  }
}

/** Metres to the side of a box of the model that lines are gathered in. */
const BOX = 0.75
/** Points of a line that one photo has to have in a box to have a say on it. */
const SAYS = 4
/** Shares of a box's points on an edge over which a photo has it, and up to which it does not. */
const HAS = 0.5
const LACKS = 0.15

export interface OffPlace {
  layer: string
  /** Its middle, and metres from end to end. */
  at: Vec3
  size: number
  /** Photos that see it, and those that have nothing there, best fitting first. */
  seen: string[]
  off: string[]
}
interface Box {
  layer: string
  key: Vec3
  sum: [number, number, number, number]
  has: Map<string, boolean>
}
/** What a part of the photos said, to be put together with the rest. Lists only: a Map does not leave the page whole. */
export interface Votes {
  boxes: (Omit<Box, 'has'> & { has: [photo: string, one: boolean][] })[]
  fits: [photo: string, share: number][]
}

const nameOf = (layer: string, key: Vec3) => `${layer} ${key.join(' ')}`

export function linePlaces() {
  const boxes = new Map<string, Box>()
  const fits = new Map<string, number>()
  return {
    /** What one photo sees. `share` is how well it fits in all. */
    add(photo: string, share: number, seen: readonly SeenLine[]) {
      fits.set(photo, share)
      const mine = new Map<string, { box: Box; on: number; all: number }>()
      for (const { at, layer, lies } of seen) {
        const key: Vec3 = [Math.floor(at[0] / BOX), Math.floor(at[1] / BOX), Math.floor(at[2] / BOX)]
        const name = nameOf(layer, key)
        let one = mine.get(name)
        if (!one) {
          const box: Box = boxes.get(name) ?? { layer, key, sum: [0, 0, 0, 0], has: new Map() }
          boxes.set(name, box)
          mine.set(name, (one = { box, on: 0, all: 0 }))
        }
        one.all++
        if (lies === 'on') one.on++
        const { sum } = one.box
        for (let i = 0; i < 3; i++) sum[i] += at[i]
        sum[3]++
      }
      for (const { box, on, all } of mine.values())
        if (all >= SAYS && (on / all >= HAS || on / all <= LACKS)) box.has.set(photo, on / all >= HAS)
    },
    votes: (): Votes => ({ boxes: [...boxes.values()].map((box) => ({ ...box, has: [...box.has] })), fits: [...fits] }),
    /** Adds what other photos said. */
    join(votes: Votes) {
      for (const [photo, share] of votes.fits) fits.set(photo, share)
      for (const { layer, key, sum, has } of votes.boxes) {
        const name = nameOf(layer, key)
        const box: Box = boxes.get(name) ?? { layer, key, sum: [0, 0, 0, 0], has: new Map() }
        boxes.set(name, box)
        for (let i = 0; i < 4; i++) box.sum[i] += sum[i]
        for (const [photo, one] of has) box.has.set(photo, one)
      }
    },
    /**
     * The places that at least `photos` have a say on and at least `most` of them have nothing at, those next to each
     * other taken together, the largest first. Things that stand in the way hide an edge from some, never from most.
     */
    off({ photos = 4, most = 0.8 } = {}): OffPlace[] {
      const left = new Map(
        [...boxes].filter(([, { has }]) => {
          const lacks = [...has.values()].filter((one) => !one).length
          return has.size >= photos && lacks / has.size >= most
        }),
      )
      const found: OffPlace[] = []
      for (const [name, first] of left) {
        left.delete(name)
        const group = [first]
        for (const { layer, key } of group)
          for (let x = -1; x <= 1; x++)
            for (let y = -1; y <= 1; y++)
              for (let z = -1; z <= 1; z++) {
                const beside = `${layer} ${key[0] + x} ${key[1] + y} ${key[2] + z}`
                const box = left.get(beside)
                if (!box) continue
                left.delete(beside)
                group.push(box)
              }
        const total = group.reduce((sum, box) => sum + box.sum[3], 0)
        const mean = (i: 0 | 1 | 2) => group.reduce((sum, box) => sum + box.sum[i], 0) / total
        const span = (i: 0 | 1 | 2) => {
          const all = group.map(({ key }) => key[i])
          return BOX * (1 + Math.max(...all) - Math.min(...all))
        }
        const list = (which: (has: boolean) => boolean) =>
          [...new Set(group.flatMap(({ has }) => [...has].filter(([, one]) => which(one)).map(([id]) => id)))].sort(
            (a, b) => fits.get(b)! - fits.get(a)!,
          )
        found.push({
          layer: first.layer,
          at: [mean(0), mean(1), mean(2)],
          size: Math.hypot(span(0), span(1), span(2)),
          seen: list(() => true),
          off: list((has) => !has),
        })
      }
      return found.sort((a, b) => b.size * b.off.length - a.size * a.off.length)
    },
  }
}
