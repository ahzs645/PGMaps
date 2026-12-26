import { expect, it } from 'vitest'
import campusPaths from './campus-paths.json'
import raw from './campus-marks.json'
import approaches from './approaches.json'
import { flags, readMarks, type CampusMark, type Flag } from './campusMarks'
import { groundSince, notStanding } from './campusHistoryGround'
import { isPole, POLE_HEIGHT, poleThing } from './flagPieces'
import { lights, standingPieces } from './outdoorPieces'
import { pieceVertices, type Piece, type RGB, type Vector } from './solids'
import { groundBeside, likelyGround } from './standingGround'
import trails from './trails.json'
import { createWalking } from './walking'

const poles = readMarks(raw).filter(isPole)
const { x_m_per_degree: mx, y_m_per_degree: my } = trails.projection
const metres = (at: readonly number[], [lng, lat]: readonly number[]) => [(at[0] - lng) * mx, (at[1] - lat) * my]
/** Every point of a flagpole, in metres from the middle of its foot. */
function drawn(mark: CampusMark, buried = 0) {
  const points: [Vector, RGB][] = []
  const add: Piece = (x, y, up, colour) => points.push([[x, y, up], colour])
  poleThing(mark).draw(() => add, [0], buried)
  return points
}

it('stands four flagpoles in a row by the bus loop and one by Lot A', () => {
  expect(poles.map(({ id }) => id)).toEqual([...[1, 2, 3, 4].map((n) => 'flagpole-loop-' + n), 'flagpole-lot-a'])
  for (let i = 1; i < 4; i++) {
    const apart = Math.hypot(...metres(poles[i].at, poles[i - 1].at))
    expect(apart).toBeGreaterThan(4.6)
    expect(apart).toBeLessThan(5.2)
  }
  // None is a lamp post that is on the map already.
  for (const { id, at } of poles)
    for (const light of lights) expect(Math.hypot(...metres(light.at, at)), id).toBeGreaterThan(1.5)
})

it('stands a pole on the ground, and on below ground that slopes', () => {
  for (const mark of poles) {
    const ups = drawn(mark).map(([[, , up]]) => up)
    expect(ups.every(Number.isFinite)).toBe(true)
    expect(ups.length % 3).toBe(0)
    expect(Math.min(...ups)).toBe(0)
    expect(Math.max(...ups)).toBeCloseTo(POLE_HEIGHT)
    expect(Math.min(...drawn(mark, 0.6).map(([[, , up]]) => up))).toBeCloseTo(-0.6)
  }
})

it('flies plain cloth, or red, white and red for Canada, well over the ground', () => {
  const bare = drawn({ ...poles[0], flag: undefined })
  expect(Math.max(...bare.map(([[x]]) => x))).toBeLessThan(0.31)
  for (const flag of Object.keys(flags) as Flag[]) {
    const cloth = drawn({ ...poles[0], flag }).slice(bare.length)
    expect(Math.min(...cloth.map(([[, , up]]) => up)), flag).toBeGreaterThan(8.5)
    expect(new Set(cloth.map(([, colour]) => colour.join())).size, flag).toBe(flag === 'canada' ? 2 : 1)
  }
  expect(poles.filter(({ flag }) => flag === 'canada').map(({ id }) => id)).toEqual(['flagpole-loop-1'])
})

it('has the same flag in the dark, and turns only the base round', () => {
  const frame = { locate: () => [0, 0, 0] as [number, number, number], metre: 1 }
  const colours = (dark: boolean) => {
    const all = pieceVertices(frame, dark, (start) => poleThing(poles[0]).draw(start, [0], 0))
    return Array.from({ length: all.length / 6 }, (_, i) => [...all.slice(i * 6, i * 6 + 6)])
  }
  const [light, dark] = [colours(false), colours(true)]
  for (const [i, own] of light.entries()) {
    if (own[2] > 0.11) expect(dark[i]).toEqual(own)
    else if (own[2] === 0) expect(dark[i]).not.toEqual(own)
  }
})

it('does not follow ground that is read far off while the map loads', () => {
  for (const { id, at } of poles) {
    const beside = groundBeside(at)!
    // The survey's own ground at each.
    expect(Math.abs(beside - (id === 'flagpole-lot-a' ? 759.4 : 764.1)), id).toBeLessThan(1.5)
    expect(likelyGround(undefined, beside)).toBe(beside)
    expect(likelyGround(beside - 18, beside)).toBe(beside)
    expect(likelyGround(beside + 0.4, beside)).toBe(beside + 0.4)
  }
  expect(groundBeside([-122.83, 53.88])).toBeUndefined()
  expect(likelyGround(700, undefined)).toBe(700)
})

it('keeps every walking path clear of them', () => {
  const read = [trails, campusPaths, approaches] as unknown as Parameters<typeof createWalking>
  const { walks, point, drawnSection } = createWalking(...read)
  expect(walks.edges.length).toBeGreaterThan(300)
  for (const { id, at } of poles) {
    const away = walks.edges.flatMap((edge) => {
      const line = (drawnSection(edge.id, 0, 1) ?? [point(edge.from), point(edge.to)]).map((p) => metres(p, at))
      return line.slice(1).map(([bx, by], i) => {
        const [ax, ay] = line[i]
        const [dx, dy] = [bx - ax, by - ay]
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)))
        return Math.hypot(ax + dx * t, ay + dy * t)
      })
    })
    expect(Math.min(...away), id).toBeGreaterThan(0.4)
  }
})

it('dates each as the lights are dated, from the ground beside it', () => {
  for (const { id, at } of poles) {
    const [lamp] = [...lights].sort((a, b) => Math.hypot(...metres(a.at, at)) - Math.hypot(...metres(b.at, at)))
    // The path beside Lot A's pole is newer than the Ring Road beside its lamp.
    expect(groundSince(at), id).toBe(id === 'flagpole-lot-a' ? 1997 : groundSince(lamp.at))
  }
  const [{ id, at }] = standingPieces
  expect(notStanding(groundSince(at))).not.toContain(id)
  expect(notStanding(groundSince(at) - 1)).toContain(id)
})
