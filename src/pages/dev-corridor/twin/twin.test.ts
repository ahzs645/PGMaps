import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { crossingTime, riskLevel, valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { answer } from './ask'
import { workKinds, eventKinds, formatReading, type InterventionKind } from './model'
import { buildTwin, likelihoodAt, type TwinData } from './sites'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const data = {
  shuswap: read('./data/shuswap.json'),
  coldwater: read('./data/coldwater.json'),
  shelley: read('./data/shelley.json'),
  study: read('../prince-george.json'),
  images: {},
} as TwinData
const twin = buildTwin(data)
const all = twin.sites.flatMap((site) => site.conditions)
const find = (id: string) => all.find((condition) => condition.id === id)!
const crosses = (id: string, kind?: InterventionKind) => {
  const { rule, series, simulate } = find(id)
  return crossingTime(kind ? simulate([{ id: 'a', kind, at: 1 }]).series : series, rule.high, rule.direction, 0)
}

describe('the corridor replays against the record', () => {
  it('starts the fire where the satellites had it and reaches 1.5 km before they next saw it there', () => {
    const fire = find('fire-5l072')
    expect(valueAt(fire.series, 0)).toBeCloseTo(1.97, 1)
    expect(crosses('fire-5l072')).toBeGreaterThan(2)
    expect(crosses('fire-5l072')).toBeLessThan(12)
    // The first detection inside 1.5 km, not a line drawn between satellite passes.
    const seen = fire.recorded!.series.find(([time, km]) => time > 0 && km <= 1.5)![0]
    expect(seen).toBeGreaterThan(8)
    expect(seen).toBeLessThan(16)
  })

  it('takes the Coldwater past its record of 166 m³/s within hours, as the gauge did', () => {
    const river = find('river')
    expect(river.rule.high).toBe(166)
    expect(riskLevel(valueAt(river.series, 0), river.rule)).toBe('medium')
    expect(crosses('river')).toBeGreaterThan(1)
    expect(crosses('river')).toBeLessThan(8)
    const day = river.series.filter(([time]) => time >= 12 && time < 36).map(([, value]) => value)
    const mean = day.reduce((sum, value) => sum + value, 0) / day.length
    // The gauge's own mean for 15 November was 260.
    expect(mean).toBeGreaterThan(190)
    expect(mean).toBeLessThan(290)
  })

  it('exposes both pipes that were reported exposed', () => {
    expect(crosses('erosion-32')).toBeLessThan(crosses('erosion-26')!)
    expect(crosses('erosion-26')).toBeLessThan(48)
  })

  it('keeps reported facts as reported, with no invented runs behind them', () => {
    for (const id of ['rupture', 'digging-dpr2021-243', 'digging-dpr2024-233']) {
      expect(find(id).provenance).toBe('Reported')
      expect(find(id).members).toHaveLength(0)
    }
    expect(valueAt(find('digging-dpr2021-243').series, 0)).toBe(10)
    expect(valueAt(find('digging-dpr2024-233').series, 0)).toBe(25)
  })

  it('gives every condition a source, an outlook and a likelihood that can be shown', () => {
    for (const condition of all) {
      expect(condition.sources.length).toBeGreaterThan(0)
      expect(condition.series.every(([time, value]) => Number.isFinite(time) && Number.isFinite(value))).toBe(true)
      expect(condition.series.every(([time], i, list) => !i || time >= list[i - 1][0])).toBe(true)
      const share = likelihoodAt(condition, 0)
      expect(share).toBeGreaterThanOrEqual(0.02)
      expect(share).toBeLessThanOrEqual(0.99)
    }
    expect(new Set(all.map(({ id }) => id)).size).toBe(all.length)
  })
})

describe('what-if', () => {
  it('answers in the direction each event and work should push', () => {
    expect(crosses('fire-5l072', 'wind')).toBeLessThan(crosses('fire-5l072')!)
    expect(crosses('fire-5l072', 'rain')!).toBeGreaterThan(crosses('fire-5l072')!)
    expect(crosses('fire-5l072', 'firebreak')!).toBeGreaterThan(crosses('fire-5l072')!)
    expect(crosses('river', 'rain')).toBeLessThan(crosses('river')!)
    expect(crosses('erosion-26', 'flood')).toBeLessThan(crosses('erosion-26')!)
    expect(crosses('erosion-26', 'armour') ?? 999).toBeGreaterThan(crosses('erosion-26')!)
    const slope = find('slope')
    const at = (kind: InterventionKind) => valueAt(slope.simulate([{ id: 'a', kind, at: 1 }]).series, 24)
    expect(at('ground')).toBeLessThan(valueAt(slope.series, 24))
    expect(at('drainage')).toBeGreaterThan(valueAt(slope.series, 24))
  })

  it('gives finite answers for everything on every condition, the same each time', () => {
    for (const condition of all)
      for (const kind of [...eventKinds, ...workKinds]) {
        const { series } = condition.simulate([{ id: 'a', kind, at: 6 }])
        expect(series.every(([, value]) => Number.isFinite(value))).toBe(true)
      }
    const again = buildTwin(data).sites.flatMap((site) => site.conditions)
    expect(again.map((item) => likelihoodAt(item, 0))).toEqual(all.map((item) => likelihoodAt(item, 0)))
  }, 20_000)

  it('grows the drawn fire around itself', () => {
    const { fire } = twin.sites[0]
    const area = (ring: readonly (readonly number[])[]) =>
      Math.abs(ring.slice(1).reduce((sum, [x, y], i) => sum + ring[i][0] * y - x * ring[i][1], 0))
    expect(area(fire!.outlineAt(24))).toBeGreaterThan(area(fire!.outlineAt(6)))
    expect(area(fire!.outlineAt(24, [{ id: 'a', kind: 'firebreak', at: 1 }]))).toBeLessThan(area(fire!.outlineAt(24)))
  })
})

describe('ask', () => {
  const site = twin.sites.find((item) => item.id === 'coldwater')!
  const ask = (text: string) => answer(text, twin.sites, twin.assets, site)

  it('runs statements and plain questions against the same readings', () => {
    const river = find('river')
    expect(ask("select latest flow where place = 'coldwater'").rows[0].value).toBe(
      formatReading(river, valueAt(river.series, 0)),
    )
    expect(ask('How high will the river go?').statement).toContain('flow')
    expect(ask("watch flow at 'trans-mountain' above 166 m³/s").says).toMatch(/goes above 166 m³\/s in 3 h/)
    expect(ask('What needs my attention?').rows).toHaveLength(site.conditions.length)
  })

  it('says what it does not hold rather than guessing', () => {
    expect(ask('Who won the hockey game?').error).toMatch(/none of these words/)
    expect(ask("select latest pressure where place = 'coldwater'").error).toMatch(/no reading called pressure/)
    expect(ask("select latest flow where place = 'atlantis'").error).toMatch(/no place called/)
  })
})
