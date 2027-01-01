import { open } from 'node:fs/promises'
import { createExpression } from '@maplibre/maplibre-gl-style-spec'
import { expect, it } from 'vitest'
import { miniMapDirectory } from './miniApp'
import { estimates, rateFeature, rateTrail, ratingExpression, type EstimateId } from './trailRatings'

function painter(id: EstimateId) {
  const parsed = createExpression(ratingExpression(id, '#777777'), 'string')
  if (parsed.result === 'error') throw Error(parsed.value.map((e) => e.message).join('\n'))
  return (properties: Record<string, unknown>) =>
    parsed.value.evaluate({ zoom: 12 }, { type: 'LineString', properties } as never)
}
const label = (id: EstimateId, metres: number, climb?: number, descent?: number) =>
  rateTrail(id, { metres, climb, descent })?.label

it('counts hiking time as the MIDE handbook does: the longer time plus half the other, per direction', () => {
  // 8 km is 2 h along; 400 m up and 600 m down is 2 h more: 3 h together, still the second level.
  expect(label('time', 8000, 400, 600)).toBe('1 to 3 h')
  expect(label('time', 8000, 401, 600)).toBe('3 to 6 h')
  // 2 km and 400 m of height take 1 h 15 min up and 55 min down.
  expect(label('time', 4000, 0, 0)).toBe('Up to 1 h')
  expect(label('time', 2000, 400, 0)).toBe('1 to 3 h')
  expect(label('time', 2000, 0, 400)).toBe('Up to 1 h')
  expect(label('time', 30000, 2000, 2000)).toBe('Over 10 h')
  expect(label('time', 2000, 100)).toBeUndefined()
})

it('puts a trail past either mountain-club limit in the next level, and never calls a short steep climb easy', () => {
  expect(label('clubs', 4999, 99)).toBe('Easy')
  expect(label('clubs', 5000, 0)).toBe('Medium')
  expect(label('clubs', 1000, 300)).toBe('Medium')
  expect(label('clubs', 15000, 500)).toBe('Medium')
  expect(label('clubs', 2000, 501)).toBe('Difficult')
  expect(label('clubs', 15001, 0)).toBe('Difficult')
})

it('rates steepness the same both ways, by the 5, 10 and 15 % steps', () => {
  expect(label('steep', 1000, 50, 0)).toBe('Gentle, to 5%')
  expect(label('steep', 1000, 0, 100)).toBe('Moderate, to 10%')
  expect(label('steep', 1000, 150, 20)).toBe('Steep, to 15%')
  expect(label('steep', 1000, 20, 151)).toBe('Very steep')
})

it('rates nothing without a length and a climb, and nothing for the provider’s own ratings', () => {
  for (const { id } of estimates) {
    expect(label(id, 0, 10, 10)).toBeUndefined()
    expect(label(id, 1000, undefined, 10)).toBeUndefined()
    expect(label(id, 1000, 0, 0)).toBeDefined()
  }
  expect(rateTrail('source', { metres: 1000, climb: 10, descent: 10 })).toBeUndefined()
})

// The line on the map, the key and the sheet must agree, though the map reads the numbers out of text.
it.each(estimates.map(({ id }) => id))('paints %s from a tile as the sheet rates it', (id) => {
  const paint = painter(id)
  const check = (metres: number, climb: number, descent: number, more = {}, before = {}) => {
    const trail = JSON.stringify({ ...before, distance: metres, climb, descent, ...more })
    const properties = { trail, length_m: 7, hike_m2: metres * climb }
    const expected = rateTrail(id, { metres, climb, descent })!.color
    expect(paint(properties)).toBe(expected)
    expect(rateFeature(id, properties)?.color).toBe(expected)
  }
  for (const metres of [90, 1000, 4999, 5000, 8000, 15000, 15001, 60000])
    for (const climb of [0, 0.5, 50, 99.9, 100, 400, 500, 500.1, 1500])
      for (const descent of [0, 75.5, 600, 2000]) check(metres, climb, descent)
  check(3000, 20, 1500, { profile: [1, 2, 3], at: [-122, 53] })
  check(3000, 20, 1500, {}, { description: 'He wrote "climb":9000, and "descent": 1' })
})

it('leaves lifts, roads and trails without heights in the provider’s colour, and falls back to the mapped length', () => {
  for (const { id } of estimates) {
    if (id === 'effort') continue
    const paint = painter(id)
    for (const properties of [
      {},
      { trail: id === 'clubs' ? '{"distance":900,"descent":300}' : '{"distance":900,"climb":300}', length_m: 900 },
      { trail: '{"at":[1,2]}', length_m: 5000 },
      { trail: '{"distance":900,"climb":300,"descent":0,"route":"Chair lift"}' },
    ]) {
      expect(paint(properties)).toBe('#777777')
      expect(rateFeature(id, properties)).toBeUndefined()
    }
    const mapped = { trail: '{"at":[1,2],"climb":120,"descent":3}', length_m: 1000 }
    expect(paint(mapped)).toBe(rateTrail(id, { metres: 1000, climb: 120, descent: 3 })!.color)
    expect(rateFeature(id, mapped)).toEqual(rateTrail(id, { metres: 1000, climb: 120, descent: 3 }))
  }
})

const zip = process.env.PGMAPS_TRAIL_ZIP
it.skipIf(!zip)(
  'agrees on every trail of the BC package',
  async () => {
    const file = await open(zip!, 'r')
    try {
      const { index, read } = await miniMapDirectory({
        size: (await file.stat()).size,
        async read(start, length) {
          const data = new Uint8Array(length)
          const { bytesRead } = await file.read(data, 0, length, start)
          return data.subarray(0, bytesRead)
        },
      })
      const text = new TextDecoder().decode(await read(index!.start, index!.end - index!.start))
      let compared = 0
      for (const { id } of estimates) {
        if (id === 'effort') continue
        const paint = painter(id)
        for (const line of text.trim().split('\n')) {
          const row = JSON.parse(line)
          const trail = row[13]
          if (!trail?.climb && trail?.climb !== 0) continue
          const properties: Record<string, unknown> = { trail: JSON.stringify(trail), length_m: row[11] }
          if (!trail.route) properties.hike_m2 = (trail.distance || row[11]) * trail.climb
          const level = trail.route
            ? undefined
            : rateTrail(id, { metres: trail.distance || row[11], climb: trail.climb, descent: trail.descent })
          if (paint(properties) !== (level?.color ?? '#777777')) throw Error(id + ' differs on ' + row[0])
          compared++
        }
      }
      expect(compared).toBeGreaterThan(80000)
    } finally {
      await file.close()
    }
  },
  60000,
)
