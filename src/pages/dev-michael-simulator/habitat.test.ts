import { describe, expect, it } from 'vitest'
import { distantCover, habitat, natural, outerTree, shrubs, type Instance } from './core/habitat'
import { locate, station } from './core/route'
import { center } from './core/trail'
import { indexOf, stops } from './core/trip'

const flat = () => 0

describe('Roadside cover at the camps', () => {
  it('keeps both tents, cooking area and mower clear even at the highest density', () => {
    for (const [i, stop] of stops.entries()) {
      if (stop.kind !== 'camp') continue
      const { s, stage } = locate(i)
      const cover = habitat(stage, { ...natural, density: 'lush' }, flat)
      const inCamp = ({ p: [x, , z] }: Instance) => {
        const d = x - center(stage.land, -z)
        return Math.abs(-z - s) < 5 && d > -11 && d < 6
      }
      expect(Object.values(cover).flat().filter(inCamp), stop.id).toEqual([])
    }
  })

  it.each(['canyon', 'wheel', 'spam'] as const)('puts juniper and pinyon on both banks at %s', (id) => {
    const { s, stage } = locate(indexOf(id))
    const cover = habitat(stage, natural, flat)
    const trees = [...cover.juniper!, ...cover.pinyon!]
    for (const side of [-1, 1]) {
      expect(
        trees.some(({ p: [x, , z], size }) => {
          const offset = (x - center(stage.land, -z)) * side
          return size > 0.5 && offset > 0 && offset < 17 && -z >= s && -z < s + 25
        }),
      ).toBe(true)
    }
    const { records } = distantCover(stage, cover, () => 7)
    expect(records.length).toBeGreaterThan(0)
    expect(records.length).toBe(trees.filter((plant) => outerTree(stage, plant)).length)
    expect(records.at(0)).toMatchObject({ species: null, found: 'regional', crownFrom: 'rule' })
    if (id === 'canyon') expect(trees.every(({ p }) => -p[2] > station[indexOf('jump')])).toBe(true)
  })

  it('respects brush choice, density, regeneration and cover switches around the wooded shelf', () => {
    const { s, stage } = locate(indexOf('canyon'))
    const sparse = habitat(stage, { ...natural, density: 'sparse', regeneration: false }, flat)
    const lush = habitat(stage, { ...natural, density: 'lush' }, flat)
    for (const key of ['juniper', 'pinyon', 'sage', 'rice'] as const) {
      const plants = new Set(lush[key]!.map((plant) => JSON.stringify(plant)))
      expect(plants.size).toBeGreaterThan(sparse[key]!.length)
      expect(sparse[key]!.every((plant) => plants.has(JSON.stringify(plant)))).toBe(true)
    }
    const selected = habitat(
      stage,
      { ...natural, trees: false, groundCover: false, brush: 'plume', debris: false },
      flat,
    )
    expect(Object.keys(selected)).not.toContain('juniper')
    expect(selected.pinyon ?? selected.rice ?? selected.grama ?? selected.twigs).toBeUndefined()
    expect(shrubs.filter((key) => selected[key])).toEqual(['plume'])
    expect(selected.plume!.some(({ p }) => -p[2] > s + 5 && -p[2] < s + 9 && p[0] < center(stage.land, -p[2]))).toBe(
      true,
    )
    const grasses = habitat(stage, { ...natural, shrubs: false }, flat)
    expect(shrubs.some((key) => grasses[key])).toBe(false)
  })

  it('leaves the lake surface bare and the open desert camps in low brush', () => {
    for (const id of ['playa', 'rice', 'epoxy', 'chili'] as const) {
      const { s, stage } = locate(indexOf(id))
      const cover = habitat(stage, { ...natural, density: 'lush' }, flat)
      const local = ({ p }: Instance) => Math.abs(-p[2] - s) < 30
      if (id === 'playa') expect(Object.values(cover).flat().filter(local)).toEqual([])
      else expect(cover.creosote!.some(local)).toBe(true)
      expect([...(cover.joshua ?? []), ...(cover.mesquite ?? [])].some(local)).toBe(false)
    }
  })
})
