import './surveyFixtures'
import { describe, expect, it } from 'vitest'
import { route } from './mcbride'
import { conditions, colors, reading, riskEvents, timeSteps, winds } from './scenario'
import { mcbrideLine, sagMetres, spacingKm, supportName, towerHeight } from './transmission'
const { lengthKm, lineModel, nearestSupport, spanAlerts, supports } = mcbrideLine

describe('Robson Valley simulation', () => {
  it('covers one local day through the midnight endpoint with a reading for every step', () => {
    expect(timeSteps).toHaveLength(97)
    expect(timeSteps[96].label).toBe('Aug 15, 00:00')
    timeSteps.forEach(({ key, start }, i) => {
      expect(winds.has(key)).toBe(true)
      expect(start.getTime() - timeSteps[0].start.getTime()).toBe(i * 900000)
      for (const c of conditions) {
        const { value } = reading(c, i / 4)
        expect(Number.isFinite(value)).toBe(true)
        if (i % 12 === 0) expect(value).toBe(c.samples[i / 12])
      }
    })
  })
  it('marks each upward threshold once, at the same tick as its popup and chart', () => {
    expect(riskEvents.map((e) => [e.condition.id, e.tickLabel])).toEqual([
      ['fire', '03:00'],
      ['trees', '04:15'],
      ['slope', '06:00'],
      ['fire', '08:15'],
      ['water', '13:45'],
      ['trees', '15:30'],
      ['slope', '19:00'],
    ])
    for (const { step, condition, color } of riskEvents) {
      expect(reading(condition, (step - 1) / 4).color).not.toBe(color)
      expect(reading(condition, step / 4).color).toBe(color)
    }
  })
  it('uses the same span limits and risk changes in 2D, 3D and the alert list', () => {
    expect(spanAlerts(0).risks.size).toBe(0)
    const { risks, lines } = spanAlerts(9)
    expect([...risks.keys()]).toEqual([44, 45, 46, 47, 48, 49, 75, 76, 77, 78, 79, 80])
    expect(lines.features[0].geometry.coordinates).toEqual(supports.slice(44, 51))
    expect(lines.features[1].properties?.color).toBe(colors.Medium)
    expect(spanAlerts(18).lines.features[1].properties?.color).toBe(colors.High)
    expect(spanAlerts(18).risks.get(78)).toEqual(risks.get(47))
    expect(spanAlerts(24).risks.get(78)).toEqual(risks.get(78))
    for (const c of conditions) {
      const tower = nearestSupport(c.point)
      if (c.spans) {
        expect(tower + 1).toBeGreaterThanOrEqual(c.spans[0])
        expect(tower + 1).toBeLessThanOrEqual(c.spans[1])
      } else if (c.id === 'water') expect(c.asset).toBe('Tower ' + supportName(tower))
    }
  })
})
describe('Transmission geometry', () => {
  it('fits the mapped endpoints and spaces the simulated towers by distance', () => {
    expect(lengthKm).toBeCloseTo(41.045, 2)
    expect(supports).toHaveLength(118)
    expect(supports[0]).toEqual(route[0])
    expect(supports[supports.length - 1]).toEqual(route[route.length - 1])
    expect(spacingKm * (supports.length - 1)).toBeCloseTo(lengthKm)
  })
  it('anchors eight curved conductors to two different elevations and drops culled spans', () => {
    const tint: [number, number, number, number] = [20, 30, 40, 50]
    const risks = new Map([[0, tint]])
    const beams = lineModel([700, 710], 16, null, risks)
    const wires = beams.filter((b) => b.tint === tint)
    expect(wires).toHaveLength(8 * 24)
    expect(wires[0].a[2]).toBe(722)
    expect(wires[11].b[2]).toBe(727 - sagMetres)
    expect(wires[23].b[2]).toBe(732)
    expect(Math.max(...beams.map((b) => b.b[2]))).toBe(710 + towerHeight)
    expect(lineModel([700, null, 710], 16, null, risks).some((b) => b.tint === tint)).toBe(false)
  })
})
