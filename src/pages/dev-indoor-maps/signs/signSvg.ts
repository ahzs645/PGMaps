/** A sign design as flat vectors, as the Signs page draws it. No DOM. */
import { designBounds, layersOf, type Colour, type Patch, type SignDesign, type Spot } from './signArt'

/** How far the ground is drawn under a sign that stands in it, in metres. */
const FOOT = -0.12
export interface DrawnPart {
  /** An outline for a `path`, in millimetres, down the page. */
  d: string
  fill: Colour
  /** Which shape or which board it is of the design. What neither is, is its frame and its post. */
  item?: number
  block?: number
}
export interface Drawing {
  /** Left, top, width and height in millimetres. */
  box: [number, number, number, number]
  parts: DrawnPart[]
}
const mm = (metres: number) => String(Math.round(metres * 10000) / 10)
/** The place of a sign's spot on the drawing. */
export const onSheet = ([right, up]: Spot): [number, number] => [right * 1000, -up * 1000]
export const ring = (spots: readonly Spot[]) => 'M' + spots.map(([x, y]) => `${mm(x)} ${mm(-y)}`).join('L') + 'Z'
/** Each patch turns the same way, so that two strips of a letter never cut a hole where they meet. */
function outlineOf(patches: readonly Patch[]) {
  const way = (spots: readonly Spot[]) =>
    spots.reduce(
      (sum, [x, y], i) => sum + x * spots[(i + 1) % spots.length][1] - y * spots[(i + 1) % spots.length][0],
      0,
    )
  const run = (spots: readonly Spot[], left: boolean) => (way(spots) > 0 === left ? spots : [...spots].reverse())
  return patches
    .map(({ outline, holes = [] }) => ring(run(outline, true)) + holes.map((hole) => ring(run(hole, false))).join(''))
    .join('')
}
const rect = (x: number, w: number, low: number, high: number): Spot[] => [
  [x - w / 2, low],
  [x + w / 2, low],
  [x + w / 2, high],
  [x - w / 2, high],
]
const circle = (y: number, reach: number): Spot[] =>
  Array.from({ length: 32 }, (_, i) => [reach * Math.cos((i * Math.PI) / 16), y + reach * Math.sin((i * Math.PI) / 16)])
/** The front of the frames that `signPieces.ts` builds. */
const frameFronts: Record<NonNullable<SignDesign['frame']>, [Colour, Spot[]][]> = {
  pillar: [
    ['#be4e2a', rect(0, 0.3, 0.22, 1.12)],
    ['#f0f2ee', rect(0, 0.3, 1.12, 1.45)],
  ],
  round: [['#c4d6c4', circle(1.705, 0.285)]],
  society: [['#1c1e20', rect(0, 2.84, 1.75, 1.8)]],
  gabled: [
    [
      '#803a2c',
      [
        [-1.2, 1.55],
        [1.2, 1.55],
        [0, 2.2],
      ],
    ],
    [
      '#184a38',
      [
        [-1.32, 1.485],
        [0, 2.2],
        [1.32, 1.485],
        [1.32, 1.565],
        [0, 2.28],
        [-1.32, 1.565],
      ],
    ],
  ],
  stand: [
    ['#3a3e40', rect(0, 0.6, 0.12, 1.3)],
    ['#8e9496', rect(0, 0.48, 1.075, 1.275)],
  ],
}
/** From behind to the front: boards and posts, the frame, and what is painted on it. */
export function drawingOf(design: SignDesign, says?: readonly string[]): Drawing {
  const parts: DrawnPart[] = []
  const layers = layersOf(design, says)
  if (design.post !== undefined) {
    const top = Math.max(...layers.filter(({ item }) => item.plate).map(({ bounds }) => bounds.high), 1)
    parts.push({ d: ring(rect(0, 0.07, FOOT, top - 0.04)), fill: '#8e9496' })
  }
  design.blocks?.forEach(({ x = 0, w, low = FOOT, high, fill }, block) =>
    parts.push({ d: ring(rect(x, w, low, high)), fill, block }),
  )
  if (design.frame) for (const [fill, spots] of frameFronts[design.frame]) parts.push({ d: ring(spots), fill })
  layers.forEach(({ item, patches }, i) => {
    if (patches.length) parts.push({ d: outlineOf(patches), fill: item.fill, item: i })
  })
  let { l, low, r, high } = designBounds(design, says, FOOT)
  if (design.frame)
    for (const [x, y] of frameFronts[design.frame].flatMap(([, spots]) => spots)) {
      l = Math.min(l, x)
      r = Math.max(r, x)
      low = Math.min(low, y)
      high = Math.max(high, y)
    }
  return { box: [l * 1000, -high * 1000, (r - l) * 1000, (high - low) * 1000], parts }
}

/** The box round what is painted alone, where there is anything: a small plate on a tall post reads better without it. */
export function faceBox(design: SignDesign, says?: readonly string[]): Drawing['box'] {
  const { l, low, r, high } = designBounds({ ...design, blocks: undefined, post: undefined }, says)
  const room = Math.max(r - l, high - low) * 0.04
  return [l - room, -high - room, r - l + 2 * room, high - low + 2 * room].map((v) => v * 1000) as Drawing['box']
}
