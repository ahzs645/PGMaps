import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { annual, group, projectPhase, projectZoom, route, sitesFor, type Data, type Mode } from './model'
import { energyMarkers, mixedCallTint, powerCalls, projectedAwards } from './energyMarkers'

const read = (name: string) => JSON.parse(readFileSync(new URL('./' + name + '.json', import.meta.url), 'utf8'))
const data: Data = {
  energy: null,
  mines: null,
  fires: null,
  harvest: null,
  solar: null,
  future: read('future'),
  rivers: read('rivers'),
}
const rows = (mode: Mode, year = 2027) => sitesFor(data, mode, year, 1100, 25)
const open = (query: string) => route(new URLSearchParams('view=energy&' + query))

describe('Independent power producers', () => {
  it('keeps the existing routes and bounds the future timeline to fiscal years', () => {
    expect(open('mode=solar').mode).toBe('solar')
    expect(open('mode=river').mode).toBe('run-of-river')
    expect(open('mode=run-of-river').mode).toBe('run-of-river')
    expect(open('mode=future&year=2035')).toMatchObject({ mode: 'future', from: 2025, to: 2034, year: 2027 })
    expect(open('mode=future&year=2034').year).toBe(2034)
    expect(route(new URLSearchParams('view=forests&mode=future')).mode).toBe('harvest')
  })
  it('keeps the agreement denominator across grouped plants and missing plant locations', () => {
    const agreements = rows('run-of-river')
    const exact = agreements.filter((s) => s.river!.plants.length)
    expect(agreements).toHaveLength(17)
    expect(new Set(agreements.map((r) => r.id)).size).toBe(17)
    expect(agreements.reduce((v, r) => v + Number(r.value), 0)).toBe(1490)
    expect(agreements.reduce((v, r) => v + r.river!.gwh, 0)).toBeCloseTo(5383.9, 1)
    expect(exact).toHaveLength(14)
    expect(exact.reduce((v, r) => v + Number(r.value), 0)).toBe(1307)
    expect(exact.flatMap((s) => s.river!.plants)).toHaveLength(15)
    const pair = agreements.find((s) => s.id === 'east-toba-and-montrose')!
    expect(pair.value).toBe(196)
    expect(energyMarkers(agreements).find((s) => s.name === 'Montrose')?.pick).toBe(pair)
    expect(projectZoom(pair, 'run-of-river')).toBeLessThan(projectZoom(exact[0], 'run-of-river'))
    expect(agreements.filter((s) => !s.river!.plants.length).every((s) => s.river?.streams.length === 0)).toBe(true)
  })
  it('draws only separate local Freshwater Atlas reaches at matched locations', () => {
    const water = data.rivers!.flatMap((row) => row.streams)
    expect(water).toHaveLength(15)
    expect(water.every((s) => s.key > 0 && s.name && s.lines.length)).toBe(true)
    expect(water.find((s) => s.name === 'Miller Creek')?.lines).toHaveLength(2)
    for (const agreement of data.rivers!)
      for (const [i, stream] of agreement.streams.entries()) {
        const [x, y] = agreement.plants[i].at
        for (const path of stream.lines) {
          expect(path.length).toBeGreaterThan(1)
          expect(
            path.every(([lon, lat]) => Math.hypot((lon - x) * Math.cos((y * Math.PI) / 180), lat - y) * 111 < 5.7),
          ).toBe(true)
        }
      }
  })
})
describe('Power call schedules', () => {
  it('counts whole calls, including the solar award once, and highlights mixed communities only when visible', () => {
    const all = rows('future', 2033)
    expect(powerCalls(all)).toMatchObject([
      { name: '2024 call', count: 10, mw: 1635, solar: 104 },
      { name: '2025 call', count: 4, mw: 1158, solar: 0 },
    ])
    expect(
      energyMarkers(all)
        .filter((mark) => mark.tint === mixedCallTint)
        .map((m) => m.name),
    ).toEqual(['Taylor · 2'])
    const projection = (year: number, hidden: string[] = []) => annual(data, 'future', year, year, undefined, hidden)[0]
    expect(projectedAwards(all, projection(2033))).toEqual({
      year: 2033,
      possible: '2,332',
      awarded: 2793,
      mixed: true,
    })
    const later = all.filter((site) => site.award?.call === 2025)
    expect(projectedAwards(later, projection(2033, ['2024 call']))).toMatchObject({
      possible: '697',
      awarded: 1158,
      mixed: false,
    })
    expect(projectedAwards(rows('future', 2026), projection(2026))).toMatchObject({
      possible: '0',
      awarded: 1635,
      mixed: false,
    })
    expect(projectedAwards(all, projection(2030))?.possible).toBe('0–1,635')
    expect(projectedAwards([], projection(2033))).toBeNull()
    expect(projectedAwards(all, undefined)).toBeNull()
  })
  it('separates the December 2024 and May 2026 awards from the fiscal target years', () => {
    const early = rows('future', 2026)
    expect(early).toHaveLength(10)
    expect(early.reduce((v, s) => v + s.award!.gwh, 0)).toBe(4832)
    const all = rows('future')
    expect(all).toHaveLength(14)
    expect(all.filter((s) => s.award?.kind === 'Wind')).toHaveLength(13)
    expect(new Set(all.map((s) => s.id)).size).toBe(14)
    expect(all.reduce((v, s) => v + s.award!.gwh, 0)).toBe(8325)
    const pg = all.find((s) => s.award?.town === 'Prince George')!
    expect(pg.award).toMatchObject({ mw: 140, gwh: 346, call: 2024 })
    expect(projectPhase(pg.award!, 2028)).toBe('Before target')
    expect(projectPhase(pg.award!, 2029)).toBe('Within call window')
    expect(projectPhase(pg.award!, 2033)).toBe('Past target')
    expect(projectPhase(all.find((s) => s.id === 'nicola-wind-project')!.award!, 2033)).toBe('Target year')
  })
  it('uses both ends of the 2024 eligibility window and identical 2025 filing targets', () => {
    const totals = annual(data, 'future', 2025, 2034)
    expect(totals.map((r) => r.primary)).toEqual([0, 0, 0, 0, 1635, 1635, 1635, 1635, 2332, 2793])
    expect(totals.map((r) => r.secondary)).toEqual([0, 0, 0, 0, 0, 0, 0, 1635, 2332, 2793])
    const later = annual(data, 'future', 2033, 2034, undefined, [group('2024').group])
    expect(later).toEqual([
      { year: 2033, primary: 697, secondary: 697 },
      { year: 2034, primary: 1158, secondary: 1158 },
    ])
    expect(annual(data, 'future', 2025, 2034, undefined, ['2024 call', '2025 call'])).toEqual([])
  })
  it('cycles co-located awards without moving a marker or inventing a project footprint', () => {
    const all = rows('future')
    const logan = all.filter((s) => s.award?.town === 'Logan Lake')
    expect(logan).toHaveLength(3)
    const marks = energyMarkers(all)
    expect(marks).toHaveLength(10)
    for (const [n, selected] of logan.entries()) {
      const next = energyMarkers(all, selected).find((s) => s.id === selected.id)
      expect(next?.pick).toBe(logan[(n + 1) % 3])
      expect(next?.at).toEqual(logan[0].at)
    }
  })
})
