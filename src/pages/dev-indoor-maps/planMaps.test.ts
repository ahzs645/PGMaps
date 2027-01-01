import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readCampusSite } from './campusSite'
import { checkPlan, formatPlan, planKinds, readCampusPlan, type CampusPlan } from './planLayers'
import { planMaps } from './planMaps'
import { featuresOn, planPage, type CityBase } from './planPage'

const file = (name: string) => readFileSync(new URL('./' + name, import.meta.url), 'utf8')
const plan = readCampusPlan(JSON.parse(file('campus-plan.json')))
const site = readCampusSite(JSON.parse(file('campus-site.json')))
const city = JSON.parse(file('campus-region.json')) as CityBase
const page = (id: string, from: CampusPlan = plan) =>
  planPage(planMaps.find((map) => map.id === id)!, from, site, { paper: 'letter', date: 'June 1, 2027', city })
const words = (id: string) => page(id).ops.flatMap((op) => (op.op === 'text' ? [op.text] : []))
const one = (properties: object, geometry: object, id = 'a') => ({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', id, properties, geometry }],
})
const point = { type: 'Point', coordinates: [-122.81, 53.89] }

describe('plan layers', () => {
  it('come back from their file as they went in', () => {
    expect(formatPlan(plan)).toBe(file('campus-plan.json'))
    expect(new Set(plan.features.map(({ id }) => id)).size).toBe(plan.features.length)
  })

  it('lie where their maps are', () => {
    const ids = new Set(planMaps.map(({ id }) => id))
    for (const { maps = [] } of plan.features) for (const id of maps) expect(ids).toContain(id)
    for (const id of Object.keys(plan.buildings)) expect(site.buildings.map((b) => b.id)).toContain(id)
  })

  it('are all on some map', () => {
    const shown = new Set(
      planMaps.flatMap((map) => map.layers.flatMap((layer) => featuresOn(map, layer, plan.features).map((f) => f.id))),
    )
    // A map of the plan draws the proposed buildings without a layer for them.
    const left = plan.features.filter(({ id, kind }) => !shown.has(id) && kind !== 'building')
    expect(left.map(({ id }) => id)).toEqual([])
  })

  it('says what is wrong with a file', () => {
    const faults = (value: unknown) => checkPlan(value).faults
    expect(faults({})).toEqual(['This is not a GeoJSON file.'])
    expect(faults(one({ kind: 'shower', status: 'existing' }, point))).toEqual([])
    expect(faults(one({ kind: 'castle', status: 'existing' }, point))).toEqual(['a: its kind is not known.'])
    expect(faults(one({ kind: 'shower' }, point))).toEqual(['a: it does not say if it exists or is proposed.'])
    expect(faults(one({ kind: 'service', status: 'existing' }, point))).toEqual([
      'a: it should be drawn as a line or an area.',
    ])
    expect(
      faults({ ...one({ kind: 'shower', status: 'existing' }, point), buildings: { '03': { use: 'x' } } }),
    ).toEqual(['Building 03: its use or heating is not known.'])
    expect(() => readCampusPlan({})).toThrow('could not be read')
  })
})

describe('plan maps', () => {
  it('have something in every layer', () => {
    for (const map of planMaps)
      for (const layer of map.layers) {
        for (const kind of layer.kinds) expect(planKinds).toHaveProperty(kind)
        if (!layer.quiet) expect([map.id, layer.label, featuresOn(map, layer, plan.features).length]).not.toContain(0)
      }
  })

  it.each(planMaps.map(({ id }) => id))('draws %s', (id) => {
    const { ops, title } = page(id)
    expect(title).toBe(planMaps.find((map) => map.id === id)!.title)
    const numbers = JSON.stringify(ops)
    expect(numbers).not.toContain('null')
    expect(words(id).join(' ')).toMatch(/not an\s+official/)
  })

  it('says which maps show what is only proposed', () => {
    for (const { id, base } of planMaps)
      expect([id, words(id).join(' ').includes('not what is there now')]).toEqual([
        id,
        base === 'future' || id === 'garden-concept',
      ])
  })

  it('names the city as the source of the roads', () => {
    expect(words('context').join(' ')).toContain('City of Prince George')
    expect(words('cycling').join(' ')).not.toContain('City of Prince George')
  })

  it('keeps the garden concept off the other maps', () => {
    const building = plan.features.find(({ id }) => id.startsWith('garden-') && id.includes('visitor'))
    expect(building?.maps).toEqual(['garden-concept'])
  })
})
