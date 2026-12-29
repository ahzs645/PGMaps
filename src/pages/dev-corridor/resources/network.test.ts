import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { sitesFor, type Data, type Mode } from './model'
import { networkFor, shows, structures, toggleStructure } from './network'
import { related } from './stops'

const data: Data = {
  energy: JSON.parse(readFileSync(new URL('./energy.json', import.meta.url), 'utf8')),
  mines: null,
  harvest: null,
  fires: null,
  solar: null,
}
const sites = (mode: Mode) => sitesFor(data, mode, 2026, 1100, 25)

describe('Existing grid', () => {
  it('only augments Plants and can display either supplemental register independently', () => {
    expect(networkFor('stations', '1')).toBe('1')
    for (const mode of ['turbines', 'dams', 'future', 'solar', 'run-of-river', 'mines'] as const) {
      expect(networkFor(mode, '1')).toBeNull()
    }
    expect(networkFor('stations', 'unknown')).toBeNull()
    for (const value of ['dams', 'turbines'] as const) {
      const other = toggleStructure('1', value)
      expect(shows(other, value)).toBe(false)
      expect(toggleStructure(other, value)).toBe('1')
      expect(toggleStructure(value, value)).toBeNull()
      expect(networkFor('stations', value)).toBe(value)
    }
  })

  it('preserves all individual keys without folding dam heights or turbine kW into plant MW', () => {
    const plants = sites('stations')
    const turbines = structures('turbines', sites('turbines'))
    const dams = structures('dams', sites('dams'))
    const records = [...plants, ...turbines, ...dams]
    expect(new Set(records.map((row) => row.id)).size).toBe(567)
    expect([plants.length, turbines.length, dams.length]).toEqual([170, 300, 97])
    expect(plants.reduce((sum, p) => sum + Number(p.value), 0)).toBeCloseTo(18987.6)
    for (const layer of ['turbines', 'dams'] as const) {
      const marked = records.filter((r) => r.structure === layer)
      const standalone = sites(layer)
      expect(marked.map((r) => [r.id, r.at, r.value])).toEqual(standalone.map((r) => [r.id, r.at, r.value]))
      expect(related('stations', marked[0], null)).toMatchObject([{ mode: layer, id: standalone[0].id }])
    }
    expect(dams[0]).toMatchObject({ name: 'Mica Dam', reading: '243 m high' })
    expect(turbines[0].reading).toMatch(/kW$/)
    expect(plants[0]).toMatchObject({ name: 'Mica', reading: '2,746 MW' })
  })
})
