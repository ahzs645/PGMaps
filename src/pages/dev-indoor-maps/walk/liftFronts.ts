/**
 * The doors of the lifts for the first-person view. The floors draw a lift as a gap in the wall from the floor to the
 * ceiling. The lift by stair 07-236 has two white leaves in a white frame on each of its floors (seen in three photos). The look of the others is assumed from it. No DOM, no map.
 */
import type { Opening } from '../doorOpenings'
import { liftCars, type LiftCar } from '../liftCars'
import type { Storey } from '../mapFloors'
import { HEAD, boxes, standing } from './doorLeaves'
import type { Collector } from './indoorFaces'

/** How wide the frame is on the wall, and how far it stands out. */
const [FRAME, OUT] = [0.06, 0.02]

type Front = LiftCar & Required<Pick<LiftCar, 'door' | 'gap' | 'wall'>>
const isFront = (row: LiftCar): row is Front => !!(row.door && row.gap && row.wall)

/** The lifts of a floor, each with its doorway along the middle of a wall that is 0.18 m thick. */
export const liftFronts = (floor: Storey) =>
  liftCars.flatMap((row) => {
    if (!row.floors.includes(floor) || !isFront(row)) return []
    const at = standing(row.door, row.out, 0)
    const end = (side: number) => {
      const [x, , z] = at([row.wall - 0.09, (side * row.gap) / 2, 0])
      return [x, z] as const
    }
    const line: Opening = [[...end(-1)], [...end(1)]]
    return [{ row, line }]
  })

/** Its leaves and its frame. */
export function addLiftFront(faces: Collector, { row }: ReturnType<typeof liftFronts>[number], floor: number) {
  const box = boxes(faces, standing(row.door, row.out, floor))
  const half = row.gap / 2
  const seam = 0.004
  box('doors', 'white-steel', [0.02, 0.05], [-half, -seam], [0.01, HEAD])
  box('doors', 'white-steel', [0.02, 0.05], [seam, half], [0.01, HEAD])
  box('doors', 'black-steel', [0.025, 0.03], [-seam, seam], [0.01, HEAD])
  const deep = [0.02, row.wall + OUT]
  box('halls', 'white-steel', deep, [-half - FRAME, 0.01 - half], [0, HEAD + FRAME])
  box('halls', 'white-steel', deep, [half - 0.01, half + FRAME], [0, HEAD + FRAME])
  box('halls', 'white-steel', deep, [-half, half], [HEAD - 0.01, HEAD + FRAME])
}
