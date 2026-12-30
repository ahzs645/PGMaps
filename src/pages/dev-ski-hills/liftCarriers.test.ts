import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { carrierFeatures, clockSpeed, runningLifts } from './liftCarriers'
import type { SkiHill, SkiLift } from './skiHill'
import { hillOnPicture, type TrailMap } from './trailMap'

const data = 'src/pages/dev-ski-hills/data/'
const read = <T>(file: string) => JSON.parse(readFileSync(data + file, 'utf8')) as T
const revelstoke = read<SkiHill>('revelstoke.json')

/** Due north, a kilometre long, on a page of `scale` pixels to a degree. */
const lift = (over: Partial<SkiLift> = {}): SkiLift => ({
  id: 'a',
  name: null,
  kind: 'chair',
  seats: 4,
  line: [
    [0, 0, 100],
    [0, 0.002, 200],
    [0, 0.009, 400],
  ],
  lengthM: 1000,
  topM: 400,
  bottomM: 100,
  runs: [],
  ...over,
})
const page = (scale: number) => (place: readonly number[]) => ({ x: place[0] * scale, y: -place[1] * scale })

describe('the chairs and cabins on the map', () => {
  it('runs each lift as the ride does, from its own facts, and leaves a carpet still', () => {
    const running = runningLifts(revelstoke.lifts, false)
    expect(running.map(({ id }) => id)).toEqual(
      revelstoke.lifts.filter(({ kind }) => kind !== 'carpet').map(({ id }) => id),
    )
    const gondola = running.find(({ id }) => id === 'lift-revelation-gondola-upper')!
    expect(gondola.image).toBe('ski-carrier-cabin')
    // 2800 people an hour, eight to a cabin: one every 10 seconds or so.
    expect(gondola.run.interval).toBeGreaterThan(10)
    expect(gondola.run.interval).toBeLessThan(10.6)
  })

  it('goes up on the right and down on the left, and stays on the line', () => {
    const [running] = runningLifts([lift()], false)
    const project = page(200_000)
    const now = carrierFeatures([running], 10, project).features
    const then = carrierFeatures([running], 11, project).features
    let [up, down] = [0, 0]
    now.forEach(({ geometry, properties }, i) => {
      const [x, y] = geometry.coordinates
      expect(x).toBe(0)
      expect(y >= 0 && y <= 0.009).toBe(true)
      const climbed = then[i].geometry.coordinates[1] - y
      // Not one going round a wheel, which changes sides.
      if (y < 0.0005 || y > 0.0085) return
      if (climbed > 0) up++
      else down++
      expect(Math.sign(properties!.offset[0])).toBe(Math.sign(climbed))
    })
    expect([up > 5, down > 5]).toEqual([true, true])
  })

  it('leaves a lift’s name clear', () => {
    const project = page(200_000)
    const near = (name: string | null) =>
      carrierFeatures(
        runningLifts(
          [
            lift({
              name,
              line: [
                [0, 0, 100],
                [0, 0.009, 400],
              ],
            }),
          ],
          false,
        ),
        0,
        project,
      ).features.filter(({ geometry }) => Math.abs(geometry.coordinates[1] - 0.0045) * 200_000 < 30)
    expect(near(null).length).toBeGreaterThan(0)
    expect(near('The Stoke')).toEqual([])
  })

  it('draws fewer from far off, none on a lift too small to see, and runs the clock faster', () => {
    const running = runningLifts([lift()], false)
    const count = (scale: number) => carrierFeatures(running, 0, page(scale)).features.length
    expect(count(200_000)).toBe(running[0].run.carriers)
    expect(count(20_000)).toBeLessThan(running[0].run.carriers)
    expect(count(20_000)).toBeGreaterThan(4)
    expect(count(2_000)).toBe(0)
    expect(clockSpeed(running, page(200_000))).toBe(1)
    expect(clockSpeed(running, page(20_000))).toBe(8)
  })

  it('takes the trail map’s points as even steps along the ground', () => {
    const [running] = runningLifts([lift()], true)
    expect(running.at).toEqual([0, 0.5, 1])
    const map = read<TrailMap>('revelstoke-trail-map.json')
    for (const picture of map.pictures) {
      const shown = hillOnPicture(revelstoke, picture)
      expect(carrierFeatures(runningLifts(shown.lifts, true), 5, page(30_000)).features.length).toBeGreaterThan(20)
    }
  })
})
