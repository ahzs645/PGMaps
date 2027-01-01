/**
 * A sign on a building or in a hall: its design laid on a wall as flat faces, in the axes of whatever has it. There every
 * face is of a material, so each colour of the design is painted with the closest of the part's own `paints`. No DOM.
 */
import { layersOf, nearestPaint, trianglesOf, type Colour, type Spot } from './signArt'
import { designOf } from './signDesigns'

type Point = [number, number, number]
/** What a part of a building or a hall says of its sign. */
export interface SignPart<T> {
  /** In `sign-designs.json`. */
  design: string
  /** Where the sign's own middle and foot are: along, across and up. Not `at`, where a part is drawn again. */
  spot: number[]
  /** The way that somebody reading it has on their right: along and across. */
  right: number[]
  /** The materials it is painted with, by the colour that the design has for each. */
  paints: Record<string, T>
}
/** From one coat of paint to the next, in metres: closer, the two flicker into each other far out. */
const COAT = 0.012

/**
 * `front` is 1 where across is to the left of along, seen from above, and -1 where it is to the right. A design with a
 * `thick` stands that far off its wall, with an edge round each of its plates.
 */
export function signFaces<T>({ design: id, spot: at, right, paints }: SignPart<T>, front: 1 | -1) {
  const design = designOf(id)
  if (!design) throw Error(`There is no sign design "${id}".`)
  const long = Math.hypot(right[0], right[1])
  const [a, b] = [right[0] / long, right[1] / long]
  const thick = design.thick ?? 0
  const choice = Object.entries(paints) as [Colour, T][]
  const stand = ([r, up]: Spot, out: number): Point => [
    at[0] + r * a + out * front * b,
    at[1] + r * b - out * front * a,
    at[2] + up,
  ]
  return layersOf(design).flatMap(({ item, patches, coat }) => {
    const paint = nearestPaint(item.fill, choice)
    const spots = trianglesOf(patches).map((spot) => stand(spot, thick + coat * COAT))
    const faces: { corners: Point[]; paint: T }[] = []
    for (let i = 0; i < spots.length; i += 3) faces.push({ corners: spots.slice(i, i + 3), paint })
    if (thick && item.plate)
      for (const { outline } of patches)
        outline.forEach((spot, i) => {
          const next = outline[(i + 1) % outline.length]
          faces.push({ corners: [stand(spot, 0), stand(next, 0), stand(next, thick), stand(spot, thick)], paint })
        })
    return faces
  })
}
