import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import type { LiveAtlasFile } from './liveAtlas'
import { nameLevelsSooner, NO_LEVEL, peakLevels, riverLevelsSooner, thinPeaks } from './liveDensity'

const { peaks } = JSON.parse(
  gunzipSync(readFileSync('public/illustrated-map/live/atlas.json.gz')).toString('utf8'),
) as LiveAtlasFile
const upTo = (levels: Uint8Array, level: number) => levels.filter((l) => l <= level).length

describe('the mountains’ dial', () => {
  const few = peakLevels(peaks, 0.25)
  const many = peakLevels(peaks, 2)

  it('is the atlas’s own answer at 1, and the rule worked out here agrees with it', () => {
    expect([...peakLevels(peaks, 1)]).toEqual(peaks.map((peak) => peak[4]))
    const again = thinPeaks(peaks, 1)
    const same = peaks.filter((peak, i) => again[i] === peak[4]).length
    expect(same / peaks.length).toBeGreaterThan(0.95)
  })

  it('stands more or fewer at every scale', () => {
    for (const level of [7, 8, 9, 10]) {
      const standard = peaks.filter((peak) => peak[4] <= level).length
      expect(upTo(few, level) / standard).toBeLessThan(0.5)
      expect(upTo(many, level) / standard).toBeGreaterThan(1.3)
    }
  })

  it('never brings a mountain out of the ranges: ground with none by zoom 9 stays bare', () => {
    const near = (lng: number, lat: number, km: number, has: (i: number) => boolean) =>
      peaks.some(
        (p, i) =>
          has(i) && Math.hypot((p[0] - lng) * Math.cos((lat * Math.PI) / 180) * 111.32, (p[1] - lat) * 111.32) < km,
      )
    let alone = 0
    peaks.forEach((peak, i) => {
      if (peak[4] < 10 || near(peak[0], peak[1], 8.5, (j) => peaks[j][4] < 10)) return
      alone++
      expect(many[i]).toBeGreaterThanOrEqual(10)
      expect(few[i]).toBeGreaterThanOrEqual(10)
    })
    expect(alone).toBeGreaterThan(100)
  })

  it('leaves tops without a name for closer in', () => {
    peaks.forEach((peak, i) => {
      if (!peak[5]) expect(Math.min(many[i], few[i])).toBeGreaterThanOrEqual(8)
    })
    expect(few).toContain(NO_LEVEL)
  })
})

describe('the other dials', () => {
  it('leave everything as it was at 1', () => {
    for (const roll of [0, 0.4, 0.999]) expect(nameLevelsSooner(1, roll)).toBe(0)
    expect(riverLevelsSooner(1)).toBe(0)
  })
  it('bring names in sooner or later, each by its own roll', () => {
    expect([0.2, 0.7].map((roll) => nameLevelsSooner(2, roll))).toEqual([0, 1])
    expect([0.2, 0.7].map((roll) => nameLevelsSooner(0.25, roll))).toEqual([-1, -1])
    expect(riverLevelsSooner(2)).toBe(2.5)
  })
})
