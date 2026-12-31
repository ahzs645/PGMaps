import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hillItems, placeFeatures, type SkiHill } from './skiHill'
import { hillTours } from './tours'

const read = (id: string): SkiHill => JSON.parse(readFileSync(new URL(`./data/${id}.json`, import.meta.url), 'utf8'))

describe.each(['hart', 'revelstoke', 'troll', 'otway'])('the tours of %s', (id) => {
  const hill = read(id)
  const items = hillItems(hill, id)
  const tours = hillTours(hill, items, id)

  it('has at least two, each of things on this hill, none twice in a row', () => {
    expect(tours.length).toBeGreaterThan(1)
    const known = new Set(items.map((item) => item.id))
    for (const { stops } of tours) {
      expect(stops[0].item).toBeNull()
      for (const [i, stop] of stops.entries()) {
        if (stop.item !== null) expect(known).toContain(stop.item)
        if (i) expect(stop.item).not.toBe(stops[i - 1].item)
        expect(stop.title && stop.caption).toBeTruthy()
        expect(stop.caption).not.toMatch(/undefined|NaN|null|Infinity/)
      }
    }
  })
})

describe('peaks and places', () => {
  it('names the peaks with their heights, and the towns only on the picture', () => {
    const hill = read('revelstoke')
    const labels = (onPicture: boolean) => placeFeatures(hill, onPicture).features.map((f) => f.properties!.label)
    expect(labels(false)).toContain('Mount Mackenzie\n2,456\u00a0m')
    expect(labels(false)).not.toContain('Revelstoke')
    expect(labels(true)).toContain('Revelstoke')
  })
})
