import { describe, expect, it } from 'vitest'
import type { Vec3 } from '@/lib/photoMatching/surfaceProjection'
import { alongLines, bestShots, LOOK_SIDE, LOOK_WAYS, Patches, shownWell, wallArea, type Outlook } from './gaps'
import { kept, viewsOf } from './sight'

/** How far a square picture sees from the middle of a room: walls `half` metres away on all four sides. */
function room(half: number) {
  const far = new Float32Array(LOOK_SIDE * LOOK_SIDE)
  for (let j = 0; j < LOOK_SIDE; j++)
    for (let i = 0; i < LOOK_SIDE; i++) {
      const [u, v] = [((i + 0.5) / LOOK_SIDE) * 2 - 1, ((j + 0.5) / LOOK_SIDE) * 2 - 1]
      far[j * LOOK_SIDE + i] = half * Math.hypot(u, v, 1)
    }
  return far
}
const eye: Vec3 = [0, 764, 0]
function seen() {
  const patches = new Patches()
  const outlook: Outlook = { stand: { eye }, sees: [] }
  for (const way of LOOK_WAYS) patches.look(outlook, way, room(4))
  return { patches, outlook }
}

describe('where to photograph next', () => {
  it('stands along the halls, once where two meet', () => {
    const places = alongLines([
      [
        [0, 0],
        [10, 0],
      ],
      [
        [10, 0],
        [10, 5],
      ],
    ])
    expect(places).toHaveLength(7)
  })
  it('counts the walls of a room and not its floor', () => {
    const { patches, outlook } = seen()
    // Four walls 8 m long, up to 3.5 m.
    expect(wallArea(patches.all.length)).toBeGreaterThan(80)
    expect(wallArea(patches.all.length)).toBeLessThan(135)
    expect(outlook.sees.length).toBeLessThanOrEqual(patches.all.length)
    for (const { at } of patches.all) expect(Math.max(Math.abs(at[0]), Math.abs(at[2]))).toBeCloseTo(4, 1)
  })
  it('sends nobody where a photo shows it all, and looks at the wall that is missing', () => {
    const { outlook } = seen()
    expect(bestShots([outlook], new Set())).toEqual([])
    const north = new Set(outlook.sees.filter(({ bearing }) => Math.abs(bearing) < 20).map(({ patch }) => patch))
    const shots = bestShots([outlook], north)
    expect(shots).toHaveLength(1)
    expect(Math.min(shots[0].bearing, 360 - shots[0].bearing)).toBeLessThanOrEqual(15)
  })
  it('does not count a wall twice', () => {
    const { outlook } = seen()
    const all = new Set(outlook.sees.map(({ patch }) => patch))
    const adds = bestShots([outlook, outlook], all).reduce((sum, shot) => sum + shot.adds, 0)
    expect(adds).toBeLessThanOrEqual(wallArea(all.size))
  })
  it('has a wall shown from its own side only, and only from near enough', () => {
    const at = (north: number, bearing: number) =>
      viewsOf(
        {
          id: 'one',
          name: 'one.jpg',
          level: '1',
          check: 'good',
          width: 1350,
          height: 1800,
          camera: { lng: 0, lat: north, altitudeMeters: 764, bearing, pitch: 0, roll: 0, hfov: 57 },
        },
        ([lng, lat]) => [lng, -lat],
      )
    const patch = { at: [0, 764, -4] as Vec3, facing: [0, 0, -1] as Vec3 }
    const open = (view: { width: number; height: number }) => kept(new Float32Array(view.width * view.height).fill(100))
    expect(shownWell(patch, at(0, 0), open)).toBe(true)
    expect(shownWell(patch, at(8, 180), open)).toBe(false)
    expect(shownWell(patch, at(-60, 0), open)).toBe(false)
  })
})
