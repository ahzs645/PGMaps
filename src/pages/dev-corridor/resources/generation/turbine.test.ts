import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { dimensions, projectTurbine, turbineMesh, type Turbine } from './turbine'
import { symbols } from './symbols'

vi.mock('@/components/ui/map', () => ({ useMap: vi.fn() }))

const records: Turbine[] = JSON.parse(readFileSync(new URL('../energy.json', import.meta.url), 'utf8')).turbines
const at = (id: string) => records.find((record) => record.name === id)!

describe('Measured-scale wind records', () => {
  it('fits all published rotors and hub heights on the common 200 m ruler', () => {
    expect(new Set(records.map((t) => t.name)).size).toEqual(300)
    const sizes = records.map((t) => dimensions(t)!)
    expect(Math.min(...sizes.map((s) => s.top))).toEqual(103.5)
    expect(Math.max(...sizes.map((s) => s.top))).toEqual(198.5)
    expect(dimensions(at('BEA1'))).toEqual({ radius: 41, hub: 78, top: 119, area: Math.PI * 41 * 41 })
    expect(dimensions(at('SKK1'))?.top).toEqual(198.5)
    expect(dimensions(at('MOL1'))?.radius).toEqual(70.5)
    expect(dimensions({ hub: NaN, rotor: 90 })).toBeNull()
    expect(dimensions({ hub: 90, rotor: 0 })).toBeNull()
    expect(dimensions({ hub: 55, rotor: 150 })).toBeNull()
  })
  it('keeps every blade within the rotor circle and at full span for every size', () => {
    for (const rotor of new Set(records.map((r) => r.rotor))) {
      const size = dimensions(records.find((t) => t.rotor === rotor)!)!
      const m = turbineMesh(size)
      expect(Math.max(...m.blade.flat().map(([x, y]) => Math.hypot(x, y)))).toEqual(rotor / 2)
      expect(Math.min(...m.body.flat().map((v) => v[1]))).toEqual(0)
    }
  })
  it('changes depth and projected width on orbit, retaining both tip extremes', () => {
    const size = dimensions(at('MOL1'))!
    const m = turbineMesh(size)
    const front = projectTurbine(m, 0, 0)
    const side = projectTurbine(m, 90, 0)
    expect(front.widthRatio).toBe(1)
    expect(side.widthRatio).toBeCloseTo(0)
    expect(side.centre).toBeGreaterThan(front.centre)
    for (const yaw of [0, 23, 90, 136, 180, 271]) {
      const heights = (phase: number) => {
        const { faces } = projectTurbine(m, yaw, phase)
        expect(faces.every((f, i) => i === 0 || f.depth >= faces[i - 1].depth)).toBe(true)
        return faces.flatMap((f) => f.points.split(' ').map((p) => Number(p.split(',')[1])))
      }
      expect(Math.max(...heights(0))).toBe(size.top)
      expect(Math.min(...heights(60).filter((y) => y > 0))).toBe(size.hub - size.radius)
    }
  })
  it('declutters only symbols and keeps selection on the exact projected point', () => {
    const a = at('BEA1')
    const b = at('BEA2')
    const project = (lng: number) => [lng === b.at[0] ? 45 : 40, 70] as const
    const both = [a, b]
    const defaultView = symbols(both, undefined, project, 160, 180, 5)
    expect(defaultView).toHaveLength(1)
    expect(defaultView[0].id).toEqual(a.name)
    const selected = symbols(both, b.name, project, 160, 180, 5)
    expect(selected).toHaveLength(1)
    expect(selected[0]).toMatchObject({ id: b.name, x: 45, y: 70 })
    expect(selected[0].height / selected[0].radius).toBeCloseTo(b.hub / (b.rotor / 2))
    expect(symbols(both, a.name, () => null, 180, 210, 15)).toHaveLength(0)
    expect(both).toEqual([a, b])
  })
})
