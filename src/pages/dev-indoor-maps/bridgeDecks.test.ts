import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { groundDistance } from '../dev-georeference/transforms'
import { bridges, overBridges } from './bridgeDecks'
import grid from './campus-ground.json'
import { groundReader, STEEPEST_WALKED, walkProfile } from './campusGround'
import { createWalking } from './walking'

const read = (name: string) => readFileSync(new URL(name, import.meta.url))
const json = (name: string) => JSON.parse(read(name).toString())
const ground = groundReader(grid, new Uint8Array(read('./campus-ground.bin')))
const heights = overBridges(ground)
const middle = ({ from, to }: (typeof bridges)[number]) => [0, 1].map((axis) => (from[axis] + to[axis]) / 2)

describe('walking over a footbridge', () => {
  it('reads the deck on a bridge and the ground beside it', () => {
    const long = bridges.find(({ id }) => id === 'barber-bridge')!
    const banks = (ground(long.from)! + ground(long.to)!) / 2
    expect(heights(middle(long))! - banks).toBeCloseTo(long.rise, 2)
    // The hollow it spans.
    expect(banks - ground(middle(long))!).toBeGreaterThan(1.5)
    const beside = [middle(long)[0] + 3 / 65_600, middle(long)[1]]
    expect(heights(beside)).toBe(ground(beside))
    for (const { from, to } of bridges) for (const end of [from, to]) expect(heights(end)).toBeCloseTo(ground(end)!, 6)
  })

  it('does not take a route over the long bridge down into the hollow', () => {
    const { walkBetween, point } = createWalking(json('./trails.json'), json('./campus-paths.json'))
    const at = (id: string) => ({ id, node: id, name: id, coordinate: point(id) })
    const route = walkBetween(at('n8226'), at('n8227'))!.coordinates
    const bare = walkProfile(route, ground)
    const over = walkProfile(route, heights)
    expect(over.metres).toBeCloseTo(
      route.slice(1).reduce((sum, p, i) => sum + groundDistance(route[i], p), 0),
      6,
    )
    expect(Math.abs(bare.steepest!.grade!)).toBeGreaterThan(STEEPEST_WALKED)
    expect(Math.abs(over.steepest!.grade!)).toBeLessThan(STEEPEST_WALKED)
    expect(over.climb + over.descent).toBeLessThan(bare.climb + bare.descent)
  })
})
