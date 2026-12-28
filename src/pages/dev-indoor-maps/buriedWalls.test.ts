import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import grid from './campus-ground.json'
import { groundReader } from './campusGround'
import { buriedWalls, hideWalls, plainShell } from './exteriorShell'
import { venueFrame } from './mapFloors'

const file = (name: string) => new Uint8Array(readFileSync(new URL(name, import.meta.url)))

// This also writes the list. After changing the exterior or the ground, run it with -u.
it('hides the walls that the survey puts underground', async () => {
  const read = groundReader(grid, file('campus-ground.bin'))
  const frame = venueFrame('main', fitCampus(original))
  const drawing = decodeOpenIndoorDrawing(gunzipSync(file('campus-exterior.bin')))
  const walls = JSON.parse(new TextDecoder().decode(file('exterior-walls.json')))
  const buried = buriedWalls(plainShell(drawing, walls), (x, z) => {
    const height = read(frame.at(x, z))
    return height === null ? null : height - grid.floor1
  })
  await expect(JSON.stringify(buried) + '\n').toMatchFileSnapshot('./buried-walls.json')
})

it('keeps a wall that shows on either side, or that nobody measured', () => {
  const wall = (z: number) => [0, 0, z, 10, 0, z, 0, 4.4, z, 10, 4.4, z]
  const shell = {
    positions: new Float32Array([...wall(0), ...wall(100), ...wall(200)]),
    colors: new Uint8Array(36),
    indices: new Uint32Array([0, 4, 8].flatMap((n) => [n, n + 2, n + 1, n + 1, n + 2, n + 3])),
    common: 18,
    solidEnd: 18,
  } as Parameters<typeof plainShell>[0]
  // A bank to the top of the first, the second open on one side, and a hole at the third.
  const ground = (_: number, z: number) => (z > 150 ? null : z > 100 ? 0 : 5)
  expect(buriedWalls(shell, ground)).toEqual([0, 1])
  const hidden = hideWalls(shell, [2, 3])
  expect([hidden.common, hidden.hidden, hidden.indices[0], hidden.indices[6]]).toEqual([18, 6, 4, 0])
})
