import checks from './render-checks.json'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { decodeLandscape, withImage, observations } from './landscape'
import { parseScene, sceneParams } from './surveys'
import { eventAt } from '@/lib/geo/observationGrid'

const raw = JSON.parse(
  gunzipSync(
    readFileSync(new URL('../../../../public/data/lidar/plumas/landscape.json.gz', import.meta.url)),
  ).toString(),
)
const region = decodeLandscape(raw)

describe('prepared Plumas landscape', () => {
  it('uses acquisition dates independently of tree survey and preserves them when shared', () => {
    const later = withImage({ surface: 'points', flight: 0 }, '2021-09-21')
    const earlier = withImage(later, '2020-06-23')
    expect(later.flight).toBe(1)
    expect(earlier.flight).toBe(0)
    const pair = [earlier, later] as [typeof earlier, typeof later]
    expect(parseScene(new URLSearchParams(sceneParams('forest', pair, 'single')))).toEqual({
      site: 'forest',
      pair,
      mode: 'single',
    })
    expect(observations.map((o) => o.date)).toEqual(observations.map((o) => o.date).sort())
    expect(Object.keys(region.images)).toHaveLength(9)
  })
  it('matches the 3DEP overview and regional MODIS observations', () => {
    expect(region.epochs.map((e) => e.trees.length / 3)).toEqual([6069, 5374])
    for (const [i, check] of checks.entries()) {
      expect(check.holdout).toBe(region.scores[i].holdout)
      expect(region.sparse[check.year]).toHaveLength(241 ** 2)
      expect(check.trees).toBe(region.epochs[check.year === '2022' ? 1 : 0].trees.length / 3)
      for (const scores of [check.terrain, check.stand]) {
        expect(scores.all[0]).toBe(scores.denser[0] + scores.sparser[0])
        expect(scores.all[0]).toBe(36)
      }
    }
    expect(region.epochs.every((e) => e.ground.length === 241 ** 2)).toBe(true)
    expect(eventAt(region.fire, ...region.tiles.forest.site)).toEqual({ day: 201, error: 3 })
    expect(region.localFire.some((d) => d > 0)).toBe(true)
    expect(region.scores.every((s) => s.day !== s.holdout && s.after[0] === 36 && s.after[2] < s.before[2])).toBe(true)
  })
  it('reconstructs all candidate and reference denominators without using shadow pixels', () => {
    for (const site of Object.values(region.tiles))
      for (const v of site.masks) {
        expect(v.mask.filter((x) => x !== 0)).toHaveLength(v.valid)
        expect(v.mask.filter((x) => x === 2 || x === 3)).toHaveLength(v.candidates)
        for (const [key, percent, count, total] of v.cells) {
          expect(percent).toBeGreaterThan(0)
          const contributing = v.mask.filter((x, i) => x !== 0 && v.grid[i] === key)
          expect(contributing).toHaveLength(total)
          expect(contributing.filter((x) => x === 2 || x === 3)).toHaveLength(count)
        }
      }
    expect(region.tiles.open.masks[0].cells).toHaveLength(3)
  })
})
