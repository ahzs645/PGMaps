import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { groundMetres, type GroundPoint } from '@/lib/geo/terrainFraming'
import { SKIER_IMAGES, skiedRuns, skierFeatures, skiersSpeed } from './mapSkiers'
import type { RunReport } from './runReport'
import type { SkiHill } from './skiHill'
import { hillOnPicture, type TrailMap } from './trailMap'

const data = 'src/pages/dev-ski-hills/data/'
const read = <T>(file: string) => JSON.parse(readFileSync(data + file, 'utf8')) as T
const hart = read<SkiHill>('hart.json')
const otway = read<SkiHill>('otway.json')
/** A page of `scale` pixels to a degree, as wide on the ground as it is high. */
const page = (scale: number) => (place: readonly number[]) => ({ x: place[0] * scale * 0.59, y: -place[1] * scale })
const near = page(400_000)

describe('the skiers on the map', () => {
  const runs = skiedRuns(hart, null, false)

  it('go down the hill, whichever way a run was mapped', () => {
    const turned = {
      ...hart,
      runs: hart.runs.map((run) => ({
        ...run,
        parts: run.parts.map((part) => ({ ...part, line: [...part.line].reverse() })),
      })),
    }
    for (const hill of [hart, turned]) {
      const skied = skiedRuns(hill, null, false)
      expect(skied.length).toBeGreaterThan(5)
      for (const { line } of skied) expect(line[0][2]).toBeGreaterThanOrEqual(line[line.length - 1][2])
    }
    // Across country a trail has its own direction and no downhill.
    const trails = skiedRuns(otway, null, false)
    expect(trails.some(({ line }) => line[0][2] < line[line.length - 1][2])).toBe(true)
  })

  it('are on no run the resort says is closed', () => {
    const [closed] = hart.runs
    const row = { name: closed.name!, state: 'closed', section: null, lowM: null, highM: null } as const
    const report: RunReport = { source: '', reported: '2026-12-16T02:23', read: '2026-12-16', runs: [row] }
    expect(skiedRuns({ ...hart, runs: [closed] }, null, false).length).toBeGreaterThan(0)
    expect(skiedRuns({ ...hart, runs: [closed] }, report, false)).toEqual([])
  })

  it('are where the clock says, and move at the pace of skiers', () => {
    const at = (clock: number) => skierFeatures(runs, clock, near).features
    expect(at(40)).toEqual(at(40))
    const [now, then] = [at(40), at(41)]
    expect(now.length).toBeGreaterThan(10)
    const place = ({ geometry: { coordinates } }: (typeof now)[number]): GroundPoint => [
      coordinates[0],
      coordinates[1],
      0,
    ]
    const moved = now.map((skier, i) => groundMetres(place(skier), place(then[i])))
    // All but the few who start again at the top.
    expect(moved.filter((m) => m > 3 && m < 11).length).toBeGreaterThan(now.length * 0.85)
    for (const { properties } of now) expect(SKIER_IMAGES).toHaveProperty(properties!.image)
    expect(skiersSpeed(runs, near)).toBeGreaterThan(0)
  })

  it('thin out from farther off, and those left are the same ones', () => {
    const at = (scale: number) =>
      skierFeatures(runs, 12, page(scale)).features.map(({ geometry }) => String(geometry.coordinates))
    const [close, far] = [at(400_000), at(60_000)]
    expect(far.length).toBeLessThan(close.length / 2)
    for (const place of far) expect(close).toContain(place)
  })

  it('keep to the runs drawn on the trail map', () => {
    const map = read<TrailMap>('hart-trail-map.json')
    const drawn = skiedRuns(hillOnPicture(hart, map.pictures[0]), null, true)
    expect(drawn.length).toBeGreaterThan(5)
    const total = (list: typeof runs) => list.reduce((sum, { lengthM }) => sum + lengthM, 0)
    expect(total(drawn) / total(runs)).toBeCloseTo(1, 0)
  })
})
