import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { visitorDirectory } from '../../../scripts/indoor-maps/directory/rooms.mjs'
import { fitCampus, original } from './alignment'
import ground from './campus-ground.json'
import { plainShell, wallsUnder } from './exteriorShell'
import { mainFloorScene, RAISED_FLOOR, venueFrame } from './mapFloors'
import { readDetails } from './roomAreas'
import storeys from './wall-storeys.json'

const read = (name: string) => readFileSync(new URL(name, import.meta.url))

/** Run with `--update` after changing the exterior or Floor 1. */
it('lists the outside walls under the part of Floor 1 that stands higher', async () => {
  const [[, tile]] = Object.entries(
    unzipSync(read('../../../scripts/indoor-maps/visitor.zip'), {
      filter: ({ name }) => /^assets\/1-.*\.bin$/.test(name),
    }),
  )
  const details = readDetails(read('./floor-details-1.bin'), createHash('sha256').update(tile).digest('hex'), [])
  const metres = {
    ...venueFrame('main', fitCampus(original)),
    metre: 1,
    write(out: Float32Array | number[], at: number, x: number, z: number, height: number) {
      out[at] = x
      out[at + 1] = z
      out[at + 2] = height - ground.floor1
    },
  }
  const floor = mainFloorScene(
    '1',
    { ...decodeOpenIndoorDrawing(gunzipSync(tile)), details },
    (await visitorDirectory()).directory,
    metres,
    false,
  )
  const sides: number[][] = []
  for (let i = 0; i < floor.common; i += 3) {
    const corners = [...floor.indices.subarray(i, i + 3)].map((k) => floor.positions.subarray(3 * k, 3 * k + 3))
    const ends = [...new Map(corners.map(([x, z]) => [`${x},${z}`, [x, z]])).values()]
    const heights = corners.map(([, , y]) => y)
    // What ends at the raised floor hangs from it: the side of a stairwell, or of a step down. It is no wall of a lower floor.
    const hangs = Math.abs(Math.max(...heights) - RAISED_FLOOR) < 0.02
    if (ends.length === 2 && !hangs && Math.max(...heights) - Math.min(...heights) > 0.3)
      sides.push([...ends[0], ...ends[1], Math.min(...heights)])
  }
  const shell = plainShell(
    decodeOpenIndoorDrawing(gunzipSync(read('./campus-exterior.bin'))),
    JSON.parse(read('./exterior-walls.json').toString()),
  )
  const walls = wallsUnder(shell, sides, 0, RAISED_FLOOR)
  await expect(JSON.stringify(walls) + '\n').toMatchFileSnapshot('./raised-walls.json')

  const total = (list: number[][]) =>
    list.reduce((sum, [ax, az, bx, bz]) => sum + Math.hypot(bx - ax, bz - az), 0) / 1e3
  const beside = (code: string) => {
    const ring = storeys.find(({ building }) => building === code)!.ring
    const [xs, zs] = [0, 1].map((k) => ring.map((point) => point[k] * 1e3))
    return total(
      walls.filter(
        ([x, z]) =>
          x >= Math.min(...xs) - 500 &&
          x <= Math.max(...xs) + 500 &&
          z >= Math.min(...zs) - 500 &&
          z <= Math.max(...zs) + 500,
      ),
    )
  }
  expect(beside('10')).toBeGreaterThan(150)
  expect(beside('08')).toBeGreaterThan(100)
  expect(beside('03')).toBe(0)
  expect(beside('05')).toBe(0)
}, 60_000)
